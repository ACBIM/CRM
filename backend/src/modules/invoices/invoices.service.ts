import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Invoice, InvoiceStatus as PrismaInvoiceStatus, Prisma } from '@prisma/client';

import { OrdersService } from '../orders/orders.service';
import { PrismaService } from '../../common/prisma/prisma.service';
import { CreateInvoiceDto } from './dto/create-invoice.dto';
import { UpdateInvoiceDto } from './dto/update-invoice.dto';
import { InvoiceStatus } from './invoices.types';

export interface InvoiceEntity {
  id: string;
  orderId: string;
  reference: string;
  status: InvoiceStatus;
  statusLocked: boolean;
  statusLockedAt?: string;
  statusLockedById?: string;
  amountHT: number;
  amountTTC: number;
  issueDate?: string;
  dueDate?: string;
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

@Injectable()
export class InvoicesService {
  constructor(
    private readonly ordersService: OrdersService,
    private readonly prisma: PrismaService,
  ) {}

  async list(includeArchived = false): Promise<InvoiceEntity[]> {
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

    const tasksByLineId = new Map(
      invoice.invoiceTasks
        .filter((task) => task.sourceLineId)
        .map((task) => [task.sourceLineId as string, task]),
    );

    const orderedLines = this.orderLines(invoice.order.estimate.lines);
    const lines = orderedLines.map((line) => {
      const task = tasksByLineId.get(line.id);
      return {
        id: line.id,
        label: line.label,
        description: line.catalogItem?.description ?? null,
        quantity: line.quantity.toNumber(),
        unit: line.unit,
        unitPrice: line.unitPrice.toNumber(),
        total: line.total.toNumber(),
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

  async create(payload: CreateInvoiceDto): Promise<InvoiceEntity> {
    const order = await this.ordersService.get(payload.orderId);
    const existing = await this.prisma.invoice.findFirst({
      where: { orderId: order.id },
    });
    if (existing) {
      throw new BadRequestException('Facture deja creee pour cette commande');
    }

    const orderTasks = await this.prisma.order.findUnique({
      where: { id: order.id },
      include: { tasks: { include: { assignee: true } } },
    });

    const amountHT = payload.amountHT ?? order.totalHT;
    const amountTTC =
      payload.amountHT !== undefined ? Math.round(amountHT * 1.2 * 100) / 100 : order.totalTTC;

    const invoice = await this.prisma.invoice.create({
      data: {
        orderId: order.id,
        reference: order.reference.replace('CMD', 'FAC'),
        status: PrismaInvoiceStatus.DRAFT,
        amountHT,
        amountTTC,
        issueDate: payload.issueDate ? new Date(payload.issueDate) : undefined,
        dueDate: payload.dueDate ? new Date(payload.dueDate) : undefined,
      },
    });

    if (orderTasks?.tasks.length) {
      await this.prisma.invoiceTask.createMany({
        data: orderTasks.tasks.map((task) => ({
          invoiceId: invoice.id,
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

    await this.prisma.task.deleteMany({
      where: { orderId: order.id },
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

    const data: Prisma.InvoiceUpdateInput = {};
    if (payload.status) {
      data.status = payload.status as PrismaInvoiceStatus;
    }
    if (payload.issueDate) {
      data.issueDate = new Date(payload.issueDate);
    }
    if (payload.dueDate) {
      data.dueDate = new Date(payload.dueDate);
    }
    if (payload.amountHT !== undefined) {
      data.amountHT = payload.amountHT;
      data.amountTTC = Math.round(payload.amountHT * 1.2 * 100) / 100;
    }

    const invoice = await this.prisma.invoice.update({
      where: { id },
      data,
    });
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

  private toEntity(invoice: Invoice): InvoiceEntity {
    return {
      id: invoice.id,
      orderId: invoice.orderId,
      reference: invoice.reference,
      status: invoice.status as InvoiceStatus,
      statusLocked: invoice.statusLocked,
      statusLockedAt: invoice.statusLockedAt?.toISOString(),
      statusLockedById: invoice.statusLockedById ?? undefined,
      amountHT: invoice.amountHT.toNumber(),
      amountTTC: invoice.amountTTC.toNumber(),
      issueDate: invoice.issueDate?.toISOString(),
      dueDate: invoice.dueDate?.toISOString(),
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
