import { BadRequestException, Injectable } from '@nestjs/common';
import { InvoiceStatus, Prisma } from '@prisma/client';

import { PrismaService } from '../../common/prisma/prisma.service';
import { UpdateCompanySettingsDto } from './dto/update-company-settings.dto';

type ExportFormat = 'csv' | 'json';
type ExportType = 'estimates' | 'orders' | 'invoices' | 'organizations' | 'contacts';

export interface CompanySettingsEntity {
  id: string;
  legalName?: string;
  addressLine1?: string;
  addressLine2?: string;
  postalCode?: string;
  city?: string;
  country?: string;
  siret?: string;
  vatNumber?: string;
  email?: string;
  phone?: string;
  legalNotice?: string;
  logoDataUrl?: string;
  footerDataUrl?: string;
  logoWidthMm?: number | null;
  footerHeightMm?: number | null;
  createdAt: string;
  updatedAt: string;
}

export interface ArchiveResult {
  year: number;
  invoices: number;
  orders: number;
  estimates: number;
}

@Injectable()
export class SettingsService {
  constructor(private readonly prisma: PrismaService) {}

  async getSettings(): Promise<CompanySettingsEntity> {
    let settings = await this.prisma.companySettings.findFirst();
    if (!settings) {
      settings = await this.prisma.companySettings.create({ data: {} });
    }
    return this.toEntity(settings);
  }

  async updateSettings(payload: UpdateCompanySettingsDto): Promise<CompanySettingsEntity> {
    const existing = await this.prisma.companySettings.findFirst();
    const settings = existing
      ? await this.prisma.companySettings.update({
          where: { id: existing.id },
          data: payload,
        })
      : await this.prisma.companySettings.create({ data: payload });
    return this.toEntity(settings);
  }

  async archiveYear(year: number): Promise<ArchiveResult> {
    const { start, end } = this.getYearRange(year);
    const invoices = await this.prisma.invoice.findMany({
      where: {
        status: InvoiceStatus.PAID,
        archivedAt: null,
        createdAt: { gte: start, lt: end },
      },
      select: { id: true, orderId: true },
    });
    const invoiceIds = invoices.map((invoice) => invoice.id);
    const orderIds = [...new Set(invoices.map((invoice) => invoice.orderId))];
    const orders = orderIds.length
      ? await this.prisma.order.findMany({
          where: { id: { in: orderIds } },
          select: { id: true, estimateId: true },
        })
      : [];
    const estimateIds = [...new Set(orders.map((order) => order.estimateId))];
    const now = new Date();

    await this.prisma.$transaction([
      invoiceIds.length
        ? this.prisma.invoice.updateMany({
            where: { id: { in: invoiceIds } },
            data: { archivedAt: now },
          })
        : this.prisma.invoice.updateMany({ where: { id: { in: [] } }, data: { archivedAt: now } }),
      orderIds.length
        ? this.prisma.order.updateMany({
            where: { id: { in: orderIds } },
            data: { archivedAt: now },
          })
        : this.prisma.order.updateMany({ where: { id: { in: [] } }, data: { archivedAt: now } }),
      estimateIds.length
        ? this.prisma.estimate.updateMany({
            where: { id: { in: estimateIds } },
            data: { archivedAt: now },
          })
        : this.prisma.estimate.updateMany({ where: { id: { in: [] } }, data: { archivedAt: now } }),
    ]);

    return { year, invoices: invoiceIds.length, orders: orderIds.length, estimates: estimateIds.length };
  }

  async restoreYear(year: number): Promise<ArchiveResult> {
    const { start, end } = this.getYearRange(year);
    const invoices = await this.prisma.invoice.findMany({
      where: {
        archivedAt: { not: null },
        createdAt: { gte: start, lt: end },
      },
      select: { id: true, orderId: true },
    });
    const invoiceIds = invoices.map((invoice) => invoice.id);
    const orderIds = [...new Set(invoices.map((invoice) => invoice.orderId))];
    const orders = orderIds.length
      ? await this.prisma.order.findMany({
          where: { id: { in: orderIds } },
          select: { id: true, estimateId: true },
        })
      : [];
    const estimateIds = [...new Set(orders.map((order) => order.estimateId))];

    await this.prisma.$transaction([
      invoiceIds.length
        ? this.prisma.invoice.updateMany({
            where: { id: { in: invoiceIds } },
            data: { archivedAt: null },
          })
        : this.prisma.invoice.updateMany({ where: { id: { in: [] } }, data: { archivedAt: null } }),
      orderIds.length
        ? this.prisma.order.updateMany({
            where: { id: { in: orderIds } },
            data: { archivedAt: null },
          })
        : this.prisma.order.updateMany({ where: { id: { in: [] } }, data: { archivedAt: null } }),
      estimateIds.length
        ? this.prisma.estimate.updateMany({
            where: { id: { in: estimateIds } },
            data: { archivedAt: null },
          })
        : this.prisma.estimate.updateMany({ where: { id: { in: [] } }, data: { archivedAt: null } }),
    ]);

    return { year, invoices: invoiceIds.length, orders: orderIds.length, estimates: estimateIds.length };
  }

  async exportData(params: {
    type: string;
    format?: string;
    from?: string;
    to?: string;
  }): Promise<{ filename: string; contentType: string; body: string }> {
    const type = params.type as ExportType;
    const format = (params.format ?? 'csv').toLowerCase() as ExportFormat;
    if (!['csv', 'json'].includes(format)) {
      throw new BadRequestException('Format invalide.');
    }
    if (!['estimates', 'orders', 'invoices', 'organizations', 'contacts'].includes(type)) {
      throw new BadRequestException('Type invalide.');
    }

    const createdAtFilter = this.buildDateFilter(params.from, params.to);

    if (type === 'organizations') {
      const organizations = await this.prisma.organization.findMany({
        where: createdAtFilter ? { createdAt: createdAtFilter } : undefined,
        orderBy: { createdAt: 'desc' },
      });
      const rows = organizations.map((org) => ({
        name: org.name,
        type: org.type ?? '',
        notes: org.notes ?? '',
        addressLine1: org.addressLine1 ?? '',
        addressLine2: org.addressLine2 ?? '',
        postalCode: org.postalCode ?? '',
        city: org.city ?? '',
        country: org.country ?? '',
        siret: org.siret ?? '',
        vatNumber: org.vatNumber ?? '',
        createdAt: org.createdAt.toISOString(),
      }));
      return this.serializeExport(type, format, rows, [
        'name',
        'type',
        'notes',
        'addressLine1',
        'addressLine2',
        'postalCode',
        'city',
        'country',
        'siret',
        'vatNumber',
        'createdAt',
      ]);
    }

    if (type === 'contacts') {
      const contacts = await this.prisma.contact.findMany({
        where: createdAtFilter ? { createdAt: createdAtFilter } : undefined,
        include: { organization: true },
        orderBy: { createdAt: 'desc' },
      });
      const rows = contacts.map((contact) => ({
        organization: contact.organization.name,
        firstName: contact.firstName,
        lastName: contact.lastName,
        email: contact.email ?? '',
        phone: contact.phone ?? '',
        position: contact.position ?? '',
        createdAt: contact.createdAt.toISOString(),
      }));
      return this.serializeExport(type, format, rows, [
        'organization',
        'firstName',
        'lastName',
        'email',
        'phone',
        'position',
        'createdAt',
      ]);
    }

    if (type === 'estimates') {
      const estimates = await this.prisma.estimate.findMany({
        where: createdAtFilter ? { createdAt: createdAtFilter } : undefined,
        include: { organization: true },
        orderBy: { createdAt: 'desc' },
      });
      const rows = estimates.map((estimate) => ({
        reference: estimate.reference,
        organization: estimate.organization.name,
        status: estimate.status,
        totalHT: estimate.totalHT.toNumber(),
        totalTTC: estimate.totalTTC.toNumber(),
        createdAt: estimate.createdAt.toISOString(),
      }));
      return this.serializeExport(type, format, rows, [
        'reference',
        'organization',
        'status',
        'totalHT',
        'totalTTC',
        'createdAt',
      ]);
    }

    if (type === 'orders') {
      const orders = await this.prisma.order.findMany({
        where: createdAtFilter ? { createdAt: createdAtFilter } : undefined,
        include: { estimate: { include: { organization: true } } },
        orderBy: { createdAt: 'desc' },
      });
      const rows = orders.map((order) => ({
        reference: order.reference,
        organization: order.estimate.organization.name,
        status: order.status,
        totalHT: order.totalHT.toNumber(),
        totalTTC: order.totalTTC.toNumber(),
        createdAt: order.createdAt.toISOString(),
      }));
      return this.serializeExport(type, format, rows, [
        'reference',
        'organization',
        'status',
        'totalHT',
        'totalTTC',
        'createdAt',
      ]);
    }

    const invoices = await this.prisma.invoice.findMany({
      where: createdAtFilter ? { createdAt: createdAtFilter } : undefined,
      include: { order: { include: { estimate: { include: { organization: true } } } } },
      orderBy: { createdAt: 'desc' },
    });
    const rows = invoices.map((invoice) => ({
      reference: invoice.reference,
      organization: invoice.order.estimate.organization.name,
      status: invoice.status,
      amountHT: invoice.amountHT.toNumber(),
      amountTTC: invoice.amountTTC.toNumber(),
      createdAt: invoice.createdAt.toISOString(),
    }));
    return this.serializeExport(type, format, rows, [
      'reference',
      'organization',
      'status',
      'amountHT',
      'amountTTC',
      'createdAt',
    ]);
  }

  private buildDateFilter(from?: string, to?: string): Prisma.DateTimeFilter | undefined {
    const start = from ? new Date(from) : null;
    const end = to ? new Date(to) : null;
    const startDate = start && !Number.isNaN(start.getTime()) ? start : null;
    const endDate = end && !Number.isNaN(end.getTime()) ? end : null;
    if (!startDate && !endDate) {
      return undefined;
    }
    if (startDate) {
      startDate.setHours(0, 0, 0, 0);
    }
    if (endDate) {
      endDate.setHours(23, 59, 59, 999);
    }
    return {
      ...(startDate ? { gte: startDate } : {}),
      ...(endDate ? { lte: endDate } : {}),
    };
  }

  private serializeExport(
    type: ExportType,
    format: ExportFormat,
    rows: Record<string, unknown>[],
    headers: string[],
  ): { filename: string; contentType: string; body: string } {
    const dateStamp = new Date().toISOString().slice(0, 10);
    if (format === 'json') {
      return {
        filename: `export-${type}-${dateStamp}.json`,
        contentType: 'application/json',
        body: JSON.stringify(rows, null, 2),
      };
    }
    const csv = this.toCsv(rows, headers);
    return {
      filename: `export-${type}-${dateStamp}.csv`,
      contentType: 'text/csv',
      body: csv,
    };
  }

  private toCsv(rows: Record<string, unknown>[], headers: string[]): string {
    const escapeValue = (value: unknown) => {
      const text = value === null || value === undefined ? '' : String(value);
      return `"${text.replace(/"/g, '""')}"`;
    };
    const headerRow = headers.join(';');
    const bodyRows = rows.map((row) =>
      headers.map((header) => escapeValue(row[header])).join(';'),
    );
    return [headerRow, ...bodyRows].join('\n');
  }

  private getYearRange(year: number): { start: Date; end: Date } {
    if (!Number.isInteger(year) || year < 2000 || year > 2100) {
      throw new BadRequestException('Annee invalide.');
    }
    const start = new Date(year, 0, 1, 0, 0, 0, 0);
    const end = new Date(year + 1, 0, 1, 0, 0, 0, 0);
    return { start, end };
  }

  private toEntity(settings: {
    id: string;
    legalName: string | null;
    addressLine1: string | null;
    addressLine2: string | null;
    postalCode: string | null;
    city: string | null;
    country: string | null;
    siret: string | null;
    vatNumber: string | null;
    email: string | null;
    phone: string | null;
    legalNotice: string | null;
    logoDataUrl: string | null;
    footerDataUrl: string | null;
    logoWidthMm: number | null;
    footerHeightMm: number | null;
    createdAt: Date;
    updatedAt: Date;
  }): CompanySettingsEntity {
    return {
      id: settings.id,
      legalName: settings.legalName ?? undefined,
      addressLine1: settings.addressLine1 ?? undefined,
      addressLine2: settings.addressLine2 ?? undefined,
      postalCode: settings.postalCode ?? undefined,
      city: settings.city ?? undefined,
      country: settings.country ?? undefined,
      siret: settings.siret ?? undefined,
      vatNumber: settings.vatNumber ?? undefined,
      email: settings.email ?? undefined,
      phone: settings.phone ?? undefined,
      legalNotice: settings.legalNotice ?? undefined,
      logoDataUrl: settings.logoDataUrl ?? undefined,
      footerDataUrl: settings.footerDataUrl ?? undefined,
      logoWidthMm: settings.logoWidthMm ?? null,
      footerHeightMm: settings.footerHeightMm ?? null,
      createdAt: settings.createdAt.toISOString(),
      updatedAt: settings.updatedAt.toISOString(),
    };
  }
}
