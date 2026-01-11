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
  amountHT: number;
  amountTTC: number;
  issueDate?: string;
  dueDate?: string;
  archivedAt?: string;
  createdAt: string;
  updatedAt: string;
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

  async create(payload: CreateInvoiceDto): Promise<InvoiceEntity> {
    const order = await this.ordersService.get(payload.orderId);
    const existing = await this.prisma.invoice.findFirst({
      where: { orderId: order.id },
    });
    if (existing) {
      throw new BadRequestException('Facture deja creee pour cette commande');
    }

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

    await this.prisma.task.deleteMany({
      where: { orderId: order.id },
    });

    return this.toEntity(invoice);
  }

  async update(id: string, payload: UpdateInvoiceDto): Promise<InvoiceEntity> {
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

  private toEntity(invoice: Invoice): InvoiceEntity {
    return {
      id: invoice.id,
      orderId: invoice.orderId,
      reference: invoice.reference,
      status: invoice.status as InvoiceStatus,
      amountHT: invoice.amountHT.toNumber(),
      amountTTC: invoice.amountTTC.toNumber(),
      issueDate: invoice.issueDate?.toISOString(),
      dueDate: invoice.dueDate?.toISOString(),
      archivedAt: invoice.archivedAt?.toISOString(),
      createdAt: invoice.createdAt.toISOString(),
      updatedAt: invoice.updatedAt.toISOString(),
    };
  }
}
