import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { Organization, Prisma } from '@prisma/client';

import { PrismaService } from '../../common/prisma/prisma.service';
import { CreateOrganizationDto } from './dto/create-organization.dto';
import { UpdateOrganizationDto } from './dto/update-organization.dto';

export interface OrganizationEntity {
  id: string;
  name: string;
  type?: string;
  notes?: string;
  addressLine1?: string;
  addressLine2?: string;
  postalCode?: string;
  city?: string;
  country?: string;
  siret?: string;
  vatNumber?: string;
  createdAt: string;
}

export interface OrganizationHistoryItem {
  id: string;
  reference: string;
  status: string;
  totalHT: number;
  createdAt: string;
}

export interface OrganizationInvoiceHistoryItem {
  id: string;
  reference: string;
  status: string;
  amountHT: number;
  createdAt: string;
}

export interface OrganizationSummary {
  stats: {
    estimatesCount: number;
    estimatesTotalHT: number;
    ordersCount: number;
    ordersTotalHT: number;
    invoicesCount: number;
    invoicesTotalHT: number;
  };
  history: {
    estimates: OrganizationHistoryItem[];
    orders: OrganizationHistoryItem[];
    invoices: OrganizationInvoiceHistoryItem[];
  };
}

@Injectable()
export class OrganizationsService {
  constructor(private readonly prisma: PrismaService) {}

  async findAll(): Promise<OrganizationEntity[]> {
    const organizations = await this.prisma.organization.findMany({
      orderBy: { createdAt: 'desc' },
    });
    return organizations.map((organization) => this.toEntity(organization));
  }

  async findOne(id: string): Promise<OrganizationEntity> {
    const organization = await this.prisma.organization.findUnique({ where: { id } });
    if (!organization) {
      throw new NotFoundException(`Organisation ${id} introuvable`);
    }
    return this.toEntity(organization);
  }

  async create(payload: CreateOrganizationDto): Promise<OrganizationEntity> {
    const organization = await this.prisma.organization.create({
      data: {
        name: payload.name,
        type: payload.type,
        notes: payload.notes,
        addressLine1: payload.addressLine1,
        addressLine2: payload.addressLine2,
        postalCode: payload.postalCode,
        city: payload.city,
        country: payload.country,
        siret: payload.siret,
        vatNumber: payload.vatNumber,
      },
    });
    return this.toEntity(organization);
  }

  async update(id: string, payload: UpdateOrganizationDto): Promise<OrganizationEntity> {
    await this.findOne(id);
    const organization = await this.prisma.organization.update({
      where: { id },
      data: payload,
    });
    return this.toEntity(organization);
  }

  async summary(id: string): Promise<OrganizationSummary> {
    await this.findOne(id);
    const [
      estimatesAgg,
      ordersAgg,
      invoicesAgg,
      estimates,
      orders,
      invoices,
    ] = await this.prisma.$transaction([
      this.prisma.estimate.aggregate({
        where: { organizationId: id },
        _count: { _all: true },
        _sum: { totalHT: true },
      }),
      this.prisma.order.aggregate({
        where: { estimate: { organizationId: id } },
        _count: { _all: true },
        _sum: { totalHT: true },
      }),
      this.prisma.invoice.aggregate({
        where: { order: { estimate: { organizationId: id } } },
        _count: { _all: true },
        _sum: { amountHT: true },
      }),
      this.prisma.estimate.findMany({
        where: { organizationId: id },
        orderBy: { createdAt: 'desc' },
        take: 5,
        select: {
          id: true,
          reference: true,
          status: true,
          totalHT: true,
          createdAt: true,
        },
      }),
      this.prisma.order.findMany({
        where: { estimate: { organizationId: id } },
        orderBy: { createdAt: 'desc' },
        take: 5,
        select: {
          id: true,
          reference: true,
          status: true,
          totalHT: true,
          createdAt: true,
        },
      }),
      this.prisma.invoice.findMany({
        where: { order: { estimate: { organizationId: id } } },
        orderBy: { createdAt: 'desc' },
        take: 5,
        select: {
          id: true,
          reference: true,
          status: true,
          amountHT: true,
          createdAt: true,
        },
      }),
    ]);

    return {
      stats: {
        estimatesCount: estimatesAgg._count._all,
        estimatesTotalHT: estimatesAgg._sum.totalHT?.toNumber() ?? 0,
        ordersCount: ordersAgg._count._all,
        ordersTotalHT: ordersAgg._sum.totalHT?.toNumber() ?? 0,
        invoicesCount: invoicesAgg._count._all,
        invoicesTotalHT: invoicesAgg._sum.amountHT?.toNumber() ?? 0,
      },
      history: {
        estimates: estimates.map((estimate) => ({
          id: estimate.id,
          reference: estimate.reference,
          status: estimate.status,
          totalHT: estimate.totalHT.toNumber(),
          createdAt: estimate.createdAt.toISOString(),
        })),
        orders: orders.map((order) => ({
          id: order.id,
          reference: order.reference,
          status: order.status,
          totalHT: order.totalHT.toNumber(),
          createdAt: order.createdAt.toISOString(),
        })),
        invoices: invoices.map((invoice) => ({
          id: invoice.id,
          reference: invoice.reference,
          status: invoice.status,
          amountHT: invoice.amountHT.toNumber(),
          createdAt: invoice.createdAt.toISOString(),
        })),
      },
    };
  }

  async remove(id: string): Promise<OrganizationEntity> {
    const existing = await this.findOne(id);
    try {
      await this.prisma.organization.delete({ where: { id } });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2003') {
        throw new BadRequestException('Impossible de supprimer: organisation utilisee');
      }
      throw error;
    }
    return existing;
  }

  private toEntity(organization: Organization): OrganizationEntity {
    return {
      id: organization.id,
      name: organization.name,
      type: organization.type ?? undefined,
      notes: organization.notes ?? undefined,
      addressLine1: organization.addressLine1 ?? undefined,
      addressLine2: organization.addressLine2 ?? undefined,
      postalCode: organization.postalCode ?? undefined,
      city: organization.city ?? undefined,
      country: organization.country ?? undefined,
      siret: organization.siret ?? undefined,
      vatNumber: organization.vatNumber ?? undefined,
      createdAt: organization.createdAt.toISOString(),
    };
  }
}
