import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { promises as fs } from 'fs';
import * as path from 'path';
import { PDFDocument, PDFFont, PDFPage, rgb, StandardFonts } from 'pdf-lib';
import {
  BillingMode as PrismaBillingMode,
  Invoice,
  Organization,
  InvoiceKind as PrismaInvoiceKind,
  InvoiceStatus as PrismaInvoiceStatus,
  Prisma,
} from '@prisma/client';

import { PrismaService } from '../../common/prisma/prisma.service';
import { CreateInvoiceDto } from './dto/create-invoice.dto';
import { UpdateInvoiceDto } from './dto/update-invoice.dto';
import { InvoiceStatus } from './invoices.types';

type SituationMode = 'LINES' | 'GLOBAL';
const DEFAULT_REMIND_DAYS = 30;
const DEFAULT_INVOICE_DUE_DAYS = 30;
const TEMPLATE_DIR = path.join(process.cwd(), 'assets', 'MEP_DEVIS');
const TEMPLATE_PAGE1_FILE = 'ACBIM_Devis_Page1.pdf';
const TEMPLATE_PAGE2_FILE = 'ACBIM_Devis_Page2.pdf';
const TEMPLATE_BANK_FILE = 'ACBIM_Fact_Page2.pdf';
const PAGE1_CONTENT = { x: 1, y: 9.5, width: 19, height: 16.95 };
const PAGE2_CONTENT = { x: 1, y: 1, width: 19, height: 25.4 };
const CLIENT_BOX = { x: 1.6, y: 5.8, width: 9.1, height: 3.3 };
const INVOICE_BOX = { x: 11.9, y: 5.8, width: 7.5, height: 3.3 };
const FOOTER_TEXT_POSITION = { x: 16, y: 27.5 };
const TOTALS_COLUMN_WIDTH_CM = 4;
const CARD_PADDING_CM = 0.35;
const LINE_HEIGHT_MULTIPLIER = 1.2;
const TABLE_HEADER_PADDING_BOTTOM_CM = 0.15;
const ROW_BOTTOM_GAP_CM = 0.15;
const ROW_SEPARATOR_GAP_CM = 0.1;
const TOTALS_TOP_MARGIN_CM = 0.6;
const TOTALS_DIVIDER_GAP_CM = 0.11;
const TOTALS_ROW_GAP_CM = 0.1;
const AMOUNT_WORDS_GAP_CM = 0.3;
const RECAP_BLOCK_GAP_CM = 0.3;
const RECAP_ROW_GAP_CM = 0.12;
const FONT_SIZE_CARD_TITLE = 10.5;
const FONT_SIZE_CARD_BODY = 9.5;
const FONT_SIZE_TABLE_HEADER = 9;
const FONT_SIZE_ARTICLE_LABEL = 10;
const FONT_SIZE_TOTAL_LABEL = 10;
const FONT_SIZE_TOTAL_GRAND = 11;
const FONT_SIZE_AMOUNT_LABEL = 9.5;
const FONT_SIZE_AMOUNT_VALUE = 9.5;
const FONT_SIZE_RECAP_TITLE = 9.5;
const FONT_SIZE_FOOTER = 8;

export interface InvoiceSituationLineEntity {
  lineId: string;
  label: string;
  totalHT: number;
  targetPercent: number;
  deltaPercent: number;
  deltaAmount: number;
}

export interface InvoiceSituationPayloadEntity {
  mode: SituationMode;
  percent?: number;
  lines: InvoiceSituationLineEntity[];
}

export interface InvoiceEntity {
  id: string;
  orderId: string;
  reference: string;
  kind: PrismaInvoiceKind;
  situationIndex?: number;
  situationPayload?: InvoiceSituationPayloadEntity | null;
  status: InvoiceStatus;
  statusLocked: boolean;
  statusLockedAt?: string;
  statusLockedById?: string;
  amountHT: number;
  amountTTC: number;
  issueDate?: string;
  dueDate?: string;
  comment?: string;
  archivedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface InvoiceLineTaskEntity {
  id: string;
  assigneeName: string;
  assigneeRole?: string | null;
  assigneeEmail?: string | null;
  status: string;
  timeSpentMinutes?: number | null;
  comment?: string | null;
}

export interface InvoiceLineEntity {
  id: string;
  label: string;
  description?: string | null;
  quantity: number;
  unit: string;
  unitPrice: number;
  total: number;
  hidePrice?: boolean;
  billedAmount?: number;
  billedPercent?: number;
  task?: InvoiceLineTaskEntity | null;
}

export interface InvoiceDetailEntity extends InvoiceEntity {
  order: {
    id: string;
    reference: string;
  };
  estimate: {
    id: string;
    reference: string;
    title: string;
    organizationId: string;
  };
  lines: InvoiceLineEntity[];
}

type InvoicePdfSource = Prisma.InvoiceGetPayload<{
  include: {
    order: {
      include: {
        estimate: {
          include: {
            organization: true;
            lines: { include: { catalogItem: true } };
          };
        };
        invoices: true;
      };
    };
  };
}>;

interface InvoicePdfLine {
  id: string;
  label: string;
  hidePrice: boolean;
  total: number;
}

interface PdfArticleBlock {
  line: InvoicePdfLine;
  labelLines: string[];
  heightCm: number;
  totalText: string;
}

interface PdfPageLayout {
  lines: PdfArticleBlock[];
  heightUsedCm: number;
}

interface PdfRecapRow {
  label: string;
  value: string;
}

interface PdfTotalsLayout {
  recapTitleLines: string[];
  recapRows: PdfRecapRow[];
  amountLabelLines: string[];
  amountValueLines: string[];
  heightCm: number;
}

interface PdfInvoiceLayout {
  pages: PdfPageLayout[];
  totalsLayout: PdfTotalsLayout;
  totalsPageIndex: number;
  totalsStartYcm: number;
}

@Injectable()
export class InvoicesService {
  constructor(
    private readonly prisma: PrismaService,
  ) {}

  async list(includeArchived = false): Promise<InvoiceEntity[]> {
    await this.updateRemindStatuses();
    const invoices = await this.prisma.invoice.findMany({
      where: includeArchived ? undefined : { archivedAt: null },
      orderBy: { createdAt: 'desc' },
    });
    return invoices.map((invoice) => this.toEntity(invoice));
  }

  async get(id: string): Promise<InvoiceEntity> {
    const invoice = await this.prisma.invoice.findUnique({ where: { id } });
    if (!invoice) {
      throw new NotFoundException('Facture introuvable');
    }
    return this.toEntity(invoice);
  }

  async getDetails(id: string): Promise<InvoiceDetailEntity> {
    const invoice = await this.prisma.invoice.findUnique({
      where: { id },
      include: {
        order: {
          include: {
            estimate: {
              include: {
                lines: { include: { catalogItem: true } },
              },
            },
          },
        },
        invoiceTasks: true,
      },
    });
    if (!invoice) {
      throw new NotFoundException('Facture introuvable');
    }

    const invoiceKind = invoice.kind ?? PrismaInvoiceKind.STANDARD;

    const tasksByLineId = new Map(
      invoice.invoiceTasks
        .filter((task) => task.sourceLineId)
        .map((task) => [task.sourceLineId as string, task]),
    );

    const situationPayload = normalizeSituationPayload(invoice.situationPayload);
    const situationLineMap = new Map<string, { deltaAmount: number; deltaPercent: number }>();
    if (invoiceKind !== PrismaInvoiceKind.STANDARD && situationPayload?.lines?.length) {
      situationPayload.lines.forEach((line) => {
        if (typeof line.deltaAmount === 'number' && typeof line.deltaPercent === 'number') {
          situationLineMap.set(line.lineId, {
            deltaAmount: line.deltaAmount,
            deltaPercent: line.deltaPercent,
          });
        }
      });
    }

    const orderedLines = this.orderLines(invoice.order.estimate.lines);
    const filteredLines =
      invoiceKind !== PrismaInvoiceKind.STANDARD && situationLineMap.size > 0
        ? orderedLines.filter((line) => situationLineMap.has(line.id))
        : orderedLines;
    const lines = filteredLines.map((line) => {
      const task = tasksByLineId.get(line.id);
      const situationLine = situationLineMap.get(line.id);
      return {
        id: line.id,
        label: line.label,
        description: line.description ?? line.catalogItem?.description ?? null,
        quantity: line.quantity.toNumber(),
        unit: line.unit,
        unitPrice: line.unitPrice.toNumber(),
        total: line.hidePrice ? 0 : line.total.toNumber(),
        hidePrice: line.hidePrice ?? false,
        billedAmount: situationLine?.deltaAmount,
        billedPercent: situationLine?.deltaPercent,
        task: task
          ? {
              id: task.id,
              assigneeName: task.assigneeName,
              assigneeRole: task.assigneeRole ?? null,
              assigneeEmail: task.assigneeEmail ?? null,
              status: task.status,
              timeSpentMinutes: task.timeSpentMinutes ?? null,
              comment: task.comment ?? null,
            }
          : null,
      };
    });

    return {
      ...this.toEntity(invoice),
      order: {
        id: invoice.order.id,
        reference: invoice.order.reference,
      },
      estimate: {
        id: invoice.order.estimate.id,
        reference: invoice.order.estimate.reference,
        title: invoice.order.estimate.title,
        organizationId: invoice.order.estimate.organizationId,
      },
      lines,
    };
  }

  async getPdf(id: string): Promise<{ filename: string; buffer: Buffer }> {
    const invoice = await this.prisma.invoice.findUnique({
      where: { id },
      include: {
        order: {
          include: {
            estimate: {
              include: {
                organization: true,
                lines: { include: { catalogItem: true } },
              },
            },
            invoices: true,
          },
        },
      },
    });
    if (!invoice) {
      throw new NotFoundException('Facture introuvable');
    }

    const buffer = await this.buildInvoicePdf(invoice);
    const safeReference = invoice.reference.replace(/[^a-zA-Z0-9-_]+/g, '-');
    return {
      filename: `facture-${safeReference}.pdf`,
      buffer,
    };
  }

  async create(payload: CreateInvoiceDto): Promise<InvoiceEntity> {
    const order = await this.prisma.order.findUnique({
      where: { id: payload.orderId },
      include: {
        estimate: { include: { lines: true } },
        tasks: { include: { assignee: true } },
        invoices: { select: { id: true, kind: true, situationPayload: true, situationIndex: true } },
      },
    });
    if (!order) {
      throw new NotFoundException('Commande introuvable');
    }

    const invoiceKinds = order.invoices.map(
      (invoice) => invoice.kind ?? PrismaInvoiceKind.STANDARD,
    );
    const hasStandardInvoice = invoiceKinds.includes(PrismaInvoiceKind.STANDARD);
    const hasSituationInvoice = invoiceKinds.some(
      (kind) => kind === PrismaInvoiceKind.SITUATION || kind === PrismaInvoiceKind.SOLDE,
    );
    const hasSoldeInvoice = invoiceKinds.includes(PrismaInvoiceKind.SOLDE);
    const billingMode = order.billingMode ?? PrismaBillingMode.STANDARD;

    const isSituationRequest =
      Boolean(payload.situationMode) ||
      Boolean(payload.situationLineIds?.length) ||
      payload.situationPercent !== undefined ||
      Boolean(payload.situationLinePercents && Object.keys(payload.situationLinePercents).length);

    if (!isSituationRequest) {
      if (billingMode === PrismaBillingMode.SITUATION || hasSituationInvoice) {
        throw new BadRequestException('Commande en facturation de situation.');
      }
      if (hasStandardInvoice) {
        throw new BadRequestException('Facture deja creee pour cette commande');
      }

      const amountHT = payload.amountHT ?? order.totalHT.toNumber();
      const amountTTC =
        payload.amountHT !== undefined
          ? roundCurrency(amountHT * 1.2)
          : order.totalTTC.toNumber();
      const reference = buildInvoiceReference(order.reference, PrismaInvoiceKind.STANDARD);

      const invoice = await this.prisma.$transaction(async (tx) => {
        const created = await tx.invoice.create({
          data: {
            orderId: order.id,
            reference,
            kind: PrismaInvoiceKind.STANDARD,
            status: PrismaInvoiceStatus.DRAFT,
            amountHT,
            amountTTC,
            issueDate: payload.issueDate ? new Date(payload.issueDate) : undefined,
            dueDate: payload.dueDate ? new Date(payload.dueDate) : undefined,
          },
        });

        if (order.tasks.length) {
          await tx.invoiceTask.createMany({
            data: order.tasks.map((task) => ({
              invoiceId: created.id,
              sourceLineId: task.sourceLineId ?? null,
              title: task.title,
              assigneeName: `${task.assignee.firstName} ${task.assignee.lastName}`,
              assigneeEmail: task.assignee.email ?? null,
              assigneeRole: task.assignee.role ?? null,
              status: task.status,
              timeSpentMinutes: task.timeSpentMinutes ?? null,
              comment: task.comment ?? null,
            })),
          });
        }

        await tx.task.deleteMany({
          where: { orderId: order.id },
        });

        return created;
      });

      return this.toEntity(invoice);
    }

    if (!payload.situationMode) {
      throw new BadRequestException('Mode de situation requis.');
    }
    if (hasStandardInvoice) {
      throw new BadRequestException('Facture standard deja creee pour cette commande.');
    }
    if (hasSoldeInvoice) {
      throw new BadRequestException('Commande deja soldee.');
    }

    const orderedLines = this.orderLines(order.estimate.lines);
    const lineTotals = new Map<string, number>();
    orderedLines.forEach((line) => {
      lineTotals.set(line.id, line.total.toNumber());
    });

    const billedAmountByLine = getBilledAmountByLine(order.invoices, lineTotals);

    let selectedLineIds: string[] = [];
    if (payload.situationMode === 'LINES') {
      selectedLineIds = payload.situationLineIds ?? [];
      if (selectedLineIds.length === 0) {
        throw new BadRequestException('Selectionnez au moins une ligne.');
      }
      const missing = selectedLineIds.filter((id) => !lineTotals.has(id));
      if (missing.length) {
        throw new BadRequestException('Ligne de devis invalide.');
      }
    } else {
      selectedLineIds = [...lineTotals.keys()];
    }

    const useLinePercents =
      payload.situationMode === 'LINES' &&
      payload.situationLinePercents &&
      Object.keys(payload.situationLinePercents).length > 0;
    const linePercentMap = new Map<string, number>();
    if (useLinePercents) {
      Object.entries(payload.situationLinePercents ?? {}).forEach(([lineId, rawPercent]) => {
        const percentValue = typeof rawPercent === 'number' ? rawPercent : Number(rawPercent);
        if (!Number.isFinite(percentValue) || percentValue <= 0 || percentValue > 100) {
          throw new BadRequestException('Pourcentage invalide.');
        }
        linePercentMap.set(lineId, percentValue);
      });
      selectedLineIds.forEach((lineId) => {
        if (!linePercentMap.has(lineId)) {
          throw new BadRequestException('Pourcentage requis pour chaque ligne.');
        }
      });
    }

    const percent = useLinePercents
      ? undefined
      : payload.situationMode === 'GLOBAL'
        ? payload.situationPercent
        : payload.situationPercent ?? 100;
    if (!useLinePercents && (percent === undefined || percent <= 0 || percent > 100)) {
      throw new BadRequestException('Pourcentage invalide.');
    }

    const selectedLineSet = new Set(selectedLineIds);
    const payloadLines: InvoiceSituationLineEntity[] = [];
    let amountHT = 0;

    for (const line of orderedLines) {
      if (!selectedLineSet.has(line.id)) {
        continue;
      }
      const lineTotal = lineTotals.get(line.id) ?? 0;
      const existingAmount = billedAmountByLine.get(line.id) ?? 0;
      const linePercent = useLinePercents ? linePercentMap.get(line.id) : percent;
      if (linePercent === undefined) {
        throw new BadRequestException('Pourcentage invalide.');
      }
      const targetAmount = roundCurrency((lineTotal * linePercent) / 100);
      const deltaAmount = roundCurrency(targetAmount - existingAmount);
      if (deltaAmount < -0.01) {
        throw new BadRequestException('Pourcentage cumulatif inferieur au deja facture.');
      }
      if (deltaAmount <= 0) {
        if (payload.situationMode === 'LINES') {
          throw new BadRequestException('Ligne deja facturee au niveau demande.');
        }
        continue;
      }
      const deltaPercent = lineTotal > 0 ? roundCurrency((deltaAmount / lineTotal) * 100) : 0;
      payloadLines.push({
        lineId: line.id,
        label: line.label,
        totalHT: lineTotal,
        targetPercent: linePercent,
        deltaPercent,
        deltaAmount,
      });
      amountHT = roundCurrency(amountHT + deltaAmount);
    }

    if (amountHT <= 0) {
      throw new BadRequestException('Aucun montant a facturer.');
    }

    const totalHT = roundCurrency(
      orderedLines.reduce((acc, line) => acc + (lineTotals.get(line.id) ?? 0), 0),
    );
    const billedAfter = new Map(billedAmountByLine);
    payloadLines.forEach((item) => {
      const current = billedAfter.get(item.lineId) ?? 0;
      billedAfter.set(item.lineId, roundCurrency(current + item.deltaAmount));
    });
    const totalBilledAfter = roundCurrency(
      orderedLines.reduce((acc, line) => acc + (billedAfter.get(line.id) ?? 0), 0),
    );
    const remaining = roundCurrency(totalHT - totalBilledAfter);
    const isFinal = remaining <= 0.01;
    const kind = isFinal ? PrismaInvoiceKind.SOLDE : PrismaInvoiceKind.SITUATION;
    const existingSituationIndexes = order.invoices
      .filter((invoice) => (invoice.kind ?? PrismaInvoiceKind.STANDARD) === PrismaInvoiceKind.SITUATION)
      .map((invoice) => (typeof invoice.situationIndex === 'number' ? invoice.situationIndex : 0))
      .filter((index) => index > 0);
    const nextSituationIndex = existingSituationIndexes.length
      ? Math.max(...existingSituationIndexes) + 1
      : 1;
    const situationIndex = kind === PrismaInvoiceKind.SITUATION ? nextSituationIndex : null;
    const reference = buildInvoiceReference(order.reference, kind, situationIndex ?? undefined);
    const payloadPercent =
      payload.situationMode === 'GLOBAL' || (!useLinePercents && payload.situationMode === 'LINES')
        ? percent
        : undefined;
    const situationPayload: InvoiceSituationPayloadEntity = {
      mode: payload.situationMode,
      percent: payloadPercent,
      lines: payloadLines,
    };

    const invoice = await this.prisma.$transaction(async (tx) => {
      if (billingMode !== PrismaBillingMode.SITUATION) {
        await tx.order.update({
          where: { id: order.id },
          data: { billingMode: PrismaBillingMode.SITUATION },
        });
      }

      const created = await tx.invoice.create({
        data: {
          orderId: order.id,
          reference,
          kind,
          situationIndex,
          situationPayload: situationPayload as unknown as Prisma.InputJsonValue,
          status: PrismaInvoiceStatus.DRAFT,
          amountHT,
          amountTTC: roundCurrency(amountHT * 1.2),
          issueDate: payload.issueDate ? new Date(payload.issueDate) : undefined,
          dueDate: payload.dueDate ? new Date(payload.dueDate) : undefined,
        },
      });

      const lineFilter = new Set(payloadLines.map((item) => item.lineId));
      const tasks =
        kind === PrismaInvoiceKind.SITUATION
          ? order.tasks.filter((task) =>
              task.sourceLineId ? lineFilter.has(task.sourceLineId) : false,
            )
          : order.tasks;

      if (tasks.length) {
        await tx.invoiceTask.createMany({
          data: tasks.map((task) => ({
            invoiceId: created.id,
            sourceLineId: task.sourceLineId ?? null,
            title: task.title,
            assigneeName: `${task.assignee.firstName} ${task.assignee.lastName}`,
            assigneeEmail: task.assignee.email ?? null,
            assigneeRole: task.assignee.role ?? null,
            status: task.status,
            timeSpentMinutes: task.timeSpentMinutes ?? null,
            comment: task.comment ?? null,
          })),
        });
      }

      if (kind !== PrismaInvoiceKind.SITUATION) {
        await tx.task.deleteMany({
          where: { orderId: order.id },
        });
      }

      return created;
    });

    return this.toEntity(invoice);
  }

  async update(id: string, payload: UpdateInvoiceDto): Promise<InvoiceEntity> {
    const existing = await this.prisma.invoice.findUnique({ where: { id } });
    if (!existing) {
      throw new NotFoundException('Facture introuvable');
    }
    if (payload.status && existing.statusLocked) {
      throw new BadRequestException('Statut verrouille');
    }
    if ((payload.issueDate || payload.dueDate) && existing.statusLocked) {
      throw new BadRequestException('Facture verrouillee');
    }

    const data: Prisma.InvoiceUpdateInput = {};
    if (payload.status) {
      data.status = payload.status as PrismaInvoiceStatus;
      if (
        payload.status === PrismaInvoiceStatus.SENT &&
        existing.status !== PrismaInvoiceStatus.SENT
      ) {
        data.sentAt = new Date();
      }
    }
    if (payload.issueDate) {
      const issueDate = new Date(payload.issueDate);
      data.issueDate = issueDate;
      if (!payload.dueDate) {
        const offsetDays = getInvoiceDueOffsetDays(existing);
        data.dueDate = addDays(issueDate, offsetDays);
      }
    }
    if (payload.dueDate) {
      data.dueDate = new Date(payload.dueDate);
    }
    if (payload.amountHT !== undefined) {
      data.amountHT = payload.amountHT;
      data.amountTTC = Math.round(payload.amountHT * 1.2 * 100) / 100;
    }
    if (payload.comment !== undefined) {
      const trimmed = payload.comment.trim();
      data.comment = trimmed ? trimmed : null;
    }

    const invoice = await this.prisma.invoice.update({
      where: { id },
      data,
    });
    return this.toEntity(invoice);
  }

  async remove(id: string): Promise<InvoiceEntity> {
    const invoice = await this.prisma.invoice.findUnique({ where: { id } });
    if (!invoice) {
      throw new NotFoundException('Facture introuvable');
    }

    await this.prisma.$transaction([
      this.prisma.invoiceTask.deleteMany({ where: { invoiceId: id } }),
      this.prisma.invoice.delete({ where: { id } }),
    ]);

    return this.toEntity(invoice);
  }

  async lockStatus(id: string, status: InvoiceStatus, actorId: string): Promise<InvoiceEntity> {
    const existing = await this.prisma.invoice.findUnique({ where: { id } });
    if (!existing) {
      throw new NotFoundException('Facture introuvable');
    }
    if (existing.statusLocked) {
      throw new BadRequestException('Statut deja valide');
    }

    const invoice = await this.prisma.invoice.update({
      where: { id },
      data: {
        status: status as PrismaInvoiceStatus,
        sentAt:
          status === PrismaInvoiceStatus.SENT && existing.status !== PrismaInvoiceStatus.SENT
            ? new Date()
            : existing.sentAt,
        statusLocked: true,
        statusLockedAt: new Date(),
        statusLockedById: actorId,
      },
    });
    return this.toEntity(invoice);
  }

  async unlockStatus(id: string): Promise<InvoiceEntity> {
    const existing = await this.prisma.invoice.findUnique({ where: { id } });
    if (!existing) {
      throw new NotFoundException('Facture introuvable');
    }
    if (!existing.statusLocked) {
      return this.toEntity(existing);
    }

    const invoice = await this.prisma.invoice.update({
      where: { id },
      data: {
        statusLocked: false,
        statusLockedAt: null,
        statusLockedById: null,
      },
    });
    return this.toEntity(invoice);
  }

  private async getRemindDelayDays(): Promise<number> {
    const settings = await this.prisma.companySettings.findFirst({
      select: { invoiceRemindDays: true },
    });
    const value = settings?.invoiceRemindDays;
    if (typeof value === 'number' && Number.isFinite(value) && value > 0) {
      return Math.floor(value);
    }
    return DEFAULT_REMIND_DAYS;
  }

  private async updateRemindStatuses(): Promise<void> {
    const remindDays = await this.getRemindDelayDays();
    const cutoff = new Date(Date.now() - remindDays * 24 * 60 * 60 * 1000);
    const candidates = await this.prisma.invoice.findMany({
      where: {
        status: PrismaInvoiceStatus.SENT,
        archivedAt: null,
        OR: [{ sentAt: { lte: cutoff } }, { sentAt: null, updatedAt: { lte: cutoff } }],
      },
      select: { id: true },
    });
    if (candidates.length === 0) {
      return;
    }
    await this.prisma.invoice.updateMany({
      where: { id: { in: candidates.map((invoice) => invoice.id) } },
      data: { status: PrismaInvoiceStatus.REMIND },
    });
  }

  private async buildInvoicePdf(invoice: InvoicePdfSource): Promise<Buffer> {
    const templates = await this.loadInvoiceTemplates();
    const pdfDoc = await PDFDocument.create();
    const fontRegular = await pdfDoc.embedFont(StandardFonts.Helvetica);
    const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
    const layout = this.buildInvoicePdfLayout(invoice, fontRegular, fontBold);
    const contentPages = layout.pages.length;
    const totalPages = contentPages + 1;

    for (let pageIndex = 0; pageIndex < contentPages; pageIndex += 1) {
      const baseDoc = pageIndex === 0 ? templates.page1 : templates.page2;
      const [templatePage] = await pdfDoc.copyPages(baseDoc, [0]);
      pdfDoc.addPage(templatePage);
      this.drawInvoicePage(
        templatePage,
        invoice,
        layout,
        pageIndex,
        totalPages,
        fontRegular,
        fontBold,
      );
    }

    const [bankPage] = await pdfDoc.copyPages(templates.bank, [0]);
    pdfDoc.addPage(bankPage);
    this.drawFooterText(bankPage, invoice.reference, totalPages - 1, totalPages, fontRegular);

    const pdfBytes = await pdfDoc.save();
    return Buffer.from(pdfBytes);
  }

  private async loadInvoiceTemplates(): Promise<{
    page1: PDFDocument;
    page2: PDFDocument;
    bank: PDFDocument;
  }> {
    const page1Path = path.join(TEMPLATE_DIR, TEMPLATE_PAGE1_FILE);
    const page2Path = path.join(TEMPLATE_DIR, TEMPLATE_PAGE2_FILE);
    const bankPath = path.join(TEMPLATE_DIR, TEMPLATE_BANK_FILE);
    const [page1Bytes, page2Bytes, bankBytes] = await Promise.all([
      fs.readFile(page1Path),
      fs.readFile(page2Path),
      fs.readFile(bankPath),
    ]);
    const [page1, page2, bank] = await Promise.all([
      PDFDocument.load(page1Bytes),
      PDFDocument.load(page2Bytes),
      PDFDocument.load(bankBytes),
    ]);
    return { page1, page2, bank };
  }

  private buildInvoicePdfLayout(
    invoice: InvoicePdfSource,
    fontRegular: PDFFont,
    fontBold: PDFFont,
  ): PdfInvoiceLayout {
    const articleWidthPt = cmToPt(PAGE1_CONTENT.width - TOTALS_COLUMN_WIDTH_CM);
    const tableHeaderHeightCm = lineHeightCm(FONT_SIZE_TABLE_HEADER) + TABLE_HEADER_PADDING_BOTTOM_CM;
    const currency = invoice.order.estimate.currency || 'EUR';
    const lines = this.resolveInvoiceLines(invoice);
    const blocks = lines.map((line) =>
      this.buildInvoiceArticleBlock(line, articleWidthPt, fontBold, currency),
    );
    const pages: PdfPageLayout[] = [];
    let pageIndex = 0;
    let currentPage: PdfPageLayout = { lines: [], heightUsedCm: tableHeaderHeightCm };
    pages.push(currentPage);

    for (const block of blocks) {
      const content = pageIndex === 0 ? PAGE1_CONTENT : PAGE2_CONTENT;
      if (currentPage.lines.length === 0) {
        currentPage.heightUsedCm = tableHeaderHeightCm;
      }
      const hasRoom = currentPage.heightUsedCm + block.heightCm <= content.height;
      if (!hasRoom && currentPage.lines.length > 0) {
        pageIndex += 1;
        currentPage = { lines: [], heightUsedCm: tableHeaderHeightCm };
        pages.push(currentPage);
      }
      currentPage.lines.push(block);
      currentPage.heightUsedCm += block.heightCm;
    }

    const totalsLayout = this.buildInvoiceTotalsLayout(invoice, fontRegular, fontBold, currency);
    let totalsPageIndex = pages.length - 1;
    let totalsStartYcm: number;
    if (pages[totalsPageIndex].lines.length === 0) {
      pages[totalsPageIndex].heightUsedCm = 0;
    }
    const totalsContent = totalsPageIndex === 0 ? PAGE1_CONTENT : PAGE2_CONTENT;
    const remainingHeightCm = totalsContent.height - pages[totalsPageIndex].heightUsedCm;
    if (totalsLayout.heightCm > remainingHeightCm) {
      pages.push({ lines: [], heightUsedCm: 0 });
      totalsPageIndex = pages.length - 1;
      const nextContent = totalsPageIndex === 0 ? PAGE1_CONTENT : PAGE2_CONTENT;
      totalsStartYcm = nextContent.y;
    } else {
      totalsStartYcm = totalsContent.y + pages[totalsPageIndex].heightUsedCm;
    }

    return { pages, totalsLayout, totalsPageIndex, totalsStartYcm };
  }

  private resolveInvoiceLines(invoice: InvoicePdfSource): InvoicePdfLine[] {
    const invoiceKind = invoice.kind ?? PrismaInvoiceKind.STANDARD;
    const orderedLines = this.orderLines(invoice.order.estimate.lines);
    const situationPayload = normalizeSituationPayload(invoice.situationPayload);
    const situationLineMap = new Map<string, number>();
    if (invoiceKind !== PrismaInvoiceKind.STANDARD && situationPayload?.lines?.length) {
      situationPayload.lines.forEach((line) => {
        if (typeof line.deltaAmount === 'number') {
          situationLineMap.set(line.lineId, line.deltaAmount);
        }
      });
    }
    const filteredLines =
      invoiceKind !== PrismaInvoiceKind.STANDARD && situationLineMap.size > 0
        ? orderedLines.filter((line) => situationLineMap.has(line.id))
        : orderedLines;

    return filteredLines.map((line) => {
      const hidePrice = line.hidePrice ?? false;
      const total =
        invoiceKind !== PrismaInvoiceKind.STANDARD && situationLineMap.has(line.id)
          ? situationLineMap.get(line.id) ?? 0
          : hidePrice
            ? 0
            : line.total.toNumber();
      return {
        id: line.id,
        label: line.label,
        hidePrice,
        total,
      };
    });
  }

  private buildInvoiceArticleBlock(
    line: InvoicePdfLine,
    articleWidthPt: number,
    fontBold: PDFFont,
    currency: string,
  ): PdfArticleBlock {
    const labelLines = wrapText(line.label, fontBold, FONT_SIZE_ARTICLE_LABEL, articleWidthPt);
    const labelHeightCm = labelLines.length * lineHeightCm(FONT_SIZE_ARTICLE_LABEL);
    const heightCm = labelHeightCm + ROW_BOTTOM_GAP_CM + ROW_SEPARATOR_GAP_CM;
    const totalText = line.hidePrice ? '' : formatMoneyFr(line.total, currency);
    return {
      line,
      labelLines,
      heightCm,
      totalText,
    };
  }

  private buildInvoiceTotalsLayout(
    invoice: InvoicePdfSource,
    fontRegular: PDFFont,
    fontBold: PDFFont,
    currency: string,
  ): PdfTotalsLayout {
    const contentWidthPt = cmToPt(PAGE1_CONTENT.width);
    const totalHT = invoice.amountHT.toNumber();
    const totalTTC = invoice.amountTTC.toNumber();
    const amountInWordsBase = formatAmountInWords(totalTTC);
    const amountInWords = amountInWordsBase
      ? `${amountInWordsBase} toutes taxes comprises`
      : '';
    const amountLabelLines = wrapText(
      "La presente facture s'eleve a la somme de :",
      fontRegular,
      FONT_SIZE_AMOUNT_LABEL,
      contentWidthPt,
    );
    const amountValueLines = amountInWords
      ? wrapText(amountInWords, fontBold, FONT_SIZE_AMOUNT_VALUE, contentWidthPt)
      : [];
    const recapRows = this.buildSituationRecapRows(invoice, currency);
    const recapTitleLines = recapRows.length
      ? wrapText('Decompte des situations (HT)', fontBold, FONT_SIZE_RECAP_TITLE, contentWidthPt)
      : [];

    let heightCm = TOTALS_TOP_MARGIN_CM;
    heightCm += TOTALS_DIVIDER_GAP_CM;
    if (recapRows.length) {
      heightCm += recapTitleLines.length * lineHeightCm(FONT_SIZE_RECAP_TITLE);
      heightCm += RECAP_BLOCK_GAP_CM;
      heightCm += recapRows.length * lineHeightCm(FONT_SIZE_TOTAL_LABEL);
      heightCm += RECAP_ROW_GAP_CM * Math.max(0, recapRows.length - 1);
      heightCm += RECAP_BLOCK_GAP_CM;
    }
    const totalsRowSizes = [FONT_SIZE_TOTAL_LABEL, FONT_SIZE_TOTAL_LABEL, FONT_SIZE_TOTAL_GRAND];
    heightCm += totalsRowSizes.reduce((acc, size) => acc + lineHeightCm(size), 0);
    heightCm += TOTALS_ROW_GAP_CM * Math.max(0, totalsRowSizes.length - 1);
    if (amountLabelLines.length || amountValueLines.length) {
      heightCm += AMOUNT_WORDS_GAP_CM;
      heightCm += amountLabelLines.length * lineHeightCm(FONT_SIZE_AMOUNT_LABEL);
      heightCm += amountValueLines.length * lineHeightCm(FONT_SIZE_AMOUNT_VALUE);
    }

    return { recapTitleLines, recapRows, amountLabelLines, amountValueLines, heightCm };
  }

  private buildSituationRecapRows(
    invoice: InvoicePdfSource,
    currency: string,
  ): PdfRecapRow[] {
    const kind = invoice.kind ?? PrismaInvoiceKind.STANDARD;
    if (kind === PrismaInvoiceKind.STANDARD) {
      return [];
    }

    const currentIndex = invoice.situationIndex ?? 0;
    const previousSituations = invoice.order.invoices
      .filter((item) => item.id !== invoice.id && (item.kind ?? PrismaInvoiceKind.STANDARD) === PrismaInvoiceKind.SITUATION)
      .filter((item) => {
        if (!currentIndex) {
          return true;
        }
        const index = item.situationIndex ?? 0;
        return kind === PrismaInvoiceKind.SOLDE || index < currentIndex;
      })
      .sort((a, b) => (a.situationIndex ?? 0) - (b.situationIndex ?? 0));

    const rows: PdfRecapRow[] = previousSituations.map((item) => ({
      label: item.situationIndex ? `Situation S${item.situationIndex}` : 'Situation',
      value: formatMoneyFr(item.amountHT.toNumber(), currency),
    }));

    const currentLabel =
      kind === PrismaInvoiceKind.SOLDE
        ? 'Solde'
        : invoice.situationIndex
          ? `Situation S${invoice.situationIndex}`
          : 'Situation';
    rows.push({
      label: currentLabel,
      value: formatMoneyFr(invoice.amountHT.toNumber(), currency),
    });

    return rows;
  }

  private drawInvoicePage(
    page: PDFPage,
    invoice: InvoicePdfSource,
    layout: PdfInvoiceLayout,
    pageIndex: number,
    totalPages: number,
    fontRegular: PDFFont,
    fontBold: PDFFont,
  ): void {
    const colors = {
      text: rgb(0.06, 0.09, 0.16),
      muted: rgb(0.39, 0.45, 0.55),
      line: rgb(0.89, 0.91, 0.94),
      divider: rgb(0.12, 0.16, 0.23),
    };

    if (pageIndex === 0) {
      this.drawHeaderCards(page, invoice, fontRegular, fontBold, colors);
    }

    const content = pageIndex === 0 ? PAGE1_CONTENT : PAGE2_CONTENT;
    const pageLayout = layout.pages[pageIndex];
    if (pageLayout.lines.length > 0) {
      this.drawArticleTable(page, content, pageLayout, fontBold, colors);
    }

    if (layout.totalsPageIndex === pageIndex) {
      this.drawTotalsBlock(
        page,
        invoice,
        layout.totalsLayout,
        layout.totalsStartYcm,
        content,
        fontRegular,
        fontBold,
        colors,
      );
    }

    this.drawFooterText(page, invoice.reference, pageIndex, totalPages, fontRegular);
  }

  private drawHeaderCards(
    page: PDFPage,
    invoice: InvoicePdfSource,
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
      invoice.order.estimate.organization.name,
      clientXcm,
      cursorYcm,
      fontBold,
      FONT_SIZE_CARD_BODY,
      colors.text,
    );
    cursorYcm += lineHeightCm(FONT_SIZE_CARD_BODY);
    const clientLines = buildClientLinesPlain(invoice.order.estimate.organization);
    for (const line of clientLines) {
      const wrapped = wrapText(line, fontRegular, FONT_SIZE_CARD_BODY, clientWidthPt);
      for (const segment of wrapped) {
        drawTextTop(page, segment, clientXcm, cursorYcm, fontRegular, FONT_SIZE_CARD_BODY, colors.text);
        cursorYcm += lineHeightCm(FONT_SIZE_CARD_BODY);
      }
    }

    const issueDate = invoice.issueDate ?? invoice.createdAt;
    const dueDate = invoice.dueDate ?? addDays(issueDate, DEFAULT_INVOICE_DUE_DAYS);
    const invoiceKind = invoice.kind ?? PrismaInvoiceKind.STANDARD;
    const title =
      invoiceKind === PrismaInvoiceKind.SOLDE
        ? 'Solde'
        : invoiceKind === PrismaInvoiceKind.SITUATION
          ? invoice.situationIndex
            ? `Situation S${invoice.situationIndex}`
            : 'Situation'
          : 'Facture';
    const infoLines = [
      `Reference: ${invoice.reference}`,
      `Date: ${formatDate(issueDate)}`,
      `Echeance: ${formatDate(dueDate)}`,
      `Devis: ${invoice.order.estimate.reference}`,
    ];
    const infoXcm = INVOICE_BOX.x + CARD_PADDING_CM;
    const infoYcm = INVOICE_BOX.y + CARD_PADDING_CM;
    const infoWidthPt = cmToPt(INVOICE_BOX.width - CARD_PADDING_CM * 2);
    cursorYcm = infoYcm;
    drawTextTop(page, title, infoXcm, cursorYcm, fontBold, FONT_SIZE_CARD_TITLE, colors.text);
    cursorYcm += lineHeightCm(FONT_SIZE_CARD_TITLE);
    for (const line of infoLines) {
      const wrapped = wrapText(line, fontRegular, FONT_SIZE_CARD_BODY, infoWidthPt);
      for (const segment of wrapped) {
        drawTextTop(page, segment, infoXcm, cursorYcm, fontRegular, FONT_SIZE_CARD_BODY, colors.text);
        cursorYcm += lineHeightCm(FONT_SIZE_CARD_BODY);
      }
    }
  }

  private drawArticleTable(
    page: PDFPage,
    content: { x: number; y: number; width: number; height: number },
    pageLayout: PdfPageLayout,
    fontBold: PDFFont,
    colors: Record<string, ReturnType<typeof rgb>>,
  ): void {
    let cursorYcm = content.y;
    drawTextTop(page, 'Article', content.x, cursorYcm, fontBold, FONT_SIZE_TABLE_HEADER, colors.muted);
    drawTextTopRight(
      page,
      'Total',
      content.x + content.width,
      cursorYcm,
      fontBold,
      FONT_SIZE_TABLE_HEADER,
      colors.muted,
    );
    cursorYcm += lineHeightCm(FONT_SIZE_TABLE_HEADER);
    cursorYcm += TABLE_HEADER_PADDING_BOTTOM_CM;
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

    const totalRightXcm = content.x + content.width;
    for (const block of pageLayout.lines) {
      const rowTopYcm = cursorYcm;
      for (const line of block.labelLines) {
        drawTextTop(page, line, content.x, cursorYcm, fontBold, FONT_SIZE_ARTICLE_LABEL, colors.text);
        cursorYcm += lineHeightCm(FONT_SIZE_ARTICLE_LABEL);
      }
      if (block.totalText) {
        drawTextTopRight(
          page,
          block.totalText,
          totalRightXcm,
          rowTopYcm,
          fontBold,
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
    invoice: InvoicePdfSource,
    totalsLayout: PdfTotalsLayout,
    totalsStartYcm: number,
    content: { x: number; y: number; width: number; height: number },
    fontRegular: PDFFont,
    fontBold: PDFFont,
    colors: Record<string, ReturnType<typeof rgb>>,
  ): void {
    const currency = invoice.order.estimate.currency || 'EUR';
    const totalHT = invoice.amountHT.toNumber();
    const totalTTC = invoice.amountTTC.toNumber();
    const tvaAmount = Math.max(0, Math.round((totalTTC - totalHT) * 100) / 100);
    const totalsLeftXcm = content.x + content.width - INVOICE_BOX.width;
    const totalsRightXcm = content.x + content.width;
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

    if (totalsLayout.recapRows.length) {
      for (const line of totalsLayout.recapTitleLines) {
        drawTextTop(page, line, content.x, cursorYcm, fontBold, FONT_SIZE_RECAP_TITLE, colors.text);
        cursorYcm += lineHeightCm(FONT_SIZE_RECAP_TITLE);
      }
      cursorYcm += RECAP_BLOCK_GAP_CM;
      for (const row of totalsLayout.recapRows) {
        drawTextTop(page, row.label, content.x, cursorYcm, fontRegular, FONT_SIZE_TOTAL_LABEL, colors.text);
        drawTextTopRight(page, row.value, totalsRightXcm, cursorYcm, fontRegular, FONT_SIZE_TOTAL_LABEL, colors.text);
        cursorYcm += lineHeightCm(FONT_SIZE_TOTAL_LABEL);
        cursorYcm += RECAP_ROW_GAP_CM;
      }
      cursorYcm += RECAP_BLOCK_GAP_CM;
    }

    const totalsRows = [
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
        drawTextTop(page, line, content.x, cursorYcm, fontRegular, FONT_SIZE_AMOUNT_LABEL, colors.text);
        cursorYcm += lineHeightCm(FONT_SIZE_AMOUNT_LABEL);
      }
      for (const line of totalsLayout.amountValueLines) {
        drawTextTop(page, line, content.x, cursorYcm, fontBold, FONT_SIZE_AMOUNT_VALUE, colors.text);
        cursorYcm += lineHeightCm(FONT_SIZE_AMOUNT_VALUE);
      }
    }
  }

  private drawFooterText(
    page: PDFPage,
    reference: string,
    pageIndex: number,
    totalPages: number,
    fontRegular: PDFFont,
  ): void {
    const footerLabel = `${pageIndex + 1}/${totalPages} - ${reference}`;
    drawTextTop(
      page,
      footerLabel,
      FOOTER_TEXT_POSITION.x,
      FOOTER_TEXT_POSITION.y,
      fontRegular,
      FONT_SIZE_FOOTER,
      rgb(0.06, 0.09, 0.16),
    );
  }

  private toEntity(invoice: Invoice): InvoiceEntity {
    const kind = invoice.kind ?? PrismaInvoiceKind.STANDARD;
    const situationPayload = normalizeSituationPayload(invoice.situationPayload);
    return {
      id: invoice.id,
      orderId: invoice.orderId,
      reference: invoice.reference,
      kind,
      situationIndex: invoice.situationIndex ?? undefined,
      situationPayload,
      status: invoice.status as InvoiceStatus,
      statusLocked: invoice.statusLocked,
      statusLockedAt: invoice.statusLockedAt?.toISOString(),
      statusLockedById: invoice.statusLockedById ?? undefined,
      amountHT: invoice.amountHT.toNumber(),
      amountTTC: invoice.amountTTC.toNumber(),
      issueDate: invoice.issueDate?.toISOString(),
      dueDate: invoice.dueDate?.toISOString(),
      comment: invoice.comment ?? undefined,
      archivedAt: invoice.archivedAt?.toISOString(),
      createdAt: invoice.createdAt.toISOString(),
      updatedAt: invoice.updatedAt.toISOString(),
    };
  }

  private orderLines<T extends { position?: number | null }>(lines: T[]): T[] {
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
}

const CM_TO_PT = 72 / 2.54;

const cmToPt = (value: number): number => value * CM_TO_PT;

const ptToCm = (value: number): number => value / CM_TO_PT;

const lineHeightCm = (fontSize: number, multiplier = LINE_HEIGHT_MULTIPLIER): number =>
  ptToCm(fontSize * multiplier);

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
    if (unit === 0) {
      return tens[ten];
    }
    if (unit === 1 && ten !== 8) {
      return `${tens[ten]} et un`;
    }
    return `${tens[ten]}-${units[unit]}`;
  };

  const threeDigits = (n: number): string => {
    if (n < 100) {
      return twoDigits(n);
    }
    const hundred = Math.floor(n / 100);
    const remainder = n % 100;
    if (hundred === 1) {
      if (remainder === 0) {
        return 'cent';
      }
      return `cent ${twoDigits(remainder)}`;
    }
    const hundredWord = remainder === 0 ? `${units[hundred]} cents` : `${units[hundred]} cent`;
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

const roundCurrency = (value: number): number => Math.round(value * 100) / 100;

const MS_PER_DAY = 24 * 60 * 60 * 1000;

const addDays = (date: Date, days: number): Date => {
  const next = new Date(date);
  next.setDate(next.getDate() + days);
  return next;
};

const getInvoiceDueOffsetDays = (invoice: Invoice): number => {
  if (invoice.issueDate && invoice.dueDate) {
    const diff = Math.round((invoice.dueDate.getTime() - invoice.issueDate.getTime()) / MS_PER_DAY);
    if (Number.isFinite(diff) && diff > 0) {
      return diff;
    }
  }
  return DEFAULT_INVOICE_DUE_DAYS;
};

const buildInvoiceReference = (
  orderReference: string,
  kind: PrismaInvoiceKind,
  index?: number,
): string => {
  const baseReference = orderReference.replace('CMD', 'FAC');
  if (kind === PrismaInvoiceKind.STANDARD) {
    return baseReference;
  }
  if (kind === PrismaInvoiceKind.SOLDE) {
    return `${baseReference}-SOLDE`;
  }
  const safeIndex = index ?? 1;
  return `${baseReference}-S${safeIndex}`;
};

const normalizeSituationPayload = (
  payload: Prisma.JsonValue | null | undefined,
): InvoiceSituationPayloadEntity | null => {
  if (!payload || typeof payload !== 'object') {
    return null;
  }
  const raw = payload as {
    mode?: unknown;
    percent?: unknown;
    lines?: unknown;
  };
  if (raw.mode !== 'LINES' && raw.mode !== 'GLOBAL') {
    return null;
  }
  const percent = typeof raw.percent === 'number' && Number.isFinite(raw.percent) ? raw.percent : undefined;
  const lines = Array.isArray(raw.lines) ? raw.lines : [];
  const parsedLines = lines
    .map((line) => {
      const item = line as {
        lineId?: unknown;
        label?: unknown;
        totalHT?: unknown;
        targetPercent?: unknown;
        deltaPercent?: unknown;
        deltaAmount?: unknown;
      };
      const lineId = typeof item.lineId === 'string' ? item.lineId : '';
      if (!lineId) {
        return null;
      }
      const label = typeof item.label === 'string' ? item.label : '';
      const totalHT = typeof item.totalHT === 'number' && Number.isFinite(item.totalHT) ? item.totalHT : 0;
      const targetPercent =
        typeof item.targetPercent === 'number' && Number.isFinite(item.targetPercent)
          ? item.targetPercent
          : 0;
      const deltaPercent =
        typeof item.deltaPercent === 'number' && Number.isFinite(item.deltaPercent)
          ? item.deltaPercent
          : 0;
      const deltaAmount =
        typeof item.deltaAmount === 'number' && Number.isFinite(item.deltaAmount)
          ? item.deltaAmount
          : 0;
      return {
        lineId,
        label,
        totalHT,
        targetPercent,
        deltaPercent,
        deltaAmount,
      };
    })
    .filter((line): line is InvoiceSituationLineEntity => Boolean(line));

  return {
    mode: raw.mode,
    percent,
    lines: parsedLines,
  };
};

const getBilledAmountByLine = (
  invoices: { kind: PrismaInvoiceKind | null; situationPayload: Prisma.JsonValue | null }[],
  lineTotals: Map<string, number>,
): Map<string, number> => {
  const billed = new Map<string, number>();
  invoices.forEach((invoice) => {
    const kind = invoice.kind ?? PrismaInvoiceKind.STANDARD;
    if (kind === PrismaInvoiceKind.STANDARD) {
      return;
    }
    const payload = normalizeSituationPayload(invoice.situationPayload);
    if (!payload) {
      return;
    }
    payload.lines.forEach((line) => {
      if (!lineTotals.has(line.lineId)) {
        return;
      }
      const current = billed.get(line.lineId) ?? 0;
      billed.set(line.lineId, roundCurrency(current + line.deltaAmount));
    });
  });
  return billed;
};
