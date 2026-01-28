import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { promises as fs } from 'fs';
import * as path from 'path';
import { PDFDocument, PDFFont, PDFPage, rgb, StandardFonts, degrees } from 'pdf-lib';
import {
  BillingMode as PrismaBillingMode,
  Invoice,
  Organization,
  InvoiceKind as PrismaInvoiceKind,
  InvoiceStatus as PrismaInvoiceStatus,
  DocumentSequenceType,
  Prisma,
} from '@prisma/client';

import { PrismaService } from '../../common/prisma/prisma.service';
import { CreateInvoiceDto } from './dto/create-invoice.dto';
import { UpdateInvoiceDto } from './dto/update-invoice.dto';
import { UpdateCreditNoteDto } from './dto/update-credit-note.dto';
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
const FONT_SIZE_SUBJECT = 11;
const FONT_SIZE_SUBJECT_COMMENT = 9.5;
const SUBJECT_BLOCK_GAP_CM = 0.25;
const SUBJECT_COMMENT_GAP_CM = 0.2;
const round2 = (value: number) => Math.round(value * 100) / 100;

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
  legalNumber?: string;
  legalYear?: number;
  legalIndex?: number;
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
  credit?: {
    sourceReference: string;
    sourceLegalNumber?: string | null;
    mode: SituationMode;
    percent?: number;
    lines: Array<{
      id: string;
      label: string;
      totalHT: number;
      alreadyCreditedPercent: number;
      currentPercent: number;
      remainingPercent: number;
    }>;
  };
}

type InvoicePdfSource = Prisma.InvoiceGetPayload<{
  include: {
    creditedInvoice: true;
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
  subjectLines: string[];
  commentLines: string[];
  subjectBlockHeightCm: number;
}

interface BaseInvoiceLine {
  id: string;
  label: string;
  totalHT: number;
  hidePrice: boolean;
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
        creditedInvoice: true,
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

    const creditInfo = await this.buildCreditNoteInfo(
      invoice,
      invoice.order.estimate.lines,
      situationPayload,
    );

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
      credit: creditInfo ?? undefined,
    };
  }

  async getPdf(id: string): Promise<{ filename: string; buffer: Buffer }> {
    const found = await this.prisma.invoice.findUnique({
      where: { id },
      include: {
        creditedInvoice: true,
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
    if (!found) {
      throw new NotFoundException('Facture introuvable');
    }

    const invoice =
      found.status === PrismaInvoiceStatus.SENT && !found.issueDate
        ? await this.prisma.invoice.update({
            where: { id },
            data: {
              issueDate: new Date(),
              dueDate: found.dueDate ?? addDays(new Date(), getInvoiceDueOffsetDays(found)),
            },
            include: {
              creditedInvoice: true,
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
          })
        : found;

    const buffer = await this.buildInvoicePdf(invoice);
    const displayReference = invoice.legalNumber ?? invoice.reference;
    const safeReference = displayReference.replace(/[^a-zA-Z0-9-_]+/g, '-');
    const prefix = (() => {
      switch (invoice.kind) {
        case PrismaInvoiceKind.CREDIT_NOTE:
          return 'ACBIM_Avoir';
        case PrismaInvoiceKind.SITUATION:
          return 'ACBIM_Situation';
        case PrismaInvoiceKind.SOLDE:
          return 'ACBIM_Solde';
        default:
          return 'ACBIM_Facture';
      }
    })();
    return {
      filename: `${prefix}-${safeReference}.pdf`,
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

      return created;
    });

    return this.toEntity(invoice);
  }

  async createCreditNote(sourceInvoiceId: string): Promise<InvoiceEntity> {
    const source = await this.prisma.invoice.findUnique({
      where: { id: sourceInvoiceId },
      include: {
        order: {
          include: {
            invoices: true,
            estimate: {
              include: {
                lines: { include: { catalogItem: true } },
              },
            },
          },
        },
      },
    });
    if (!source) {
      throw new NotFoundException('Facture introuvable');
    }
    if ((source.kind ?? PrismaInvoiceKind.STANDARD) === PrismaInvoiceKind.CREDIT_NOTE) {
      throw new BadRequestException('Impossible de creer un avoir sur un avoir.');
    }
    const order = source.order;
    const creditIndex =
      order.invoices.filter(
        (invoice) => (invoice.kind ?? PrismaInvoiceKind.STANDARD) === PrismaInvoiceKind.CREDIT_NOTE,
      ).length + 1;
    const reference = buildInvoiceReference(order.reference, PrismaInvoiceKind.CREDIT_NOTE, creditIndex);
    const baseLines = this.resolveBaseLineTotals(
      order.estimate.lines,
      source.kind ?? PrismaInvoiceKind.STANDARD,
      source.situationPayload,
    );
    const fullSelection = baseLines
      .filter((line) => !line.hidePrice)
      .map((line) => ({ lineId: line.id, percent: 100 }));
    const { payload: situationPayload, amountHT, amountTTC } = this.buildCreditNotePayload(
      baseLines,
      fullSelection,
      new Map(),
      'GLOBAL',
      100,
    );
    const invoice = await this.prisma.invoice.create({
      data: {
        orderId: order.id,
        reference,
        kind: PrismaInvoiceKind.CREDIT_NOTE,
        status: PrismaInvoiceStatus.DRAFT,
        creditedInvoiceId: source.id,
        amountHT,
        amountTTC,
          situationPayload: situationPayload as unknown as Prisma.InputJsonValue,
      },
    });
    return this.toEntity(invoice);
  }

  async updateCreditNote(id: string, payload: UpdateCreditNoteDto): Promise<InvoiceEntity> {
    const invoice = await this.prisma.invoice.findUnique({
      where: { id },
      include: {
        creditedInvoice: true,
        order: {
          include: {
            estimate: {
              include: {
                lines: { include: { catalogItem: true } },
              },
            },
          },
        },
      },
    });
    if (!invoice) {
      throw new NotFoundException('Facture introuvable');
    }
    if ((invoice.kind ?? PrismaInvoiceKind.STANDARD) !== PrismaInvoiceKind.CREDIT_NOTE) {
      throw new BadRequestException('Cette facture n est pas un avoir.');
    }
    if (!invoice.creditedInvoiceId || !invoice.creditedInvoice) {
      throw new BadRequestException('Aucune facture liee a cet avoir.');
    }
    const source = invoice.creditedInvoice;
    if ((source.kind ?? PrismaInvoiceKind.STANDARD) === PrismaInvoiceKind.CREDIT_NOTE) {
      throw new BadRequestException('Impossible de creditier un avoir.');
    }

    const baseLines = this.resolveBaseLineTotals(
      invoice.order.estimate.lines,
      source.kind ?? PrismaInvoiceKind.STANDARD,
      source.situationPayload,
    );

    const existingCredits = await this.prisma.invoice.findMany({
      where: {
        creditedInvoiceId: source.id,
        kind: PrismaInvoiceKind.CREDIT_NOTE,
        NOT: { id: invoice.id },
      },
    });
    const alreadyCreditedMap = this.aggregateCreditPercents(existingCredits);
    const mode: SituationMode = payload.mode ?? 'LINES';
    const globalPercent = payload.percent;

    if (mode === 'GLOBAL' && (globalPercent === undefined || globalPercent <= 0)) {
      throw new BadRequestException('Pourcentage global invalide.');
    }

    const selection = payload.lines ?? [];
    const { payload: situationPayload, amountHT, amountTTC } = this.buildCreditNotePayload(
      baseLines,
      selection,
      alreadyCreditedMap,
      mode,
      globalPercent,
    );

    const updated = await this.prisma.invoice.update({
      where: { id },
      data: {
        amountHT,
        amountTTC,
        situationPayload: situationPayload as unknown as Prisma.InputJsonValue,
      },
    });
    return this.toEntity(updated);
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

    const invoice = await this.prisma.$transaction(async (tx) => {
      const data: Prisma.InvoiceUpdateInput = {};
      const nextStatus = payload.status ? (payload.status as PrismaInvoiceStatus) : existing.status;
      const isSending =
        nextStatus === PrismaInvoiceStatus.SENT && existing.status !== PrismaInvoiceStatus.SENT;
      let issueDate = existing.issueDate;

      if (payload.issueDate) {
        issueDate = new Date(payload.issueDate);
        data.issueDate = issueDate;
      } else if (isSending && !issueDate) {
        issueDate = new Date();
        data.issueDate = issueDate;
      }

      if (payload.status) {
        data.status = nextStatus;
        if (isSending) {
          data.sentAt = new Date();
        }
      }

      if (payload.dueDate) {
        data.dueDate = new Date(payload.dueDate);
      } else if (issueDate && (payload.issueDate || isSending) && !payload.dueDate) {
        const offsetDays = getInvoiceDueOffsetDays(existing);
        data.dueDate = addDays(issueDate, offsetDays);
      }

      if (payload.amountHT !== undefined) {
        data.amountHT = payload.amountHT;
        data.amountTTC = Math.round(payload.amountHT * 1.2 * 100) / 100;
      }
      if (payload.comment !== undefined) {
        const trimmed = payload.comment.trim();
        data.comment = trimmed ? trimmed : null;
      }

      if (isSending && !existing.legalNumber && issueDate) {
        const { legalNumber, legalYear, legalIndex } = await this.assignLegalNumber(
          tx,
          existing,
          issueDate,
        );
        data.legalNumber = legalNumber;
        data.legalYear = legalYear;
        data.legalIndex = legalIndex;
      }

      return tx.invoice.update({ where: { id }, data });
    });

    return this.toEntity(invoice);
  }

  async remove(id: string): Promise<InvoiceEntity> {
    const invoice = await this.prisma.invoice.findUnique({ where: { id } });
    if (!invoice) {
      throw new NotFoundException('Facture introuvable');
    }
    if (
      invoice.status === PrismaInvoiceStatus.SENT ||
      invoice.status === PrismaInvoiceStatus.REMIND ||
      invoice.status === PrismaInvoiceStatus.PAID
    ) {
      throw new BadRequestException('Suppression impossible apres emission.');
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

    const invoice = await this.prisma.$transaction(async (tx) => {
      const targetStatus = status as PrismaInvoiceStatus;
      const isSending =
        targetStatus === PrismaInvoiceStatus.SENT && existing.status !== PrismaInvoiceStatus.SENT;
      let issueDate = existing.issueDate;
      const data: Prisma.InvoiceUpdateInput = {
        status: targetStatus,
        statusLocked: true,
        statusLockedAt: new Date(),
        statusLockedBy: { connect: { id: actorId } },
      };

      if (isSending) {
        data.sentAt = new Date();
        if (!issueDate) {
          issueDate = new Date();
          data.issueDate = issueDate;
        }
        if (issueDate && !existing.dueDate) {
          const offsetDays = getInvoiceDueOffsetDays(existing);
          data.dueDate = addDays(issueDate, offsetDays);
        }
        if (!existing.legalNumber && issueDate) {
          const { legalNumber, legalYear, legalIndex } = await this.assignLegalNumber(
            tx,
            existing,
            issueDate,
          );
          data.legalNumber = legalNumber;
          data.legalYear = legalYear;
          data.legalIndex = legalIndex;
        }
      } else {
        data.sentAt = existing.sentAt;
      }

      return tx.invoice.update({ where: { id }, data });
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
        statusLockedBy: { disconnect: true },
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
    const needsDraftWatermark =
      invoice.status === PrismaInvoiceStatus.DRAFT || invoice.status === PrismaInvoiceStatus.TO_SEND;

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
      if (needsDraftWatermark) {
        this.drawDraftWatermark(templatePage, fontBold);
      }
    }

    const [bankPage] = await pdfDoc.copyPages(templates.bank, [0]);
    pdfDoc.addPage(bankPage);
    this.drawFooterText(
      bankPage,
      invoice.legalNumber ?? invoice.reference,
      totalPages - 1,
      totalPages,
      fontRegular,
    );
    if (needsDraftWatermark) {
      this.drawDraftWatermark(bankPage, fontBold);
    }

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
    const subjectText = invoice.order.estimate.title?.trim() || '';
    const subjectLabel = subjectText ? `Objet : ${subjectText}` : 'Objet :';
    const subjectLines = wrapText(subjectLabel, fontBold, FONT_SIZE_SUBJECT, cmToPt(PAGE1_CONTENT.width));
    const commentSource = invoice.comment?.trim() ?? '';
    const commentLabel = commentSource ? `Commentaire : ${commentSource}` : '';
    const commentLines = commentLabel
      ? wrapMultilineText(
          commentLabel,
          fontRegular,
          FONT_SIZE_SUBJECT_COMMENT,
          cmToPt(PAGE1_CONTENT.width),
        )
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
    const lines = this.resolveInvoiceLines(invoice);
    const blocks = lines.map((line) =>
      this.buildInvoiceArticleBlock(line, articleWidthPt, fontBold, currency),
    );
    const pages: PdfPageLayout[] = [];
    let pageIndex = 0;
    let currentPage: PdfPageLayout = { lines: [], heightUsedCm: tableHeaderHeightCm };
    pages.push(currentPage);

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
    const totalsContent = totalsPageIndex === 0 ? page1Content : PAGE2_CONTENT;
    const remainingHeightCm = totalsContent.height - pages[totalsPageIndex].heightUsedCm;
    if (totalsLayout.heightCm > remainingHeightCm) {
      pages.push({ lines: [], heightUsedCm: 0 });
      totalsPageIndex = pages.length - 1;
      const nextContent = totalsPageIndex === 0 ? page1Content : PAGE2_CONTENT;
      totalsStartYcm = nextContent.y;
    } else {
      totalsStartYcm = totalsContent.y + pages[totalsPageIndex].heightUsedCm;
    }

    return {
      pages,
      totalsLayout,
      totalsPageIndex,
      totalsStartYcm,
      subjectLines,
      commentLines,
      subjectBlockHeightCm,
    };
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
      const baseTotal =
        invoiceKind !== PrismaInvoiceKind.STANDARD && situationLineMap.has(line.id)
          ? situationLineMap.get(line.id) ?? 0
          : hidePrice
            ? 0
            : line.total.toNumber();
      const total =
        invoiceKind === PrismaInvoiceKind.CREDIT_NOTE ? -Math.abs(baseTotal) : baseTotal;
      return {
        id: line.id,
        label: line.label,
        hidePrice,
        total,
      };
    });
  }

  private resolveBaseLineTotals(
    lines: Array<{
      id: string;
      label: string;
      total: { toNumber(): number };
      hidePrice?: boolean | null;
      position?: number | null;
    }>,
    kind: PrismaInvoiceKind,
    payload: Prisma.JsonValue | null,
  ): BaseInvoiceLine[] {
    const orderedLines = this.orderLines(lines);
    const situationPayload = normalizeSituationPayload(payload);
    const deltaMap = new Map<string, number>();
    if (kind !== PrismaInvoiceKind.STANDARD && situationPayload?.lines?.length) {
      situationPayload.lines.forEach((line) => {
        if (typeof line.deltaAmount === 'number') {
          deltaMap.set(line.lineId, line.deltaAmount);
        }
      });
    }
    return orderedLines.map((line) => {
      const hidePrice = line.hidePrice ?? false;
      const baseTotal =
        kind !== PrismaInvoiceKind.STANDARD && deltaMap.has(line.id)
          ? deltaMap.get(line.id) ?? 0
          : hidePrice
            ? 0
            : line.total.toNumber();
      return {
        id: line.id,
        label: line.label,
        totalHT: baseTotal,
        hidePrice,
      };
    });
  }

  private aggregateCreditPercents(credits: Invoice[]): Map<string, number> {
    const percentMap = new Map<string, number>();
    credits.forEach((credit) => {
      const payload = normalizeSituationPayload(credit.situationPayload);
      if (!payload?.lines?.length) {
        return;
      }
      payload.lines.forEach((line) => {
        if (typeof line.deltaPercent !== 'number') {
          return;
        }
        const current = percentMap.get(line.lineId) ?? 0;
        percentMap.set(line.lineId, current + line.deltaPercent);
      });
    });
    return percentMap;
  }

  private buildCreditNotePayload(
    baseLines: BaseInvoiceLine[],
    selection: Array<{ lineId: string; percent: number }>,
    alreadyCredited: Map<string, number>,
    mode: SituationMode,
    globalPercent?: number,
  ): { payload: InvoiceSituationPayloadEntity; amountHT: number; amountTTC: number } {
    const baseMap = new Map(baseLines.map((line) => [line.id, line]));
    const payloadLines: InvoiceSituationLineEntity[] = [];
    let totalHT = 0;

    selection.forEach((entry) => {
      const baseLine = baseMap.get(entry.lineId);
      if (!baseLine || baseLine.hidePrice) {
        return;
      }
      const effectivePercent = mode === 'GLOBAL' ? globalPercent ?? 0 : entry.percent;
      if (!effectivePercent || effectivePercent <= 0) {
        return;
      }
      const already = alreadyCredited.get(entry.lineId) ?? 0;
      const maxAllowed = Math.max(0, 100 - already);
      if (effectivePercent > maxAllowed + 0.0001) {
        throw new BadRequestException(
          `Pourcentage trop eleve pour la ligne ${baseLine.label}.`,
        );
      }
      const deltaAmount = round2((baseLine.totalHT * effectivePercent) / 100);
      totalHT += deltaAmount;
      payloadLines.push({
        lineId: baseLine.id,
        label: baseLine.label,
        totalHT: baseLine.totalHT,
        targetPercent: already + effectivePercent,
        deltaPercent: effectivePercent,
        deltaAmount,
      });
    });

    const amountHT = -round2(totalHT);
    const amountTTC = -round2(totalHT * 1.2);
    return {
      payload: {
        mode,
        percent: mode === 'GLOBAL' ? globalPercent : undefined,
        lines: payloadLines,
      },
      amountHT,
      amountTTC,
    };
  }

  private async buildCreditNoteInfo(
    invoice: Invoice & { creditedInvoice?: Invoice | null },
    estimateLines: Array<{ id: string; label: string; total: { toNumber(): number }; hidePrice?: boolean | null }>,
    currentPayload: InvoiceSituationPayloadEntity | null,
  ): Promise<InvoiceDetailEntity['credit'] | null> {
    if ((invoice.kind ?? PrismaInvoiceKind.STANDARD) !== PrismaInvoiceKind.CREDIT_NOTE) {
      return null;
    }
    if (!invoice.creditedInvoiceId || !invoice.creditedInvoice) {
      return null;
    }
    const source = invoice.creditedInvoice;
    const baseLines = this.resolveBaseLineTotals(
      estimateLines,
      source.kind ?? PrismaInvoiceKind.STANDARD,
      source.situationPayload,
    );
    const otherCredits = await this.prisma.invoice.findMany({
      where: {
        creditedInvoiceId: source.id,
        kind: PrismaInvoiceKind.CREDIT_NOTE,
        NOT: { id: invoice.id },
      },
    });
    const alreadyMap = this.aggregateCreditPercents(otherCredits);
    const currentMap = new Map<string, number>();
    currentPayload?.lines?.forEach((line) => {
      if (typeof line.deltaPercent === 'number') {
        currentMap.set(line.lineId, line.deltaPercent);
      }
    });
    const mode = currentPayload?.mode ?? 'LINES';
    const percent = currentPayload?.percent ?? undefined;

    return {
      sourceReference: source.reference,
      sourceLegalNumber: source.legalNumber ?? null,
      mode,
      percent,
      lines: baseLines
        .filter((line) => !line.hidePrice)
        .map((line) => {
          const already = alreadyMap.get(line.id) ?? 0;
          const current = currentMap.get(line.id) ?? 0;
          const remaining = Math.max(0, 100 - already);
          return {
            id: line.id,
            label: line.label,
            totalHT: line.totalHT,
            alreadyCreditedPercent: already,
            currentPercent: current,
            remainingPercent: remaining,
          };
        }),
    };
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
    const invoiceKind = invoice.kind ?? PrismaInvoiceKind.STANDARD;
    const amountLabel =
      invoiceKind === PrismaInvoiceKind.CREDIT_NOTE
        ? "Le present avoir s'eleve a la somme de :"
        : "La presente facture s'eleve a la somme de :";
    const amountLabelLines = wrapText(amountLabel, fontRegular, FONT_SIZE_AMOUNT_LABEL, contentWidthPt);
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
    if (kind !== PrismaInvoiceKind.SITUATION && kind !== PrismaInvoiceKind.SOLDE) {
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

    const content =
      pageIndex === 0
        ? {
            x: PAGE1_CONTENT.x,
            y: PAGE1_CONTENT.y + layout.subjectBlockHeightCm,
            width: PAGE1_CONTENT.width,
            height: PAGE1_CONTENT.height - layout.subjectBlockHeightCm,
          }
        : PAGE2_CONTENT;
    const pageLayout = layout.pages[pageIndex];
    if (pageIndex === 0) {
      let cursorYcm = PAGE1_CONTENT.y;
      for (const line of layout.subjectLines) {
        drawTextTop(page, line, content.x, cursorYcm, fontBold, FONT_SIZE_SUBJECT, colors.text);
        cursorYcm += lineHeightCm(FONT_SIZE_SUBJECT);
      }
      if (layout.commentLines.length) {
        cursorYcm += SUBJECT_COMMENT_GAP_CM;
        for (const line of layout.commentLines) {
          drawTextTop(
            page,
            line,
            content.x,
            cursorYcm,
            fontRegular,
            FONT_SIZE_SUBJECT_COMMENT,
            colors.text,
          );
          cursorYcm += lineHeightCm(FONT_SIZE_SUBJECT_COMMENT);
        }
      }
    }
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

    this.drawFooterText(page, invoice.legalNumber ?? invoice.reference, pageIndex, totalPages, fontRegular);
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
          : invoiceKind === PrismaInvoiceKind.CREDIT_NOTE
            ? 'Avoir'
            : 'Facture';
    const displayReference = invoice.legalNumber ?? invoice.reference;
    const objectTitle = invoice.order.estimate.title?.trim() ?? '';
    const creditedInvoiceRef =
      invoice.creditedInvoice?.legalNumber ??
      invoice.creditedInvoice?.reference ??
      invoice.order.estimate.reference;
    const infoLines = [
      `Reference: ${displayReference}`,
      `Date: ${formatDate(issueDate)}`,
      `Echeance: ${formatDate(dueDate)}`,
      invoiceKind === PrismaInvoiceKind.CREDIT_NOTE
        ? `Facture: ${creditedInvoiceRef}`
        : `Devis: ${invoice.order.estimate.reference}`,
      objectTitle ? `Objet: ${objectTitle}` : undefined,
    ];
    const infoXcm = INVOICE_BOX.x + CARD_PADDING_CM;
    const infoYcm = INVOICE_BOX.y + CARD_PADDING_CM;
    const infoWidthPt = cmToPt(INVOICE_BOX.width - CARD_PADDING_CM * 2);
    cursorYcm = infoYcm;
    drawTextTop(page, title, infoXcm, cursorYcm, fontBold, FONT_SIZE_CARD_TITLE, colors.text);
    cursorYcm += lineHeightCm(FONT_SIZE_CARD_TITLE);
    for (const line of infoLines.filter(Boolean) as string[]) {
      const wrapped = wrapText(line, fontRegular, FONT_SIZE_CARD_BODY, infoWidthPt);
      for (const segment of wrapped) {
        drawTextTop(page, segment, infoXcm, cursorYcm, fontRegular, FONT_SIZE_CARD_BODY, colors.text);
        cursorYcm += lineHeightCm(FONT_SIZE_CARD_BODY);
      }
    }
  }

  private async assignLegalNumber(
    tx: Prisma.TransactionClient,
    invoice: Invoice,
    issueDate: Date,
  ): Promise<{ legalNumber: string; legalYear: number; legalIndex: number }> {
    const year = issueDate.getFullYear();
    const type =
      (invoice.kind ?? PrismaInvoiceKind.STANDARD) === PrismaInvoiceKind.CREDIT_NOTE
        ? DocumentSequenceType.CREDIT_NOTE
        : DocumentSequenceType.INVOICE;
    const nextIndex = await this.getNextSequenceIndex(tx, type, year);
    const legalNumber = buildLegalNumber(type, year, nextIndex);
    return { legalNumber, legalYear: year, legalIndex: nextIndex };
  }

  private async getNextSequenceIndex(
    tx: Prisma.TransactionClient,
    type: DocumentSequenceType,
    year: number,
  ): Promise<number> {
    await tx.documentSequence.upsert({
      where: { type_year: { type, year } },
      create: { type, year, lastNumber: 0 },
      update: {},
    });
    const updated = await tx.documentSequence.update({
      where: { type_year: { type, year } },
      data: { lastNumber: { increment: 1 } },
    });
    return updated.lastNumber;
  }

  private drawDraftWatermark(page: PDFPage, fontBold: PDFFont): void {
    const text = 'BROUILLON';
    const fontSize = 64;
    const textWidth = fontBold.widthOfTextAtSize(text, fontSize);
    const textHeight = fontSize;
    const pageWidth = page.getWidth();
    const pageHeight = page.getHeight();
    const x = (pageWidth - textWidth) / 2;
    const y = (pageHeight - textHeight) / 2;
    page.drawText(text, {
      x,
      y,
      size: fontSize,
      font: fontBold,
      color: rgb(0.6, 0.6, 0.6),
      rotate: degrees(45),
      opacity: 0.15,
    });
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
    const tvaAmount = Math.round((totalTTC - totalHT) * 100) / 100;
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
      legalNumber: invoice.legalNumber ?? undefined,
      legalYear: invoice.legalYear ?? undefined,
      legalIndex: invoice.legalIndex ?? undefined,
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

const wrapMultilineText = (
  text: string,
  font: PDFFont,
  fontSize: number,
  maxWidthPt: number,
): string[] => {
  const rawLines = text.replace(/\r\n/g, '\n').split('\n');
  const lines: string[] = [];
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
  const isNegative = value < 0;
  const centsTotal = Math.round(Math.abs(value) * 100);
  const euros = Math.floor(centsTotal / 100);
  const cents = centsTotal % 100;
  const euroWords = numberToWords(euros);
  const euroLabel = euros > 1 ? 'euros' : 'euro';
  if (cents === 0) {
    const base = `${capitalizeFirst(euroWords)} ${euroLabel}`;
    return isNegative ? `Moins ${base}` : base;
  }
  const centWords = numberToWords(cents);
  const centLabel = cents > 1 ? 'centimes' : 'centime';
  const base = `${capitalizeFirst(euroWords)} ${euroLabel} et ${centWords} ${centLabel}`;
  return isNegative ? `Moins ${base}` : base;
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
  if (kind === PrismaInvoiceKind.CREDIT_NOTE) {
    const safeIndex = index ?? 1;
    return `${baseReference}-AVO-${safeIndex}`;
  }
  if (kind === PrismaInvoiceKind.SOLDE) {
    return `${baseReference}-SOLDE`;
  }
  const safeIndex = index ?? 1;
  return `${baseReference}-S${safeIndex}`;
};

const padIndex = (value: number): string => value.toString().padStart(4, '0');

const buildLegalNumber = (type: DocumentSequenceType, year: number, index: number): string => {
  const prefix = type === DocumentSequenceType.CREDIT_NOTE ? 'AVO' : 'FAC';
  return `${prefix}-${year}-${padIndex(index)}`;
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
