import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import {
  EstimateLine,
  Order,
  EstimateStatus as PrismaEstimateStatus,
  BillingMode as PrismaBillingMode,
  InvoiceKind as PrismaInvoiceKind,
  OrderStatus as PrismaOrderStatus,
  Prisma,
  TaskStatus,
} from '@prisma/client';

import { EstimatesService } from '../estimates/estimates.service';
import { PrismaService } from '../../common/prisma/prisma.service';
import { CreateOrderDto } from './dto/create-order.dto';
import { UpdateOrderDto } from './dto/update-order.dto';
import { OrderStatus } from './orders.types';

export interface OrderEntity {
  id: string;
  estimateId: string;
  reference: string;
  status: OrderStatus;
  billingMode: PrismaBillingMode;
  totalHT: number;
  totalTTC: number;
  subcontractAmount: number;
  hasInvoice: boolean;
  hasFinalInvoice: boolean;
  situationCount: number;
  archivedAt?: string;
  createdAt: string;
  updatedAt: string;
}

export interface OrderLineTaskEntity {
  id: string;
  status: string;
  timeSpentMinutes?: number | null;
  comment?: string | null;
  assignee: {
    id: string;
    firstName: string;
    lastName: string;
    role: string;
    email: string;
  };
}

export interface OrderLineEntity {
  id: string;
  label: string;
  quantity: number;
  unit: string;
  unitPrice: number;
  total: number;
  catalogItemId?: string;
  hidePrice?: boolean;
  task?: OrderLineTaskEntity | null;
}

export interface OrderInvoiceEntity {
  id: string;
  reference: string;
  kind: PrismaInvoiceKind;
  situationIndex?: number;
  status: string;
  situationPayload?: OrderInvoiceSituationPayloadEntity | null;
}

type SituationMode = 'LINES' | 'GLOBAL';

export interface OrderInvoiceSituationLineEntity {
  lineId: string;
  label: string;
  totalHT: number;
  targetPercent: number;
  deltaPercent: number;
  deltaAmount: number;
}

export interface OrderInvoiceSituationPayloadEntity {
  mode: SituationMode;
  percent?: number;
  lines: OrderInvoiceSituationLineEntity[];
}

export interface OrderDetailEntity extends OrderEntity {
  lines: OrderLineEntity[];
  invoices: OrderInvoiceEntity[];
}

export interface TaskAssignmentResult {
  taskId: string;
  assigneeId: string;
}

@Injectable()
export class OrdersService {
  constructor(
    private readonly estimatesService: EstimatesService,
    private readonly prisma: PrismaService,
  ) {}

  async list(includeArchived = false): Promise<OrderEntity[]> {
    const orders = await this.prisma.order.findMany({
      where: includeArchived ? undefined : { archivedAt: null },
      orderBy: { createdAt: 'desc' },
      include: { invoices: { select: { id: true, kind: true, situationIndex: true } } },
    });
    return orders.map((order) => this.toEntity(order));
  }

  async get(id: string): Promise<OrderEntity> {
    const order = await this.prisma.order.findUnique({
      where: { id },
      include: { invoices: { select: { id: true, kind: true, situationIndex: true } } },
    });
    if (!order) {
      throw new NotFoundException(`Commande ${id} introuvable`);
    }
    return this.toEntity(order);
  }

  async create(payload: CreateOrderDto): Promise<OrderEntity> {
    const estimate = await this.estimatesService.get(payload.estimateId);
    const existing = await this.prisma.order.findFirst({
      where: { estimateId: estimate.id },
    });
    if (existing) {
      if (estimate.status !== PrismaEstimateStatus.ACCEPTED) {
        await this.prisma.estimate.update({
          where: { id: estimate.id },
          data: { status: PrismaEstimateStatus.ACCEPTED },
        });
      }
      return this.toEntity(existing);
    }

    const [order] = await this.prisma.$transaction([
      this.prisma.order.create({
        data: {
          estimateId: estimate.id,
          reference: estimate.reference.replace('DEV', 'CMD'),
          status: PrismaOrderStatus.DRAFT,
          totalHT: estimate.totalHT,
          totalTTC: estimate.totalTTC,
          subcontractAmount: estimate.subcontractAmount ?? 0,
        },
        include: { invoices: { select: { id: true, kind: true, situationIndex: true } } },
      }),
      this.prisma.estimate.update({
        where: { id: estimate.id },
        data: { status: PrismaEstimateStatus.ACCEPTED },
      }),
    ]);
    return this.toEntity(order);
  }

  async update(id: string, payload: UpdateOrderDto): Promise<OrderEntity> {
    const data: Prisma.OrderUpdateInput = {};
    if (payload.status) {
      data.status = payload.status as PrismaOrderStatus;
    }
    if (payload.subcontractAmount !== undefined) {
      data.subcontractAmount = payload.subcontractAmount;
    }
    if (Object.keys(data).length === 0) {
      return this.get(id);
    }
    const order = await this.prisma.order.update({
      where: { id },
      data,
      include: { invoices: { select: { id: true, kind: true, situationIndex: true } } },
    });
    return this.toEntity(order);
  }

  async remove(id: string): Promise<OrderEntity> {
    const order = await this.prisma.order.findUnique({
      where: { id },
      include: { invoices: { select: { id: true, kind: true, situationIndex: true } } },
    });
    if (!order) {
      throw new NotFoundException(`Commande ${id} introuvable`);
    }
    if (order.invoices.length > 0) {
      throw new BadRequestException('Impossible de supprimer: commande facturee.');
    }

    await this.prisma.$transaction([
      this.prisma.task.deleteMany({ where: { orderId: id } }),
      this.prisma.situation.deleteMany({ where: { orderId: id } }),
      this.prisma.order.delete({ where: { id } }),
      this.prisma.estimate.update({
        where: { id: order.estimateId },
        data: { status: PrismaEstimateStatus.DRAFT },
      }),
    ]);

    return this.toEntity(order);
  }

  async getDetails(id: string): Promise<OrderDetailEntity> {
    const order = await this.prisma.order.findUnique({
      where: { id },
      include: {
        estimate: { include: { lines: true } },
        tasks: { include: { assignee: true } },
        invoices: {
          select: {
            id: true,
            reference: true,
            kind: true,
            situationIndex: true,
            status: true,
            situationPayload: true,
          },
        },
      },
    });
    if (!order) {
      throw new NotFoundException(`Commande ${id} introuvable`);
    }

    const tasksByLineId = new Map(
      order.tasks
        .filter((task) => task.sourceLineId)
        .map((task) => [task.sourceLineId as string, task]),
    );

    const orderedLines = this.orderLines(order.estimate.lines);
    const lines = orderedLines.map((line) => {
      const task = tasksByLineId.get(line.id);
      return {
        id: line.id,
        label: line.label,
        quantity: line.quantity.toNumber(),
        unit: line.unit,
        unitPrice: line.unitPrice.toNumber(),
        total: line.hidePrice ? 0 : line.total.toNumber(),
        catalogItemId: line.catalogItemId ?? undefined,
        hidePrice: line.hidePrice ?? false,
        task: task
          ? {
              id: task.id,
              status: task.status,
              timeSpentMinutes: task.timeSpentMinutes ?? null,
              comment: task.comment ?? null,
              assignee: {
                id: task.assignee.id,
                firstName: task.assignee.firstName,
                lastName: task.assignee.lastName,
                role: task.assignee.role,
                email: task.assignee.email,
              },
            }
          : null,
      };
    });

    const invoices = (order.invoices ?? []).map((invoice) => ({
      id: invoice.id,
      reference: invoice.reference,
      kind: invoice.kind ?? PrismaInvoiceKind.STANDARD,
      situationIndex: invoice.situationIndex ?? undefined,
      status: invoice.status,
      situationPayload: normalizeSituationPayload(invoice.situationPayload),
    }));

    return {
      ...this.toEntity(order),
      lines,
      invoices,
    };
  }

  async assignLine(
    orderId: string,
    lineId: string,
    assigneeId: string,
  ): Promise<TaskAssignmentResult> {
    const order = await this.prisma.order.findUnique({
      where: { id: orderId },
      include: { estimate: { include: { lines: true } } },
    });
    if (!order) {
      throw new NotFoundException(`Commande ${orderId} introuvable`);
    }
    if (order.archivedAt) {
      throw new BadRequestException('Commande archivee. Attribution impossible.');
    }
    const blockingInvoice = await this.prisma.invoice.findFirst({
      where: {
        orderId: order.id,
        kind:
          order.billingMode === PrismaBillingMode.SITUATION
            ? PrismaInvoiceKind.SOLDE
            : PrismaInvoiceKind.STANDARD,
      },
      select: { id: true },
    });
    if (blockingInvoice) {
      const message =
        order.billingMode === PrismaBillingMode.SITUATION
          ? 'Commande soldee. Attribution impossible.'
          : 'Commande facturee. Attribution impossible.';
      throw new BadRequestException(message);
    }

    const line = order.estimate.lines.find((item) => item.id === lineId);
    if (!line) {
      throw new NotFoundException(`Ligne ${lineId} introuvable`);
    }

    const assignee = await this.prisma.user.findUnique({ where: { id: assigneeId } });
    if (!assignee) {
      throw new NotFoundException('Collaborateur introuvable.');
    }

    const quantity = line.quantity.toNumber();
    const unitPrice = line.unitPrice.toNumber();
    const summary = `${quantity} ${line.unit} x ${unitPrice.toFixed(2)} EUR`;
    const description = `Commande ${order.reference}: ${summary}`;

    const existing = await this.prisma.task.findFirst({
      where: { orderId: order.id, sourceLineId: line.id },
    });
    if (existing) {
      const updated = await this.prisma.task.update({
        where: { id: existing.id },
        data: {
          title: line.label,
          description,
          assignee: { connect: { id: assigneeId } },
          catalogItem: line.catalogItemId
            ? { connect: { id: line.catalogItemId } }
            : { disconnect: true },
        },
      });
      return { taskId: updated.id, assigneeId: updated.assigneeId };
    }

    const created = await this.prisma.task.create({
      data: {
        title: line.label,
        description,
        status: TaskStatus.TODO,
        assignee: { connect: { id: assigneeId } },
        order: { connect: { id: order.id } },
        catalogItem: line.catalogItemId ? { connect: { id: line.catalogItemId } } : undefined,
        sourceLineId: line.id,
      },
    });
    return { taskId: created.id, assigneeId: created.assigneeId };
  }

  private toEntity(
    order: Order & {
      invoices?: { id: string; kind: PrismaInvoiceKind | null; situationIndex?: number | null }[];
    },
  ): OrderEntity {
    const invoices = order.invoices ?? [];
    const invoiceKinds = invoices.map((invoice) => invoice.kind ?? PrismaInvoiceKind.STANDARD);
    const hasInvoice = invoices.length > 0;
    const situationIndexes = invoices
      .filter((invoice) => (invoice.kind ?? PrismaInvoiceKind.STANDARD) === PrismaInvoiceKind.SITUATION)
      .map((invoice) => (typeof invoice.situationIndex === 'number' ? invoice.situationIndex : 0))
      .filter((index) => index > 0);
    const situationCount = situationIndexes.length ? Math.max(...situationIndexes) : 0;
    const billingMode = order.billingMode ?? PrismaBillingMode.STANDARD;
    const hasFinalInvoice =
      billingMode === PrismaBillingMode.SITUATION
        ? invoiceKinds.includes(PrismaInvoiceKind.SOLDE)
        : invoiceKinds.includes(PrismaInvoiceKind.STANDARD);
    return {
      id: order.id,
      estimateId: order.estimateId,
      reference: order.reference,
      status: order.status as OrderStatus,
      billingMode,
      totalHT: order.totalHT.toNumber(),
      totalTTC: order.totalTTC.toNumber(),
      subcontractAmount: order.subcontractAmount.toNumber(),
      hasInvoice,
      hasFinalInvoice,
      situationCount,
      archivedAt: order.archivedAt?.toISOString(),
      createdAt: order.createdAt.toISOString(),
      updatedAt: order.updatedAt.toISOString(),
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
}

const normalizeSituationPayload = (
  payload: Prisma.JsonValue | null | undefined,
): OrderInvoiceSituationPayloadEntity | null => {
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
    .filter((line): line is OrderInvoiceSituationLineEntity => Boolean(line));

  return {
    mode: raw.mode,
    percent,
    lines: parsedLines,
  };
};
