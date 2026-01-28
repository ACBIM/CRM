import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import { promises as fs } from 'fs';
import * as path from 'path';
import { PDFDocument, PDFFont, PDFPage, rgb, StandardFonts } from 'pdf-lib';
import {
  Estimate,
  EstimateLine,
  EstimateVersion,
  Organization,
  CatalogItem,
  CompanySettings,
  EstimateStatus as PrismaEstimateStatus,
  MeasurementUnit as PrismaMeasurementUnit,
  Prisma,
} from '@prisma/client';

import { PrismaService } from '../../common/prisma/prisma.service';
import { CatalogService } from '../catalog/catalog.service';
import { MeasurementUnit } from '../catalog/catalog.types';
import { OrganizationsService } from '../organizations/organizations.service';
import { CreateEstimateDto, EstimateLineDto, UpdateEstimateDto } from './dto/create-estimate.dto';
import { EstimateStatus } from './estimates.types';

export interface EstimateLineEntity extends EstimateLineDto {
  id: string;
  total: number;
}

export interface EstimateVersionEntity {
  id: string;
  version: number;
  snapshot: Record<string, unknown>;
  createdAt: string;
}

export interface EstimateEntity {
  id: string;
  reference: string;
  title: string;
  objectComment?: string;
  organizationId: string;
  status: EstimateStatus;
  currency: string;
  issueDate?: string;
  discountPercent: number;
  lines: EstimateLineEntity[];
  totalHT: number;
  totalTTC: number;
  subcontractAmount: number;
  version: number;
  validUntil?: string;
  notes?: string;
  history: EstimateVersionEntity[];
  archivedAt?: string;
  createdAt: string;
  updatedAt: string;
}

interface NormalizedLine {
  catalogItemId?: string;
  superCategoryId?: string;
  label: string;
  description?: string;
  unit: MeasurementUnit;
  unitPrice: number;
  quantity: number;
  extraFee: number;
  hidePrice: boolean;
  styleBold?: boolean;
  styleColor?: string;
  internalNote?: string;
  total: number;
}

const TVA_RATE = 0.2;
const DEFAULT_LOGO_WIDTH_MM = 45;
const LOGO_MAX_HEIGHT_MM = 55;
const DEFAULT_FOOTER_HEIGHT_MM = 20;
const FOOTER_BOTTOM_MARGIN_MM = 10;
const FOOTER_IMAGE_WIDTH_MM = 96;
const FOOTER_IMAGE_MAX_HEIGHT_MM = 15;
const HEADER_TOP_OFFSET_MM = 10;
const HEADER_LINE_TOP_OFFSET_MM = 15;
const HEADER_REPEAT_HEIGHT_MM = 7;
const HEADER_REPEAT_MARGIN_MM = 17;
const CONTENT_TOP_PADDING_MM = 25;
const CONTENT_SIDE_MARGIN_MM = 10;
const CARD_SIDE_MARGIN_MM = 16;
const HEADER_GAP_MM = 58;
const CARD_GAP_MM = 12;
const CARD_HEIGHT_MM = 33;
const CLIENT_CARD_WIDTH_MM = 91;
const DEVIS_CARD_WIDTH_MM = 75;
const EMITTER_CARD_WIDTH_MM = 75;
const SECTION_GAP_MM = 5;
const SUBJECT_BLOCK_GAP_CM = 0.4;
const SUBJECT_COMMENT_GAP_CM = 0.25;
const FONT_SIZE_SUBJECT = 11;
const FONT_SIZE_SUBJECT_COMMENT = 9.5;
const TOTALS_BLOCK_TOP_MARGIN_MM = 15;
const DEFAULT_FOLLOW_UP_DAYS = 15;
const TEMPLATE_DIR = path.join(process.cwd(), 'assets', 'MEP_DEVIS');
const TEMPLATE_PAGE1_FILE = 'ACBIM_Devis_Page1.pdf';
const TEMPLATE_PAGE2_FILE = 'ACBIM_Devis_Page2.pdf';
const PAGE_WIDTH_CM = 21;
const PAGE_HEIGHT_CM = 29.7;
const PAGE1_CONTENT = { x: 1, y: 9.5, width: 19, height: 16.95 };
const PAGE2_CONTENT = { x: 1, y: 1, width: 19, height: 25.4 };
const CLIENT_BOX = { x: 1.6, y: 5.8, width: 9.1, height: 3.3 };
const DEVIS_BOX = { x: 11.9, y: 5.8, width: 7.5, height: 3.3 };
const FOOTER_TEXT_POSITION = { x: 16, y: 27.5 };
const TOTALS_COLUMN_WIDTH_CM = 4;
const CARD_PADDING_CM = 0.35;
const LINE_HEIGHT_MULTIPLIER = 1.2;
const TOTALS_TOP_MARGIN_CM = 0.6;
const TOTALS_DIVIDER_GAP_CM = 0.11;
const TOTALS_ROW_GAP_CM = 0.1;
const AMOUNT_WORDS_GAP_CM = 0.3;
const NOTES_GAP_CM = 0.4;
const ACCEPTANCE_TOP_GAP_CM = 0.6;
const ACCEPTANCE_HEIGHT_CM = 1.9;
const ACCEPTANCE_SIDE_INSET_CM = 0.6;
const ACCEPTANCE_PADDING_CM = 0.3;
const TABLE_HEADER_PADDING_BOTTOM_CM = 0.15;
const ROW_BOTTOM_GAP_CM = 0.15;
const ROW_SEPARATOR_GAP_CM = 0.1;
const FONT_SIZE_CARD_TITLE = 10.5;
const FONT_SIZE_CARD_BODY = 9.5;
const FONT_SIZE_TABLE_HEADER = 9;
const FONT_SIZE_ARTICLE_LABEL = 10;
const FONT_SIZE_ARTICLE_DESC = 9;
const FONT_SIZE_TOTAL_LABEL = 10;
const FONT_SIZE_TOTAL_VALUE = 10;
const FONT_SIZE_TOTAL_GRAND = 11;
const FONT_SIZE_AMOUNT_LABEL = 9.5;
const FONT_SIZE_AMOUNT_VALUE = 9.5;
const FONT_SIZE_NOTES_TITLE = 9.5;
const FONT_SIZE_NOTES_BODY = 9;
const FONT_SIZE_ACCEPTANCE_TITLE = 10;
const FONT_SIZE_ACCEPTANCE_BODY = 9.5;
const FONT_SIZE_FOOTER = 8;
const TOTALS_RIGHT_PADDING_CM = 0.2;
const FREE_LINE_COLORS = new Set([
  '#0f172a',
  '#0ea5e9',
  '#64748b',
  '#f97316',
  '#ef4444',
  '#22c55e',
]);

type EstimatePdfLine = EstimateLine & { catalogItem?: CatalogItem | null };
type EstimatePdfSource = Estimate & { lines: EstimatePdfLine[]; organization: Organization };

interface PdfArticleBlock {
  line: EstimatePdfLine;
  labelLines: string[];
  descriptionLines: string[];
  heightCm: number;
  totalText: string;
  labelBold: boolean;
  labelColor?: string;
}

interface PdfPageLayout {
  lines: PdfArticleBlock[];
  heightUsedCm: number;
}

interface PdfTotalsLayout {
  amountLabelLines: string[];
  amountValueLines: string[];
  notesTitleLines: string[];
  notesLines: string[];
  heightCm: number;
}

interface PdfEstimateLayout {
  pages: PdfPageLayout[];
  totalsLayout: PdfTotalsLayout;
  totalsPageIndex: number;
  totalsStartYcm: number;
  pageContents: { x: number; y: number; width: number; height: number }[];
  subjectLines: string[];
  commentLines: string[];
  subjectBlockHeightCm: number;
}

@Injectable()
export class EstimatesService {
  constructor(
    private readonly organizationsService: OrganizationsService,
    private readonly catalogService: CatalogService,
    private readonly prisma: PrismaService,
  ) {}

  async list(includeArchived = false): Promise<EstimateEntity[]> {
    await this.updateFollowUpStatuses();
    const estimates = await this.prisma.estimate.findMany({
      include: { lines: true, versions: true },
      where: includeArchived ? undefined : { archivedAt: null },
      orderBy: { createdAt: 'desc' },
    });
    return estimates.map((estimate) => this.toEntity(estimate));
  }

  async get(id: string): Promise<EstimateEntity> {
    const estimate = await this.prisma.estimate.findUnique({
      where: { id },
      include: { lines: true, versions: true },
    });
    if (!estimate) {
      throw new NotFoundException(`Devis ${id} introuvable`);
    }
    return this.toEntity(estimate);
  }

  async getPdf(id: string): Promise<{ filename: string; buffer: Buffer }> {
    const estimate = await this.prisma.estimate.findUnique({
      where: { id },
      include: { lines: { include: { catalogItem: true } }, organization: true },
    });
    if (!estimate) {
      throw new NotFoundException(`Devis ${id} introuvable`);
    }

    const orderedEstimate = { ...estimate, lines: this.orderLines(estimate.lines) };
    const buffer = await this.buildEstimatePdf(orderedEstimate);
    const safeReference = estimate.reference.replace(/[^a-zA-Z0-9-_]+/g, '-');
    return {
      filename: `ACBIM_devis-${safeReference}.pdf`,
      buffer,
    };
  }

  async create(payload: CreateEstimateDto): Promise<EstimateEntity> {
    await this.organizationsService.findOne(payload.organizationId);
    const lines = await this.buildLines(payload.lines);
    const discountPercent =
      typeof payload.discountPercent === 'number' && Number.isFinite(payload.discountPercent)
        ? Math.min(Math.max(payload.discountPercent, 0), 100)
        : 0;
    const totals = this.computeTotals(lines, discountPercent);
    const issueDate = payload.issueDate ? new Date(payload.issueDate) : undefined;
    const validUntil = issueDate
      ? addDays(issueDate, 30)
      : payload.validUntil
        ? new Date(payload.validUntil)
        : undefined;
    const versionPayload = {
      lines,
      totals,
      discountPercent,
      issueDate: issueDate?.toISOString() ?? null,
    } as unknown as Prisma.InputJsonValue;
    const status = payload.status ? (payload.status as PrismaEstimateStatus) : PrismaEstimateStatus.DRAFT;
    const baseData = {
      organization: { connect: { id: payload.organizationId } },
      title: payload.title,
      objectComment: payload.objectComment,
      currency: payload.currency ?? 'EUR',
      issueDate,
      discountPercent,
      status,
      sentAt: status === PrismaEstimateStatus.SENT ? new Date() : undefined,
      notes: payload.notes,
      totalHT: totals.ht,
      totalTTC: totals.ttc,
      subcontractAmount: payload.subcontractAmount ?? 0,
      validUntil,
      version: 1,
      lines: {
          create: lines.map((line, index) => ({
            catalogItemId: line.catalogItemId,
            superCategoryId: line.superCategoryId,
            label: line.label,
            description: line.description,
            unit: line.unit as PrismaMeasurementUnit,
            unitPrice: line.unitPrice,
            quantity: line.quantity,
            extraFee: line.extraFee,
            total: line.total,
            hidePrice: line.hidePrice,
            styleBold: line.styleBold ?? true,
            styleColor: line.styleColor ?? null,
            internalNote: line.internalNote,
            position: index + 1,
          })),
        },
      versions: {
        create: {
          version: 1,
          payload: versionPayload,
        },
      },
    };

    for (let attempt = 0; attempt < 5; attempt += 1) {
      const reference = await this.generateReference();
      try {
        const estimate = await this.prisma.estimate.create({
          data: {
            ...baseData,
            reference,
          },
          include: { lines: true, versions: true },
        });
        return this.toEntity(estimate);
      } catch (error) {
        if (
          error instanceof Prisma.PrismaClientKnownRequestError &&
          error.code === 'P2002'
        ) {
          continue;
        }
        throw error;
      }
    }

    throw new ConflictException('Reference de devis deja utilisee, reessayez.');
  }

  async update(id: string, payload: UpdateEstimateDto): Promise<EstimateEntity> {
    const existing = await this.prisma.estimate.findUnique({
      where: { id },
      include: { lines: true, versions: true },
    });
    if (!existing) {
      throw new NotFoundException(`Devis ${id} introuvable`);
    }
    const existingOrder = await this.prisma.order.findFirst({ where: { estimateId: id } });
    if (existingOrder) {
      throw new ConflictException('Devis deja converti en commande.');
    }

    const baseUpdate: Prisma.EstimateUpdateInput = {};
    const discountPercent =
      payload.discountPercent !== undefined
        ? Math.min(Math.max(payload.discountPercent, 0), 100)
        : existing.discountPercent?.toNumber() ?? 0;
    if (payload.title) {
      baseUpdate.title = payload.title;
    }
    if (payload.objectComment !== undefined) {
      baseUpdate.objectComment = payload.objectComment;
    }
    if (payload.validUntil) {
      baseUpdate.validUntil = new Date(payload.validUntil);
    }
    if (payload.issueDate) {
      const issueDate = new Date(payload.issueDate);
      baseUpdate.issueDate = issueDate;
      baseUpdate.validUntil = addDays(issueDate, 30);
    }
    if (payload.currency) {
      baseUpdate.currency = payload.currency;
    }
    if (payload.status) {
      baseUpdate.status = payload.status as PrismaEstimateStatus;
      if (
        payload.status === PrismaEstimateStatus.SENT &&
        existing.status !== PrismaEstimateStatus.SENT
      ) {
        baseUpdate.sentAt = new Date();
      }
    }
    if (payload.notes !== undefined) {
      baseUpdate.notes = payload.notes;
    }
    if (payload.subcontractAmount !== undefined) {
      baseUpdate.subcontractAmount = payload.subcontractAmount;
    }
    if (payload.discountPercent !== undefined) {
      baseUpdate.discountPercent = discountPercent;
    }

    const shouldRecomputeTotals = Boolean(payload.lines) || payload.discountPercent !== undefined;
    if (shouldRecomputeTotals) {
      const lines = payload.lines ? await this.buildLines(payload.lines) : this.mapStoredLines(existing.lines);
      const totals = this.computeTotals(lines, discountPercent);
      const newVersion = existing.version + 1;
      const issueDateValue =
        payload.issueDate !== undefined
          ? new Date(payload.issueDate).toISOString()
          : existing.issueDate?.toISOString() ?? null;
      const versionPayload = {
        lines,
        totals,
        discountPercent,
        issueDate: issueDateValue,
      } as unknown as Prisma.InputJsonValue;

      const operations: Prisma.PrismaPromise<unknown>[] = [
        this.prisma.estimate.update({
          where: { id },
          data: {
            ...baseUpdate,
            totalHT: totals.ht,
            totalTTC: totals.ttc,
            discountPercent,
            version: newVersion,
          },
        }),
        this.prisma.estimateVersion.create({
          data: {
            estimateId: id,
            version: newVersion,
            payload: versionPayload,
          },
        }),
      ];

      if (payload.lines) {
        operations.push(
          this.prisma.estimateLine.deleteMany({ where: { estimateId: id } }),
          this.prisma.estimateLine.createMany({
            data: lines.map((line, index) => ({
              estimateId: id,
              catalogItemId: line.catalogItemId,
              superCategoryId: line.superCategoryId,
              label: line.label,
              description: line.description,
              unit: line.unit as PrismaMeasurementUnit,
              unitPrice: line.unitPrice,
              quantity: line.quantity,
              extraFee: line.extraFee,
              total: line.total,
              hidePrice: line.hidePrice,
              styleBold: line.styleBold ?? true,
              styleColor: line.styleColor ?? null,
              internalNote: line.internalNote,
              position: index + 1,
            })),
          }),
        );
      }

      await this.prisma.$transaction(operations);
      return this.get(id);
    }

    if (Object.keys(baseUpdate).length === 0) {
      return this.toEntity(existing);
    }

    const estimate = await this.prisma.estimate.update({
      where: { id },
      data: baseUpdate,
      include: { lines: true, versions: true },
    });
    return this.toEntity(estimate);
  }

  async remove(id: string): Promise<EstimateEntity> {
    const estimate = await this.prisma.estimate.findUnique({
      where: { id },
      include: { lines: true, versions: true, orders: { select: { id: true } } },
    });
    if (!estimate) {
      throw new NotFoundException(`Devis ${id} introuvable`);
    }
    if (estimate.orders.length > 0) {
      throw new ConflictException('Impossible de supprimer: devis deja converti en commande.');
    }

    await this.prisma.$transaction([
      this.prisma.estimateLine.deleteMany({ where: { estimateId: id } }),
      this.prisma.estimateVersion.deleteMany({ where: { estimateId: id } }),
      this.prisma.estimate.delete({ where: { id } }),
    ]);

    return this.toEntity(estimate);
  }

  private async buildLines(lines: EstimateLineDto[]): Promise<NormalizedLine[]> {
    return Promise.all(
      lines.map(async (line) => {
        let label = line.label;
        let unit = line.unit;
        let unitPrice = line.unitPrice;
        let description = line.description?.trim() || undefined;
        const internalNote = line.internalNote?.trim() || undefined;
        const superCategoryId =
          !line.catalogItemId && line.superCategoryId?.trim()
            ? line.superCategoryId
            : undefined;
        let extraFee = typeof line.extraFee === 'number' && Number.isFinite(line.extraFee)
          ? Math.max(0, line.extraFee)
          : 0;
        let hidePrice = Boolean(line.hidePrice);
        let styleBold = line.styleBold;
        let styleColor = normalizeLineColor(line.styleColor);

        if (line.catalogItemId) {
          try {
            const catalogItem = await this.catalogService.get(line.catalogItemId);
            label = line.label || catalogItem.label;
            unit = line.unit ?? catalogItem.unit;
            unitPrice = line.unitPrice ?? catalogItem.unitPrice;
            description = catalogItem.description?.trim() || undefined;
            hidePrice = catalogItem.hidePrice ?? false;
          } catch (error) {
            // fallback to provided values when catalog item is missing
          }
        }

        if (line.catalogItemId) {
          styleBold = undefined;
          styleColor = undefined;
        }
        if (hidePrice) {
          unitPrice = 0;
          extraFee = 0;
        }
        const total = hidePrice ? 0 : unitPrice * line.quantity + extraFee;
        return {
          catalogItemId: line.catalogItemId,
          superCategoryId,
          label,
          description,
          unit,
          unitPrice,
          quantity: line.quantity,
          extraFee,
          hidePrice,
          styleBold,
          styleColor,
          internalNote,
          total,
        };
      }),
    );
  }

  private mapStoredLines(lines: EstimateLine[]): NormalizedLine[] {
    return lines.map((line) => ({
      catalogItemId: line.catalogItemId ?? undefined,
      superCategoryId: line.superCategoryId ?? undefined,
      label: line.label,
      description: line.description ?? undefined,
      unit: line.unit as MeasurementUnit,
      unitPrice: line.unitPrice.toNumber(),
      quantity: line.quantity.toNumber(),
      extraFee: line.extraFee?.toNumber() ?? 0,
      hidePrice: line.hidePrice ?? false,
      styleBold: line.styleBold ?? undefined,
      styleColor: normalizeLineColor(line.styleColor ?? undefined),
      internalNote: line.internalNote ?? undefined,
      total: line.hidePrice ? 0 : line.total.toNumber(),
    }));
  }

  private computeTotals(
    lines: NormalizedLine[],
    discountPercent = 0,
  ): { ht: number; ttc: number } {
    const grossHT = lines.reduce((acc, line) => acc + (line.hidePrice ? 0 : line.total), 0);
    const boundedDiscount = Math.min(Math.max(discountPercent, 0), 100);
    const discountedHT = Math.round(grossHT * (1 - boundedDiscount / 100) * 100) / 100;
    return { ht: discountedHT, ttc: Math.round(discountedHT * (1 + TVA_RATE) * 100) / 100 };
  }

  private async getFollowUpDelayDays(): Promise<number> {
    const settings = await this.prisma.companySettings.findFirst({
      select: { estimateFollowUpDays: true },
    });
    const value = settings?.estimateFollowUpDays;
    if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
      return Math.floor(value);
    }
    return DEFAULT_FOLLOW_UP_DAYS;
  }

  private async updateFollowUpStatuses(): Promise<void> {
    const followUpDays = await this.getFollowUpDelayDays();
    const cutoff = new Date(Date.now() - followUpDays * 24 * 60 * 60 * 1000);
    const candidates = await this.prisma.estimate.findMany({
      where: {
        status: PrismaEstimateStatus.SENT,
        archivedAt: null,
        orders: { none: {} },
        OR: [{ sentAt: { lte: cutoff } }, { sentAt: null, updatedAt: { lte: cutoff } }],
      },
      select: { id: true },
    });
    if (candidates.length === 0) {
      return;
    }
    await this.prisma.estimate.updateMany({
      where: { id: { in: candidates.map((item) => item.id) } },
      data: { status: PrismaEstimateStatus.FOLLOW_UP },
    });
  }

  private async generateReference(): Promise<string> {
    const year = new Date().getFullYear();
    const prefix = `DEV-${year}-`;
    const lastEstimate = await this.prisma.estimate.findFirst({
      where: { reference: { startsWith: prefix } },
      orderBy: { reference: 'desc' },
      select: { reference: true },
    });
    const lastReference = lastEstimate?.reference ?? '';
    const match = lastReference.match(new RegExp(`^DEV-${year}-(\\d+)$`));
    const lastSequence = match ? Number.parseInt(match[1], 10) : 0;
    const sequence = Number.isFinite(lastSequence) ? lastSequence + 1 : 1;
    return `${prefix}${sequence.toString().padStart(4, '0')}`;
  }

  private toEntity(
    estimate: Estimate & { lines?: EstimateLine[]; versions?: EstimateVersion[] },
  ): EstimateEntity {
    const lines = this.orderLines(estimate.lines ?? []);
    const versions = estimate.versions ?? [];
    return {
      id: estimate.id,
      reference: estimate.reference,
      title: estimate.title,
      objectComment: estimate.objectComment ?? undefined,
      organizationId: estimate.organizationId,
      status: estimate.status as EstimateStatus,
      currency: estimate.currency,
      issueDate: estimate.issueDate?.toISOString(),
      discountPercent: estimate.discountPercent?.toNumber() ?? 0,
      lines: lines.map((line) => ({
        id: line.id,
        catalogItemId: line.catalogItemId ?? undefined,
        superCategoryId: line.superCategoryId ?? undefined,
        label: line.label,
        description: line.description ?? undefined,
        unit: line.unit as MeasurementUnit,
        unitPrice: line.unitPrice.toNumber(),
        quantity: line.quantity.toNumber(),
        extraFee: line.extraFee?.toNumber() ?? 0,
        hidePrice: line.hidePrice ?? false,
        styleBold: line.styleBold ?? true,
        styleColor: line.styleColor ?? undefined,
        total: line.hidePrice ? 0 : line.total.toNumber(),
        internalNote: line.internalNote ?? undefined,
      })),
      totalHT: estimate.totalHT.toNumber(),
      totalTTC: estimate.totalTTC.toNumber(),
      subcontractAmount: estimate.subcontractAmount.toNumber(),
      version: estimate.version,
      validUntil: estimate.validUntil?.toISOString(),
      notes: estimate.notes ?? undefined,
      history: versions
        .map((version) => ({
          id: version.id,
          version: version.version,
          snapshot: version.payload as Record<string, unknown>,
          createdAt: version.createdAt.toISOString(),
        }))
        .sort((a, b) => a.version - b.version),
      archivedAt: estimate.archivedAt?.toISOString(),
      createdAt: estimate.createdAt.toISOString(),
      updatedAt: estimate.updatedAt.toISOString(),
    };
  }

  private orderLines(lines: EstimateLine[]): EstimateLine[] {
    if (!lines.length) {
      return lines;
    }
    const hasPosition = lines.some((line) => line.position && line.position > 0);
    if (!hasPosition) {
      return lines;
    }
    return [...lines]
      .map((line, index) => ({ line, index }))
      .sort((a, b) => {
        if (a.line.position === b.line.position) {
          return a.index - b.index;
        }
        return (a.line.position ?? 0) - (b.line.position ?? 0);
      })
      .map((item) => item.line);
  }

  private async buildEstimatePdf(estimate: EstimatePdfSource): Promise<Buffer> {
    const templates = await this.loadEstimateTemplates();
    const pdfDoc = await PDFDocument.create();
    const fontRegular = await pdfDoc.embedFont(StandardFonts.Helvetica);
    const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
    const layout = this.buildEstimatePdfLayout(estimate, fontRegular, fontBold);
    const totalPages = layout.pages.length;

    for (let pageIndex = 0; pageIndex < totalPages; pageIndex += 1) {
      const baseDoc = pageIndex === 0 ? templates.page1 : templates.page2;
      const [templatePage] = await pdfDoc.copyPages(baseDoc, [0]);
      pdfDoc.addPage(templatePage);
      this.drawEstimatePage(
        templatePage,
        estimate,
        layout,
        pageIndex,
        totalPages,
        fontRegular,
        fontBold,
      );
    }

    const pdfBytes = await pdfDoc.save();
    return Buffer.from(pdfBytes);
  }

  private async loadEstimateTemplates(): Promise<{ page1: PDFDocument; page2: PDFDocument }> {
    const page1Path = path.join(TEMPLATE_DIR, TEMPLATE_PAGE1_FILE);
    const page2Path = path.join(TEMPLATE_DIR, TEMPLATE_PAGE2_FILE);
    const [page1Bytes, page2Bytes] = await Promise.all([
      fs.readFile(page1Path),
      fs.readFile(page2Path),
    ]);
    const [page1, page2] = await Promise.all([
      PDFDocument.load(page1Bytes),
      PDFDocument.load(page2Bytes),
    ]);
    return { page1, page2 };
  }

  private buildEstimatePdfLayout(
    estimate: EstimatePdfSource,
    fontRegular: PDFFont,
    fontBold: PDFFont,
  ): PdfEstimateLayout {
    const articleWidthPt = cmToPt(PAGE1_CONTENT.width - TOTALS_COLUMN_WIDTH_CM);
    const tableHeaderHeightCm = lineHeightCm(FONT_SIZE_TABLE_HEADER) + TABLE_HEADER_PADDING_BOTTOM_CM;
    const currency = estimate.currency || 'EUR';
    const subjectText = estimate.title?.trim() || 'Devis';
    const subjectLabel = `Objet : ${subjectText}`;
    const subjectLines = wrapText(subjectLabel, fontBold, FONT_SIZE_SUBJECT, cmToPt(PAGE1_CONTENT.width));
    const commentSource = estimate.objectComment?.trim() ?? '';
    const commentLabel = commentSource ? `Commentaire : ${commentSource}` : '';
    const commentLines = commentLabel
      ? wrapText(commentLabel, fontRegular, FONT_SIZE_SUBJECT_COMMENT, cmToPt(PAGE1_CONTENT.width))
      : [];
    let subjectBlockHeightCm = subjectLines.length * lineHeightCm(FONT_SIZE_SUBJECT);
    if (commentLines.length) {
      subjectBlockHeightCm += SUBJECT_COMMENT_GAP_CM;
      subjectBlockHeightCm += commentLines.length * lineHeightCm(FONT_SIZE_SUBJECT_COMMENT);
    }
    subjectBlockHeightCm += SUBJECT_BLOCK_GAP_CM;

    const page1Content = {
      x: PAGE1_CONTENT.x,
      y: PAGE1_CONTENT.y + subjectBlockHeightCm,
      width: PAGE1_CONTENT.width,
      height: PAGE1_CONTENT.height - subjectBlockHeightCm,
    };
    const blocks = estimate.lines.map((line) =>
      this.buildArticleBlock(line, articleWidthPt, fontRegular, fontBold, currency),
    );
    const pages: PdfPageLayout[] = [];
    const pageContents: { x: number; y: number; width: number; height: number }[] = [];
    let pageIndex = 0;
    let currentPage: PdfPageLayout = { lines: [], heightUsedCm: tableHeaderHeightCm };
    pages.push(currentPage);
    pageContents.push(page1Content);

    for (const block of blocks) {
      const content = pageIndex === 0 ? page1Content : PAGE2_CONTENT;
      if (currentPage.lines.length === 0) {
        currentPage.heightUsedCm = tableHeaderHeightCm;
      }
      const hasRoom = currentPage.heightUsedCm + block.heightCm <= content.height;
      if (!hasRoom && currentPage.lines.length > 0) {
        pageIndex += 1;
        currentPage = { lines: [], heightUsedCm: tableHeaderHeightCm };
        pages.push(currentPage);
        if (pageIndex === 0) {
          pageContents.push(page1Content);
        } else {
          pageContents.push(PAGE2_CONTENT);
        }
      }
      currentPage.lines.push(block);
      currentPage.heightUsedCm += block.heightCm;
    }

    const totalsLayout = this.buildTotalsLayout(estimate, fontRegular, fontBold);
    let totalsPageIndex = pages.length - 1;
    let totalsStartYcm: number;
    if (pages[totalsPageIndex].lines.length === 0) {
      pages[totalsPageIndex].heightUsedCm = 0;
    }
    const totalsContent = totalsPageIndex === 0 ? page1Content : PAGE2_CONTENT;
    const remainingHeightCm = totalsContent.height - pages[totalsPageIndex].heightUsedCm;
    if (totalsLayout.heightCm > remainingHeightCm) {
      pages.push({ lines: [], heightUsedCm: 0 });
      totalsPageIndex = pages.length - 1;
      const nextContent = totalsPageIndex === 0 ? page1Content : PAGE2_CONTENT;
      totalsStartYcm = nextContent.y;
      pageContents.push(totalsPageIndex === 0 ? page1Content : PAGE2_CONTENT);
    } else {
      totalsStartYcm = totalsContent.y + pages[totalsPageIndex].heightUsedCm;
    }

    return {
      pages,
      totalsLayout,
      totalsPageIndex,
      totalsStartYcm,
      pageContents,
      subjectLines,
      commentLines,
      subjectBlockHeightCm,
    };
  }

  private buildArticleBlock(
    line: EstimatePdfLine,
    articleWidthPt: number,
    fontRegular: PDFFont,
    fontBold: PDFFont,
    currency: string,
  ): PdfArticleBlock {
    const isFreeLine = !line.catalogItemId;
    const labelBold = !isFreeLine || (line.styleBold ?? true);
    const labelFont = labelBold ? fontBold : fontRegular;
    const labelLines = wrapText(line.label, labelFont, FONT_SIZE_ARTICLE_LABEL, articleWidthPt);
    const descriptionSource = (line.description ?? line.catalogItem?.description ?? '').trim();
    const descriptionLines = descriptionSource
      ? wrapMultilineText(descriptionSource, fontRegular, FONT_SIZE_ARTICLE_DESC, articleWidthPt)
      : [];
    const labelHeightCm = labelLines.length * lineHeightCm(FONT_SIZE_ARTICLE_LABEL);
    const descriptionHeightCm = descriptionLines.length
      ? ROW_SEPARATOR_GAP_CM + descriptionLines.length * lineHeightCm(FONT_SIZE_ARTICLE_DESC)
      : 0;
    const heightCm = labelHeightCm + descriptionHeightCm + ROW_BOTTOM_GAP_CM + ROW_SEPARATOR_GAP_CM;
    const totalText = line.hidePrice ? '' : formatMoneyFr(line.total.toNumber(), currency);
    const labelColor = isFreeLine ? normalizeLineColor(line.styleColor) : undefined;
    return {
      line,
      labelLines,
      descriptionLines,
      heightCm,
      totalText,
      labelBold,
      labelColor,
    };
  }

  private buildTotalsLayout(
    estimate: EstimatePdfSource,
    fontRegular: PDFFont,
    fontBold: PDFFont,
  ): PdfTotalsLayout {
    const contentWidthPt = cmToPt(PAGE1_CONTENT.width);
    const amountInWordsBase = formatAmountInWords(estimate.totalTTC.toNumber());
    const amountInWords = amountInWordsBase
      ? `${amountInWordsBase} toutes taxes comprises`
      : '';
    const amountLabelLines = wrapText(
      "Le present devis s'eleve a la somme de :",
      fontRegular,
      FONT_SIZE_AMOUNT_LABEL,
      contentWidthPt,
    );
    const amountValueLines = amountInWords
      ? wrapText(amountInWords, fontBold, FONT_SIZE_AMOUNT_VALUE, contentWidthPt)
      : [];
    const discountPercent = estimate.discountPercent?.toNumber() ?? 0;
    const totalsRowSizes =
      discountPercent > 0
        ? [
            FONT_SIZE_TOTAL_LABEL,
            FONT_SIZE_TOTAL_LABEL,
            FONT_SIZE_TOTAL_LABEL,
            FONT_SIZE_TOTAL_LABEL,
            FONT_SIZE_TOTAL_GRAND,
          ]
        : [FONT_SIZE_TOTAL_LABEL, FONT_SIZE_TOTAL_LABEL, FONT_SIZE_TOTAL_GRAND];
    const notesTitleLines = estimate.notes
      ? wrapText('Notes', fontBold, FONT_SIZE_NOTES_TITLE, contentWidthPt)
      : [];
    const notesLines = estimate.notes
      ? wrapMultilineText(estimate.notes, fontRegular, FONT_SIZE_NOTES_BODY, contentWidthPt)
      : [];

    let heightCm = TOTALS_TOP_MARGIN_CM;
    heightCm += TOTALS_DIVIDER_GAP_CM;
    heightCm += totalsRowSizes.reduce((acc, size) => acc + lineHeightCm(size), 0);
    heightCm += TOTALS_ROW_GAP_CM * Math.max(0, totalsRowSizes.length - 1);
    if (amountLabelLines.length || amountValueLines.length) {
      heightCm += AMOUNT_WORDS_GAP_CM;
      heightCm += amountLabelLines.length * lineHeightCm(FONT_SIZE_AMOUNT_LABEL);
      heightCm += amountValueLines.length * lineHeightCm(FONT_SIZE_AMOUNT_VALUE);
    }
    if (notesLines.length) {
      heightCm += NOTES_GAP_CM;
      heightCm += notesTitleLines.length * lineHeightCm(FONT_SIZE_NOTES_TITLE);
      heightCm += notesLines.length * lineHeightCm(FONT_SIZE_NOTES_BODY);
    }
    heightCm += ACCEPTANCE_TOP_GAP_CM + ACCEPTANCE_HEIGHT_CM;
    return { amountLabelLines, amountValueLines, notesTitleLines, notesLines, heightCm };
  }

  private drawEstimatePage(
    page: PDFPage,
    estimate: EstimatePdfSource,
    layout: PdfEstimateLayout,
    pageIndex: number,
    totalPages: number,
    fontRegular: PDFFont,
    fontBold: PDFFont,
  ): void {
    const colors = {
      text: rgb(0.06, 0.09, 0.16),
      muted: rgb(0.39, 0.45, 0.55),
      header: rgb(0.27, 0.33, 0.41),
      line: rgb(0.89, 0.91, 0.94),
      divider: rgb(0.12, 0.16, 0.23),
      acceptance: rgb(0.86, 0.92, 0.98),
    };

    if (pageIndex === 0) {
      this.drawHeaderCards(page, estimate, fontRegular, fontBold, colors);
    }

    const content = layout.pageContents[pageIndex] ?? (pageIndex === 0 ? PAGE1_CONTENT : PAGE2_CONTENT);
    if (pageIndex === 0) {
      this.drawSubjectBlock(
        page,
        layout.subjectLines,
        layout.commentLines,
        content.x,
        content.y - layout.subjectBlockHeightCm,
        fontRegular,
        fontBold,
        colors,
      );
    }
    const pageLayout = layout.pages[pageIndex];
    if (pageLayout.lines.length > 0) {
      this.drawArticleTable(page, content, pageLayout, fontRegular, fontBold, colors);
    }

    if (layout.totalsPageIndex === pageIndex) {
      this.drawTotalsBlock(
        page,
        estimate,
        layout.totalsLayout,
        layout.totalsStartYcm,
        content,
        fontRegular,
        fontBold,
        colors,
      );
    }

    this.drawFooterText(page, estimate.reference, pageIndex, totalPages, fontRegular, colors);
  }

  private drawSubjectBlock(
    page: PDFPage,
    subjectLines: string[],
    commentLines: string[],
    startXcm: number,
    startYcm: number,
    fontRegular: PDFFont,
    fontBold: PDFFont,
    colors: Record<string, ReturnType<typeof rgb>>,
  ): void {
    let cursorYcm = startYcm;
    for (const line of subjectLines) {
      drawTextTop(page, line, startXcm, cursorYcm, fontBold, FONT_SIZE_SUBJECT, colors.text);
      cursorYcm += lineHeightCm(FONT_SIZE_SUBJECT);
    }
    if (commentLines.length) {
      cursorYcm += SUBJECT_COMMENT_GAP_CM;
      for (const line of commentLines) {
        drawTextTop(page, line, startXcm, cursorYcm, fontRegular, FONT_SIZE_SUBJECT_COMMENT, colors.text);
        cursorYcm += lineHeightCm(FONT_SIZE_SUBJECT_COMMENT);
      }
    }
  }

  private drawHeaderCards(
    page: PDFPage,
    estimate: EstimatePdfSource,
    fontRegular: PDFFont,
    fontBold: PDFFont,
    colors: Record<string, ReturnType<typeof rgb>>,
  ): void {
    const clientXcm = CLIENT_BOX.x + CARD_PADDING_CM;
    const clientYcm = CLIENT_BOX.y + CARD_PADDING_CM;
    const clientWidthPt = cmToPt(CLIENT_BOX.width - CARD_PADDING_CM * 2);
    let cursorYcm = clientYcm;
    drawTextTop(page, 'Client', clientXcm, cursorYcm, fontBold, FONT_SIZE_CARD_TITLE, colors.text);
    cursorYcm += lineHeightCm(FONT_SIZE_CARD_TITLE);
    drawTextTop(
      page,
      estimate.organization.name,
      clientXcm,
      cursorYcm,
      fontBold,
      FONT_SIZE_CARD_BODY,
      colors.text,
    );
    cursorYcm += lineHeightCm(FONT_SIZE_CARD_BODY);
    const clientLines = buildClientLinesPlain(estimate.organization);
    for (const line of clientLines) {
      const wrapped = wrapText(line, fontRegular, FONT_SIZE_CARD_BODY, clientWidthPt);
      for (const segment of wrapped) {
        drawTextTop(
          page,
          segment,
          clientXcm,
          cursorYcm,
          fontRegular,
          FONT_SIZE_CARD_BODY,
          colors.text,
        );
        cursorYcm += lineHeightCm(FONT_SIZE_CARD_BODY);
      }
    }

    const issueDate = estimate.issueDate ?? estimate.createdAt;
    const validUntil = estimate.validUntil ?? addDays(issueDate, 30);
    const subject = estimate.title?.trim() || 'Devis';
    const devisLines = [
      `Reference: ${estimate.reference}`,
      `Date: ${formatDate(issueDate)}`,
      `Valide jusqu'au: ${formatDate(validUntil)}`,
      `Objet: ${subject}`,
    ];
    const devisXcm = DEVIS_BOX.x + CARD_PADDING_CM;
    const devisYcm = DEVIS_BOX.y + CARD_PADDING_CM;
    const devisWidthPt = cmToPt(DEVIS_BOX.width - CARD_PADDING_CM * 2);
    cursorYcm = devisYcm;
    drawTextTop(page, 'Devis', devisXcm, cursorYcm, fontBold, FONT_SIZE_CARD_TITLE, colors.text);
    cursorYcm += lineHeightCm(FONT_SIZE_CARD_TITLE);
    for (const line of devisLines) {
      const wrapped = wrapText(line, fontRegular, FONT_SIZE_CARD_BODY, devisWidthPt);
      for (const segment of wrapped) {
        drawTextTop(
          page,
          segment,
          devisXcm,
          cursorYcm,
          fontRegular,
          FONT_SIZE_CARD_BODY,
          colors.text,
        );
        cursorYcm += lineHeightCm(FONT_SIZE_CARD_BODY);
      }
    }
  }

  private drawArticleTable(
    page: PDFPage,
    content: { x: number; y: number; width: number; height: number },
    pageLayout: PdfPageLayout,
    fontRegular: PDFFont,
    fontBold: PDFFont,
    colors: Record<string, ReturnType<typeof rgb>>,
  ): void {
    const headerHeightCm = lineHeightCm(FONT_SIZE_TABLE_HEADER) + TABLE_HEADER_PADDING_BOTTOM_CM;
    const headerYcm = content.y;
    drawTextTop(
      page,
      'ARTICLE',
      content.x,
      headerYcm,
      fontBold,
      FONT_SIZE_TABLE_HEADER,
      colors.header,
    );
    drawTextTopRight(
      page,
      'TOTAL',
      content.x + content.width - TOTALS_RIGHT_PADDING_CM,
      headerYcm,
      fontBold,
      FONT_SIZE_TABLE_HEADER,
      colors.header,
    );
    drawLineCm(
      page,
      content.x,
      headerYcm + headerHeightCm,
      content.x + content.width,
      headerYcm + headerHeightCm,
      colors.line,
      0.5,
    );

    let cursorYcm = content.y + headerHeightCm;
    const totalRightXcm = content.x + content.width - TOTALS_RIGHT_PADDING_CM;

      for (const block of pageLayout.lines) {
        const rowTopYcm = cursorYcm;
        const labelFont = block.labelBold ? fontBold : fontRegular;
        const labelColor = block.labelColor ? parseHexColor(block.labelColor) : null;
        const labelTextColor = labelColor ?? colors.text;
        for (const line of block.labelLines) {
          drawTextTop(
            page,
            line,
            content.x,
            cursorYcm,
            labelFont,
            FONT_SIZE_ARTICLE_LABEL,
            labelTextColor,
          );
          cursorYcm += lineHeightCm(FONT_SIZE_ARTICLE_LABEL);
        }
        if (block.descriptionLines.length) {
          cursorYcm += ROW_SEPARATOR_GAP_CM;
        for (const line of block.descriptionLines) {
          drawTextTop(
            page,
            line,
            content.x,
            cursorYcm,
            fontRegular,
            FONT_SIZE_ARTICLE_DESC,
            colors.muted,
            );
            cursorYcm += lineHeightCm(FONT_SIZE_ARTICLE_DESC);
          }
        }
        if (block.totalText) {
          drawTextTopRight(
            page,
            block.totalText,
            totalRightXcm,
            rowTopYcm,
            fontRegular,
            FONT_SIZE_ARTICLE_LABEL,
            colors.text,
          );
        }
        cursorYcm += ROW_BOTTOM_GAP_CM;
      drawLineCm(
        page,
        content.x,
        cursorYcm,
        content.x + content.width,
        cursorYcm,
        colors.line,
        0.5,
      );
      cursorYcm += ROW_SEPARATOR_GAP_CM;
    }
  }

  private drawTotalsBlock(
    page: PDFPage,
    estimate: EstimatePdfSource,
    totalsLayout: PdfTotalsLayout,
    totalsStartYcm: number,
    content: { x: number; y: number; width: number; height: number },
    fontRegular: PDFFont,
    fontBold: PDFFont,
    colors: Record<string, ReturnType<typeof rgb>>,
  ): void {
    const currency = estimate.currency || 'EUR';
    const grossHT = sumBillableTotals(estimate.lines);
    const discountPercent = estimate.discountPercent?.toNumber() ?? 0;
    const totalHT = estimate.totalHT.toNumber();
    const totalTTC = estimate.totalTTC.toNumber();
    const tvaAmount = Math.max(0, Math.round((totalTTC - totalHT) * 100) / 100);
    const discountAmount = Math.round(grossHT * (discountPercent / 100) * 100) / 100;
    const totalsLeftXcm = content.x + content.width - DEVIS_BOX.width;
    const totalsRightXcm = content.x + content.width - TOTALS_RIGHT_PADDING_CM;
    let cursorYcm = totalsStartYcm + TOTALS_TOP_MARGIN_CM;
    drawLineCm(
      page,
      content.x,
      cursorYcm,
      content.x + content.width,
      cursorYcm,
      colors.divider,
      1.2,
    );
    cursorYcm += TOTALS_DIVIDER_GAP_CM;

    const totalsRows =
      discountPercent > 0
        ? [
            { label: 'Total HT avant remise', value: formatMoneyFr(grossHT, currency), bold: false },
            {
              label: `Remise (${formatPercent(discountPercent)})`,
              value: formatMoneyFr(-discountAmount, currency),
              bold: false,
            },
            { label: 'Total HT apres remise', value: formatMoneyFr(totalHT, currency), bold: false },
            { label: 'TVA (20%)', value: formatMoneyFr(tvaAmount, currency), bold: false },
            { label: 'Total TTC', value: formatMoneyFr(totalTTC, currency), bold: true },
          ]
        : [
            { label: 'Total HT', value: formatMoneyFr(totalHT, currency), bold: false },
            { label: 'TVA (20%)', value: formatMoneyFr(tvaAmount, currency), bold: false },
            { label: 'Total TTC', value: formatMoneyFr(totalTTC, currency), bold: true },
          ];

    for (const row of totalsRows) {
      const size = row.bold ? FONT_SIZE_TOTAL_GRAND : FONT_SIZE_TOTAL_LABEL;
      const font = row.bold ? fontBold : fontRegular;
      drawTextTop(page, row.label, totalsLeftXcm, cursorYcm, font, size, colors.text);
      drawTextTopRight(page, row.value, totalsRightXcm, cursorYcm, font, size, colors.text);
      cursorYcm += lineHeightCm(size);
      cursorYcm += TOTALS_ROW_GAP_CM;
    }

    if (totalsLayout.amountLabelLines.length || totalsLayout.amountValueLines.length) {
      cursorYcm += AMOUNT_WORDS_GAP_CM;
      for (const line of totalsLayout.amountLabelLines) {
        drawTextTop(
          page,
          line,
          content.x,
          cursorYcm,
          fontRegular,
          FONT_SIZE_AMOUNT_LABEL,
          colors.text,
        );
        cursorYcm += lineHeightCm(FONT_SIZE_AMOUNT_LABEL);
      }
      for (const line of totalsLayout.amountValueLines) {
        drawTextTop(page, line, content.x, cursorYcm, fontBold, FONT_SIZE_AMOUNT_VALUE, colors.text);
        cursorYcm += lineHeightCm(FONT_SIZE_AMOUNT_VALUE);
      }
    }

    if (totalsLayout.notesLines.length) {
      cursorYcm += NOTES_GAP_CM;
      for (const line of totalsLayout.notesTitleLines) {
        drawTextTop(page, line, content.x, cursorYcm, fontBold, FONT_SIZE_NOTES_TITLE, colors.text);
        cursorYcm += lineHeightCm(FONT_SIZE_NOTES_TITLE);
      }
      for (const line of totalsLayout.notesLines) {
        drawTextTop(page, line, content.x, cursorYcm, fontRegular, FONT_SIZE_NOTES_BODY, colors.text);
        cursorYcm += lineHeightCm(FONT_SIZE_NOTES_BODY);
      }
    }

    cursorYcm += ACCEPTANCE_TOP_GAP_CM;
    const acceptanceXcm = content.x + ACCEPTANCE_SIDE_INSET_CM;
    const acceptanceWidthCm = content.width - ACCEPTANCE_SIDE_INSET_CM * 2;
    drawRectCm(
      page,
      acceptanceXcm,
      cursorYcm,
      acceptanceWidthCm,
      ACCEPTANCE_HEIGHT_CM,
      colors.acceptance,
    );
    const acceptanceTextXcm = acceptanceXcm + ACCEPTANCE_PADDING_CM;
    let acceptanceTextYcm = cursorYcm + ACCEPTANCE_PADDING_CM;
    drawTextTop(
      page,
      'Bon pour Accord',
      acceptanceTextXcm,
      acceptanceTextYcm,
      fontBold,
      FONT_SIZE_ACCEPTANCE_TITLE,
      colors.text,
    );
    acceptanceTextYcm += lineHeightCm(FONT_SIZE_ACCEPTANCE_TITLE);
    drawTextTop(
      page,
      'Devis accepte le :',
      acceptanceTextXcm,
      acceptanceTextYcm,
      fontRegular,
      FONT_SIZE_ACCEPTANCE_BODY,
      colors.text,
    );
    acceptanceTextYcm += lineHeightCm(FONT_SIZE_ACCEPTANCE_BODY);
    drawTextTop(
      page,
      'Signature :',
      acceptanceTextXcm,
      acceptanceTextYcm,
      fontRegular,
      FONT_SIZE_ACCEPTANCE_BODY,
      colors.text,
    );
  }

  private drawFooterText(
    page: PDFPage,
    reference: string,
    pageIndex: number,
    totalPages: number,
    fontRegular: PDFFont,
    colors: Record<string, ReturnType<typeof rgb>>,
  ): void {
    const footerLabel = `${pageIndex + 1}/${totalPages} - Devis ${reference}`;
    drawTextTop(page, footerLabel, FOOTER_TEXT_POSITION.x, FOOTER_TEXT_POSITION.y, fontRegular, FONT_SIZE_FOOTER, colors.text);
  }

  private buildEstimateHtml(estimate: EstimatePdfSource, settings: CompanySettings | null): string {
    const currency = estimate.currency || 'EUR';
    const discountPercent = estimate.discountPercent?.toNumber() ?? 0;
    const grossHT = sumBillableTotals(estimate.lines);
    const totalHT = estimate.totalHT.toNumber();
    const totalTTC = estimate.totalTTC.toNumber();
    const tvaAmount = Math.max(0, Math.round((totalTTC - totalHT) * 100) / 100);
    const discountAmount = Math.round(grossHT * (discountPercent / 100) * 100) / 100;

    const logoWidth = settings?.logoWidthMm ?? DEFAULT_LOGO_WIDTH_MM;
    const footerHeight = settings?.footerHeightMm ?? DEFAULT_FOOTER_HEIGHT_MM;
    const footerMargin = Math.ceil(footerHeight + FOOTER_BOTTOM_MARGIN_MM);
    const clientLines = buildClientLines(estimate.organization);
    const companyEmitterLines = buildCompanyEmitterLines(settings);
    const validUntil = estimate.validUntil ?? addDays(estimate.createdAt, 30);
    const subject = estimate.title?.trim() || 'Devis';
    const amountInWordsBase = formatAmountInWords(totalTTC);
    const amountInWords = amountInWordsBase
      ? `${amountInWordsBase} toutes taxes comprises`
      : '';
    const headerLine = buildHeaderLine(settings, estimate.reference);

    const linesHtml = estimate.lines
      .map((line) => {
        const total = line.total.toNumber();
        const description = (line.description ?? line.catalogItem?.description)?.trim();
        const descriptionHtml = description
          ? `<div class="line-description">${formatMultiline(description)}</div>`
          : '';
        return `
          <tr>
            <td>
              <div class="line-label">${escapeHtml(line.label)}</div>
              ${descriptionHtml}
            </td>
            <td class="cell-right">${formatMoney(total, currency)}</td>
          </tr>
        `;
      })
      .join('');

    const notesHtml = estimate.notes
      ? `
        <section class="notes">
          <h4>Notes</h4>
          <div class="notes-body">${formatMultiline(estimate.notes)}</div>
        </section>
      `
      : '';

    const logoHtml = settings?.logoDataUrl
      ? `<img class="logo" src="${settings.logoDataUrl}" style="width: ${logoWidth}mm;" />`
      : '';

    const headerContactHtml = companyEmitterLines.length
      ? `<div class="card header-emitter">
          ${companyEmitterLines
            .map((line) => `<div class="header-contact-line">${line}</div>`)
            .join('')}
        </div>`
      : '';

    const headerHtml = logoHtml || headerContactHtml
      ? `
        <section class="header-main">
          <div class="header-logo" style="width: ${logoWidth}mm;">${logoHtml}</div>
          ${headerContactHtml}
        </section>
      `
      : '';

    const amountInWordsHtml = amountInWords
      ? `<div class="amount-words">
          <div class="amount-words-label">Le present devis s'eleve a la somme de :</div>
          <div class="amount-words-value">${escapeHtml(amountInWords)}</div>
        </div>`
      : '';

    const totalsRows =
      discountPercent > 0
        ? [
            { label: 'Total HT avant remise', value: formatMoney(grossHT, currency) },
            { label: `Remise (${formatPercent(discountPercent)})`, value: formatMoney(-discountAmount, currency) },
            { label: 'Total HT apres remise', value: formatMoney(totalHT, currency) },
            { label: 'TVA (20%)', value: formatMoney(tvaAmount, currency) },
            { label: 'Total TTC', value: formatMoney(totalTTC, currency) },
          ]
        : [
            { label: 'Total HT', value: formatMoney(totalHT, currency) },
            { label: 'TVA (20%)', value: formatMoney(tvaAmount, currency) },
            { label: 'Total TTC', value: formatMoney(totalTTC, currency) },
          ];
    const totalsRowsHtml = totalsRows
      .map(
        (row) => `
            <tr>
              <td>${row.label}</td>
              <td class="cell-right">${row.value}</td>
            </tr>
          `,
      )
      .join('');

    const acceptanceHtml = `
      <section class="acceptance">
        <div class="acceptance-title">Bon pour Accord</div>
        <div class="acceptance-row">Devis accepte le :</div>
        <div class="acceptance-row">Signature :</div>
      </section>
    `;

    const headerLineHtml = headerLine
      ? `<div class="page-header-line">${headerLine}</div><div class="page-header-mask"></div>`
      : '';

    return `
<!DOCTYPE html>
<html lang="fr">
  <head>
    <meta charset="utf-8" />
    <title>Devis ${escapeHtml(estimate.reference)}</title>
    <style>
      @page { size: A4; margin: ${HEADER_REPEAT_MARGIN_MM}mm 0 ${footerMargin}mm 0; }
      :root {
        --page-top-margin: ${HEADER_REPEAT_MARGIN_MM}mm;
        --page-header-height: ${HEADER_REPEAT_HEIGHT_MM}mm;
        --page-header-top: ${HEADER_TOP_OFFSET_MM}mm;
        --page-header-line-top: ${HEADER_LINE_TOP_OFFSET_MM}mm;
        --content-side: ${CONTENT_SIDE_MARGIN_MM}mm;
        --card-side: ${CARD_SIDE_MARGIN_MM}mm;
        --card-offset: calc(var(--card-side) - var(--content-side));
        --content-top-padding: ${CONTENT_TOP_PADDING_MM}mm;
        --header-gap: ${HEADER_GAP_MM}mm;
        --card-gap: ${CARD_GAP_MM}mm;
        --card-height: ${CARD_HEIGHT_MM}mm;
        --client-card-width: ${CLIENT_CARD_WIDTH_MM}mm;
        --devis-card-width: ${DEVIS_CARD_WIDTH_MM}mm;
        --emitter-card-width: ${EMITTER_CARD_WIDTH_MM}mm;
        --section-gap: ${SECTION_GAP_MM}mm;
        --totals-block-offset: ${TOTALS_BLOCK_TOP_MARGIN_MM}mm;
      }
      body {
        margin: 0;
        font-family: Arial, Helvetica, sans-serif;
        font-size: 12px;
        color: #0f172a;
      }
      .header-main {
        display: flex;
        align-items: flex-start;
        gap: var(--header-gap);
        padding: 0 var(--card-side);
        margin-top: calc(var(--page-header-top) - var(--page-top-margin) + 10mm);
        margin-bottom: calc(var(--section-gap) + var(--page-top-margin));
        position: relative;
        z-index: 3;
      }
      .header-logo {
        flex: 0 0 auto;
      }
      .logo {
        max-height: ${LOGO_MAX_HEIGHT_MM}mm;
        object-fit: contain;
      }
      .header-contact-line {
        margin-bottom: 2px;
      }
      .header-contact-line:last-child {
        margin-bottom: 0;
      }
      .header-emitter {
        width: var(--emitter-card-width);
        margin-left: 5mm;
      }
      .content {
        padding: var(--content-top-padding) var(--content-side) 0;
        margin-top: 0;
      }
      .doc-meta {
        display: grid;
        grid-template-columns: var(--client-card-width) var(--devis-card-width);
        column-gap: var(--card-gap);
        margin-bottom: var(--section-gap);
        margin-top: calc(-1 * (var(--page-top-margin) + var(--content-top-padding)));
        padding: 0 var(--card-offset);
        box-sizing: border-box;
      }
      .card {
        border: 1px solid #e2e8f0;
        border-radius: 6px;
        padding: 10px 12px;
        background: #f8fafc;
        min-height: var(--card-height);
        box-sizing: border-box;
      }
      .card h4 {
        margin: 0 0 6px;
        font-size: 12px;
      }
      .page-header-line {
        position: fixed;
        top: var(--page-header-line-top);
        left: 0;
        right: 0;
        height: var(--page-header-height);
        display: flex;
        align-items: flex-end;
        justify-content: center;
        padding: 0 var(--content-side) 1mm;
        font-size: 8px;
        color: #475569;
        border-bottom: 1px solid #cbd5f5;
        box-sizing: border-box;
        z-index: 1;
      }
      .page-header-mask {
        position: absolute;
        top: var(--page-header-line-top);
        left: 0;
        right: 0;
        height: var(--page-header-height);
        background: #ffffff;
        z-index: 2;
      }
      table {
        width: 100%;
        border-collapse: collapse;
        margin-top: 0;
      }
      th, td {
        border-bottom: 1px solid #e2e8f0;
        padding: 6px 0;
      }
      th {
        text-align: left;
        font-size: 11px;
        text-transform: uppercase;
        letter-spacing: 0.03em;
        color: #475569;
      }
      .line-label {
        font-weight: 600;
      }
      .line-description {
        margin-top: 2px;
        font-size: 10px;
        color: #64748b;
      }
      .cell-right {
        text-align: right;
        white-space: nowrap;
        padding-right: 5mm;
      }
      .totals {
        margin-top: 6mm;
        width: ${DEVIS_CARD_WIDTH_MM}mm;
        margin-left: auto;
      }
      .totals-divider {
        margin-top: 6mm;
        border-top: 2px solid #1e293b;
      }
      .totals-block {
        break-inside: avoid;
        page-break-inside: avoid;
        display: inline-block;
        width: 100%;
        margin-top: var(--totals-block-offset);
      }
      .totals td {
        border: none;
        padding: 4px 0;
      }
      .totals tr:last-child td {
        font-weight: 700;
        font-size: 13px;
      }
      .amount-words {
        margin-top: 4mm;
        font-size: 11px;
        color: #0f172a;
      }
      .amount-words-label {
        margin-bottom: 2px;
      }
      .amount-words-value {
        font-weight: 700;
      }
      .notes {
        margin-top: 6mm;
      }
      .notes-body {
        border: 1px dashed #cbd5f5;
        padding: 10px 12px;
        border-radius: 6px;
        background: #f8fafc;
        white-space: pre-wrap;
      }
      .acceptance {
        margin-top: 6mm;
        margin-left: var(--card-offset);
        margin-right: var(--card-offset);
        padding: 3mm 6mm;
        border-radius: 6px;
        background: #dbeafe;
        color: #0f172a;
        min-height: 19mm;
        box-sizing: border-box;
      }
      .acceptance-title {
        font-weight: 700;
        margin-bottom: 6px;
      }
      .acceptance-row {
        margin-top: 4px;
      }
      tr { page-break-inside: avoid; }
    </style>
  </head>
  <body>
    ${headerLineHtml}
    ${headerHtml}

    <div class="content">
      <section class="doc-meta">
        <div class="card">
          <h4>Client</h4>
          <strong>${escapeHtml(estimate.organization.name)}</strong><br />
          ${clientLines.join('<br />')}
        </div>
        <div class="card">
          <h4>Devis</h4>
          Reference: ${escapeHtml(estimate.reference)}<br />
          Date: ${formatDate(estimate.createdAt)}<br />
          Valide jusqu'au: ${formatDate(validUntil)}<br />
          Objet: ${escapeHtml(subject)}
        </div>
      </section>

      <table>
        <thead>
          <tr>
            <th>Article</th>
            <th class="cell-right">Total</th>
          </tr>
        </thead>
        <tbody>
          ${linesHtml}
        </tbody>
      </table>

      <section class="totals-block">
        <div class="totals-divider"></div>

        <table class="totals">
          <tbody>
            ${totalsRowsHtml}
          </tbody>
        </table>

        ${amountInWordsHtml}
        ${notesHtml}
        ${acceptanceHtml}
      </section>
    </div>
  </body>
</html>
    `;
  }
}

const CM_TO_PT = 72 / 2.54;

const cmToPt = (value: number): number => value * CM_TO_PT;

const ptToCm = (value: number): number => value / CM_TO_PT;

const lineHeightCm = (fontSize: number, multiplier = LINE_HEIGHT_MULTIPLIER): number =>
  ptToCm(fontSize * multiplier);

const normalizeLineColor = (value?: string | null): string | undefined => {
  if (!value) {
    return undefined;
  }
  const normalized = value.trim().toLowerCase();
  return FREE_LINE_COLORS.has(normalized) ? normalized : undefined;
};

const parseHexColor = (value?: string): ReturnType<typeof rgb> | null => {
  if (!value) {
    return null;
  }
  const match = value.match(/^#([0-9a-f]{6})$/i);
  if (!match) {
    return null;
  }
  const hex = match[1];
  const r = Number.parseInt(hex.slice(0, 2), 16) / 255;
  const g = Number.parseInt(hex.slice(2, 4), 16) / 255;
  const b = Number.parseInt(hex.slice(4, 6), 16) / 255;
  return rgb(r, g, b);
};

const sumBillableTotals = (lines: { total: Prisma.Decimal; hidePrice?: boolean | null }[]): number =>
  lines.reduce((acc, line) => acc + (line.hidePrice ? 0 : line.total.toNumber()), 0);

const wrapText = (
  text: string,
  font: PDFFont,
  fontSize: number,
  maxWidthPt: number,
): string[] => {
  const trimmed = text.trim();
  if (!trimmed) {
    return [];
  }
  const words = trimmed.split(/\s+/);
  const lines: string[] = [];
  let current = '';

  const pushCurrent = () => {
    if (current) {
      lines.push(current);
      current = '';
    }
  };

  const splitLongWord = (word: string): string[] => {
    const letters = word.split('');
    const parts: string[] = [];
    let buffer = '';
    for (const letter of letters) {
      const next = buffer + letter;
      if (font.widthOfTextAtSize(next, fontSize) <= maxWidthPt || !buffer) {
        buffer = next;
      } else {
        parts.push(buffer);
        buffer = letter;
      }
    }
    if (buffer) {
      parts.push(buffer);
    }
    return parts;
  };

  for (const word of words) {
    const candidate = current ? `${current} ${word}` : word;
    if (font.widthOfTextAtSize(candidate, fontSize) <= maxWidthPt) {
      current = candidate;
      continue;
    }
    if (!current) {
      const segments = splitLongWord(word);
      lines.push(...segments);
      current = '';
      continue;
    }
    pushCurrent();
    if (font.widthOfTextAtSize(word, fontSize) <= maxWidthPt) {
      current = word;
    } else {
      const segments = splitLongWord(word);
      lines.push(...segments);
      current = '';
    }
  }

  pushCurrent();
  return lines;
};

const wrapMultilineText = (
  text: string,
  font: PDFFont,
  fontSize: number,
  maxWidthPt: number,
): string[] => {
  const lines: string[] = [];
  const rawLines = text.split(/\r?\n/);
  for (const raw of rawLines) {
    if (!raw.trim()) {
      lines.push('');
      continue;
    }
    lines.push(...wrapText(raw, font, fontSize, maxWidthPt));
  }
  return lines;
};

const drawTextTop = (
  page: PDFPage,
  text: string,
  xCm: number,
  yCm: number,
  font: PDFFont,
  fontSize: number,
  color: ReturnType<typeof rgb>,
): void => {
  const x = cmToPt(xCm);
  const y = page.getHeight() - cmToPt(yCm) - fontSize;
  page.drawText(text, { x, y, size: fontSize, font, color });
};

const drawTextTopRight = (
  page: PDFPage,
  text: string,
  rightXcm: number,
  yCm: number,
  font: PDFFont,
  fontSize: number,
  color: ReturnType<typeof rgb>,
): void => {
  const textWidth = font.widthOfTextAtSize(text, fontSize);
  const x = cmToPt(rightXcm) - textWidth;
  const y = page.getHeight() - cmToPt(yCm) - fontSize;
  page.drawText(text, { x, y, size: fontSize, font, color });
};

const drawLineCm = (
  page: PDFPage,
  x1Cm: number,
  yCm: number,
  x2Cm: number,
  y2Cm: number,
  color: ReturnType<typeof rgb>,
  thicknessPt: number,
): void => {
  page.drawLine({
    start: { x: cmToPt(x1Cm), y: page.getHeight() - cmToPt(yCm) },
    end: { x: cmToPt(x2Cm), y: page.getHeight() - cmToPt(y2Cm) },
    color,
    thickness: thicknessPt,
  });
};

const drawRectCm = (
  page: PDFPage,
  xCm: number,
  yCm: number,
  widthCm: number,
  heightCm: number,
  color: ReturnType<typeof rgb>,
): void => {
  page.drawRectangle({
    x: cmToPt(xCm),
    y: page.getHeight() - cmToPt(yCm) - cmToPt(heightCm),
    width: cmToPt(widthCm),
    height: cmToPt(heightCm),
    color,
    borderColor: rgb(0.88, 0.9, 0.94),
    borderWidth: 0.5,
  });
};

const buildClientLinesPlain = (organization: Organization): string[] => {
  const cityLine = [organization.postalCode, organization.city].filter(Boolean).join(' ');
  const lines = [
    organization.addressLine1,
    organization.addressLine2,
    cityLine || undefined,
    organization.country,
    organization.siret ? `SIRET: ${organization.siret}` : undefined,
    organization.vatNumber ? `TVA: ${organization.vatNumber}` : undefined,
  ];
  return lines.filter(Boolean) as string[];
};

const formatMoneyFr = (value: number, currency: string): string => {
  if (!Number.isFinite(value)) {
    return `0,00 ${currency}`;
  }
  return `${value.toFixed(2).replace('.', ',')} ${currency}`;
};

const formatPercent = (value: number): string => {
  const formatted = value.toFixed(2).replace('.', ',').replace(/,00$/, '');
  return `${formatted}%`;
};

const escapeHtml = (value: string | null | undefined): string => {
  if (!value) {
    return '';
  }
  return value
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
};

const formatDate = (value?: Date | string | null): string => {
  if (!value) {
    return '';
  }
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) {
    return '';
  }
  return date.toLocaleDateString('fr-FR');
};

const formatNumber = (value: number): string => {
  if (!Number.isFinite(value)) {
    return '0';
  }
  return value.toFixed(2);
};

const formatMoney = (value: number, currency: string): string => `${formatNumber(value)} ${currency}`;

const formatMultiline = (value: string): string => escapeHtml(value).replace(/\r?\n/g, '<br />');

const capitalizeFirst = (value: string): string => {
  if (!value) {
    return '';
  }
  return value.charAt(0).toUpperCase() + value.slice(1);
};

const numberToWords = (value: number): string => {
  const units = ['zero', 'un', 'deux', 'trois', 'quatre', 'cinq', 'six', 'sept', 'huit', 'neuf'];
  const teens = [
    'dix',
    'onze',
    'douze',
    'treize',
    'quatorze',
    'quinze',
    'seize',
    'dix-sept',
    'dix-huit',
    'dix-neuf',
  ];
  const tens = ['', '', 'vingt', 'trente', 'quarante', 'cinquante', 'soixante', 'soixante', 'quatre-vingt'];

  const twoDigits = (n: number): string => {
    if (n < 10) {
      return units[n];
    }
    if (n < 20) {
      return teens[n - 10];
    }
    const ten = Math.floor(n / 10);
    const unit = n % 10;
    if (ten === 7) {
      if (unit === 1) {
        return 'soixante et onze';
      }
      return `soixante-${twoDigits(10 + unit)}`;
    }
    if (ten === 9) {
      return `quatre-vingt-${twoDigits(10 + unit)}`;
    }
    if (ten === 8) {
      if (unit === 0) {
        return 'quatre-vingts';
      }
      return `quatre-vingt-${units[unit]}`;
    }
    const tenWord = tens[ten];
    if (unit === 0) {
      return tenWord;
    }
    if (unit === 1) {
      return `${tenWord} et un`;
    }
    return `${tenWord}-${units[unit]}`;
  };

  const threeDigits = (n: number): string => {
    if (n < 100) {
      return twoDigits(n);
    }
    const hundred = Math.floor(n / 100);
    const remainder = n % 100;
    let hundredWord = hundred === 1 ? 'cent' : `${units[hundred]} cent`;
    if (remainder === 0 && hundred > 1) {
      hundredWord += 's';
    }
    return remainder ? `${hundredWord} ${twoDigits(remainder)}` : hundredWord;
  };

  const toWords = (n: number): string => {
    if (n < 1000) {
      return threeDigits(n);
    }
    if (n < 1_000_000) {
      const thousands = Math.floor(n / 1000);
      const remainder = n % 1000;
      const thousandWord = thousands === 1 ? 'mille' : `${threeDigits(thousands)} mille`;
      return remainder ? `${thousandWord} ${threeDigits(remainder)}` : thousandWord;
    }
    if (n < 1_000_000_000) {
      const millions = Math.floor(n / 1_000_000);
      const remainder = n % 1_000_000;
      const millionWord = millions === 1 ? 'un million' : `${toWords(millions)} millions`;
      return remainder ? `${millionWord} ${toWords(remainder)}` : millionWord;
    }
    const milliards = Math.floor(n / 1_000_000_000);
    const remainder = n % 1_000_000_000;
    const milliardWord = milliards === 1 ? 'un milliard' : `${toWords(milliards)} milliards`;
    return remainder ? `${milliardWord} ${toWords(remainder)}` : milliardWord;
  };

  return toWords(value);
};

const formatAmountInWords = (value: number): string => {
  if (!Number.isFinite(value)) {
    return '';
  }
  const centsTotal = Math.round(value * 100);
  const euros = Math.floor(centsTotal / 100);
  const cents = centsTotal % 100;
  const euroWords = numberToWords(euros);
  const euroLabel = euros > 1 ? 'euros' : 'euro';
  if (cents === 0) {
    return `${capitalizeFirst(euroWords)} ${euroLabel}`;
  }
  const centWords = numberToWords(cents);
  const centLabel = cents > 1 ? 'centimes' : 'centime';
  return `${capitalizeFirst(euroWords)} ${euroLabel} et ${centWords} ${centLabel}`;
};

const addDays = (date: Date, days: number): Date => {
  const next = new Date(date);
  next.setDate(next.getDate() + days);
  return next;
};

const buildCompanyFooterLine = (settings: CompanySettings | null): string => {
  if (!settings) {
    return '';
  }
  const parts = [
    settings.legalName,
    settings.legalNotice,
    settings.siret ? `SIRET: ${settings.siret}` : undefined,
    settings.vatNumber ? `TVA: ${settings.vatNumber}` : undefined,
  ];
  return parts.filter(Boolean).map((line) => escapeHtml(line as string)).join(' - ');
};

const buildCompanyEmitterLines = (settings: CompanySettings | null): string[] => {
  if (!settings) {
    return [];
  }
  const name = settings.legalName || 'ACBIM';
  const lines: string[] = [name];
  if (settings.addressLine1) {
    lines.push(settings.addressLine1);
  }
  if (settings.addressLine2) {
    lines.push(settings.addressLine2);
  }
  const cityLine = [settings.postalCode, settings.city].filter(Boolean).join(' ');
  if (cityLine) {
    lines.push(cityLine);
  }
  if (settings.email) {
    lines.push(`email : ${settings.email}`);
  }
  if (settings.phone) {
    lines.push(`Tel : ${settings.phone}`);
  }
  return lines.map((line) => escapeHtml(line));
};

const buildCompanyContactLine = (settings: CompanySettings | null): string => {
  if (!settings) {
    return '';
  }
  const name = settings.legalName || 'ACBIM';
  const addressParts = [settings.addressLine1, settings.addressLine2].filter(Boolean);
  const cityLine = [settings.postalCode, settings.city].filter(Boolean).join(' ');
  if (cityLine) {
    addressParts.push(cityLine);
  }
  const address = addressParts.filter(Boolean).join(', ');
  const parts = [name, settings.email, settings.phone, address].filter(Boolean);
  return parts.map((line) => escapeHtml(line as string)).join(' - ');
};

const buildHeaderLine = (settings: CompanySettings | null, reference: string): string => {
  const parts: string[] = [];
  const contactLine = buildCompanyContactLine(settings);
  if (contactLine) {
    parts.push(contactLine);
  }
  if (reference) {
    parts.push(`Devis: ${escapeHtml(reference)}`);
  }
  return parts.join(' - ');
};

const buildClientLines = (organization: Organization): string[] => {
  const cityLine = [organization.postalCode, organization.city].filter(Boolean).join(' ');
  const lines = [
    organization.addressLine1,
    organization.addressLine2,
    cityLine || undefined,
    organization.country,
    organization.siret ? `SIRET: ${organization.siret}` : undefined,
    organization.vatNumber ? `TVA: ${organization.vatNumber}` : undefined,
  ];
  return lines.filter(Boolean).map((line) => escapeHtml(line as string));
};
