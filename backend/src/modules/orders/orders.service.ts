import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import {
  EstimateLine,
  Order,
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
  totalHT: number;
  totalTTC: number;
  hasInvoice: boolean;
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
  task?: OrderLineTaskEntity | null;
}

export interface OrderDetailEntity extends OrderEntity {
  lines: OrderLineEntity[];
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
      include: { invoices: { select: { id: true } } },
    });
    return orders.map((order) => this.toEntity(order));
  }

  async get(id: string): Promise<OrderEntity> {
    const order = await this.prisma.order.findUnique({
      where: { id },
      include: { invoices: { select: { id: true } } },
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
      return this.toEntity(existing);
    }

    const order = await this.prisma.order.create({
      data: {
        estimateId: estimate.id,
        reference: estimate.reference.replace('DEV', 'CMD'),
        status: PrismaOrderStatus.DRAFT,
        totalHT: estimate.totalHT,
        totalTTC: estimate.totalTTC,
      },
      include: { invoices: { select: { id: true } } },
    });
    return this.toEntity(order);
  }

  async update(id: string, payload: UpdateOrderDto): Promise<OrderEntity> {
    if (!payload.status) {
      return this.get(id);
    }
    const data: Prisma.OrderUpdateInput = {
      status: payload.status as PrismaOrderStatus,
    };
    const order = await this.prisma.order.update({
      where: { id },
      data,
      include: { invoices: { select: { id: true } } },
    });
    return this.toEntity(order);
  }

  async getDetails(id: string): Promise<OrderDetailEntity> {
    const order = await this.prisma.order.findUnique({
      where: { id },
      include: {
        estimate: { include: { lines: true } },
        tasks: { include: { assignee: true } },
        invoices: { select: { id: true } },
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
        total: line.total.toNumber(),
        catalogItemId: line.catalogItemId ?? undefined,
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

    return {
      ...this.toEntity(order),
      lines,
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
    const existingInvoice = await this.prisma.invoice.findFirst({
      where: { orderId: order.id },
      select: { id: true },
    });
    if (existingInvoice) {
      throw new BadRequestException('Commande facturee. Attribution impossible.');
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

  private toEntity(order: Order & { invoices?: { id: string }[] }): OrderEntity {
    const hasInvoice = Boolean(order.invoices?.length);
    return {
      id: order.id,
      estimateId: order.estimateId,
      reference: order.reference,
      status: order.status as OrderStatus,
      totalHT: order.totalHT.toNumber(),
      totalTTC: order.totalTTC.toNumber(),
      hasInvoice,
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
