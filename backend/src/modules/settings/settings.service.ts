import { BadRequestException, Injectable } from '@nestjs/common';
import { InvoiceKind, InvoiceStatus, Organization, Prisma } from '@prisma/client';

import { PrismaService } from '../../common/prisma/prisma.service';
import { StatsService } from '../stats/stats.service';
import { UpdateCompanySettingsDto } from './dto/update-company-settings.dto';

type ExportFormat = 'csv' | 'json';
type ExportType = 'estimates' | 'orders' | 'invoices' | 'organizations' | 'contacts';
type ImportFormat = 'csv' | 'json';
type ImportType = 'organizations' | 'contacts';
type ImportAction = 'create' | 'update' | 'skip' | 'error';

export interface ImportPreviewRow {
  index: number;
  action: ImportAction;
  message?: string;
  data: Record<string, string>;
}

export interface ImportPreviewResult {
  type: ImportType;
  total: number;
  creates: number;
  updates: number;
  skips: number;
  errors: number;
  rows: ImportPreviewRow[];
}

export interface ImportResult {
  type: ImportType;
  total: number;
  creates: number;
  updates: number;
  skips: number;
  errors: number;
}

interface ImportPlanRow extends ImportPreviewRow {
  matchId?: string;
  payload?:
    | Prisma.OrganizationCreateInput
    | Prisma.OrganizationUpdateInput
    | Prisma.ContactCreateInput
    | Prisma.ContactUpdateInput;
}

interface ImportPlan extends ImportPreviewResult {
  rows: ImportPlanRow[];
}

interface OrganizationImportRow {
  name: string;
  type: string;
  notes: string;
  addressLine1: string;
  addressLine2: string;
  postalCode: string;
  city: string;
  country: string;
  siret: string;
  vatNumber: string;
}

interface ContactImportRow {
  organizationId?: string;
  organizationName: string;
  organizationSiret: string;
  organizationAddressLine1: string;
  organizationPostalCode: string;
  organizationCity: string;
  firstName: string;
  lastName: string;
  email: string;
  phone: string;
  position: string;
}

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
  estimateFollowUpDays: number;
  invoiceRemindDays: number;
  chargesDate?: string;
  chargesAmount?: number | null;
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
  constructor(
    private readonly prisma: PrismaService,
    private readonly stats: StatsService,
  ) {}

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
    await this.stats.snapshotYear(year);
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

  async previewImport(params: {
    type: string;
    format?: string;
    content: string;
  }): Promise<ImportPreviewResult> {
    const type = params.type as ImportType;
    if (!['organizations', 'contacts'].includes(type)) {
      throw new BadRequestException('Type invalide.');
    }
    const { rows } = this.parseImportFile(params.content, params.format);
    const plan = await this.buildImportPlan(type, rows);
    return {
      ...plan,
      rows: plan.rows.map(({ matchId, payload, ...row }) => row),
    };
  }

  async importData(params: {
    type: string;
    format?: string;
    content: string;
  }): Promise<ImportResult> {
    const type = params.type as ImportType;
    if (!['organizations', 'contacts'].includes(type)) {
      throw new BadRequestException('Type invalide.');
    }
    const { rows } = this.parseImportFile(params.content, params.format);
    const plan = await this.buildImportPlan(type, rows);

    for (const item of plan.rows) {
      if (item.action !== 'create' && item.action !== 'update') {
        continue;
      }
      if (!item.payload) {
        continue;
      }
      if (type === 'organizations') {
        if (item.action === 'create') {
          await this.prisma.organization.create({
            data: item.payload as Prisma.OrganizationCreateInput,
          });
        } else if (item.action === 'update' && item.matchId) {
          await this.prisma.organization.update({
            where: { id: item.matchId },
            data: item.payload as Prisma.OrganizationUpdateInput,
          });
        }
        continue;
      }
      if (item.action === 'create') {
        await this.prisma.contact.create({
          data: item.payload as Prisma.ContactCreateInput,
        });
      } else if (item.action === 'update' && item.matchId) {
        await this.prisma.contact.update({
          where: { id: item.matchId },
          data: item.payload as Prisma.ContactUpdateInput,
        });
      }
    }

    return {
      type: plan.type,
      total: plan.total,
      creates: plan.creates,
      updates: plan.updates,
      skips: plan.skips,
      errors: plan.errors,
    };
  }

  async exportData(params: {
    type: string;
    format?: string;
    from?: string;
    to?: string;
    includeContacts?: string;
    mode?: string;
  }): Promise<{ filename: string; contentType: string; body: string }> {
    const type = params.type as ExportType;
    const format = (params.format ?? 'csv').toLowerCase() as ExportFormat;
    const includeContacts = params.includeContacts === 'true' || params.includeContacts === '1';
    const mode = (params.mode ?? '').toLowerCase();
    if (!['csv', 'json'].includes(format)) {
      throw new BadRequestException('Format invalide.');
    }
    if (!['estimates', 'orders', 'invoices', 'organizations', 'contacts'].includes(type)) {
      throw new BadRequestException('Type invalide.');
    }

    const createdAtFilter = this.buildDateFilter(params.from, params.to);

    if (type === 'organizations') {
      if (format === 'json' && includeContacts) {
        const organizations = await this.prisma.organization.findMany({
          where: createdAtFilter ? { createdAt: createdAtFilter } : undefined,
          include: { contacts: true },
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
          contacts: org.contacts.map((contact) => ({
            firstName: contact.firstName,
            lastName: contact.lastName,
            email: contact.email ?? '',
            phone: contact.phone ?? '',
            position: contact.position ?? '',
            createdAt: contact.createdAt.toISOString(),
          })),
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

    if (mode === 'accounting' && format === 'csv') {
      return this.exportInvoicesAccounting();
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

  private async exportInvoicesAccounting(): Promise<{ filename: string; contentType: string; body: string }> {
    const invoices = await this.prisma.invoice.findMany({
      where: {
        archivedAt: null,
        status: { in: [InvoiceStatus.SENT, InvoiceStatus.PAID, InvoiceStatus.REMIND] },
      },
      include: { order: { include: { estimate: { include: { organization: true } } } } },
      orderBy: [{ legalYear: 'desc' }, { legalIndex: 'desc' }, { createdAt: 'desc' }],
    });

    const headers = [
      'Num legal',
      'Ref interne',
      'Mission',
      'Organisation',
      'Objet',
      'Date sent',
      'Statut',
      'Type',
      'HT',
      'TVA',
      'TTC',
    ];

    const rows = invoices.map((invoice) => {
      const estimate = invoice.order?.estimate;
      const organizationName = estimate?.organization?.name ?? '';
      const missionReference = estimate?.reference ?? '';
      const missionTitle = estimate?.title ?? '';
      const dateSent = this.formatDateFr(invoice.sentAt ?? invoice.issueDate ?? invoice.createdAt);
      const amountHT = this.formatCsvAmount(this.signAmount(invoice.amountHT.toNumber(), invoice.kind));
      const amountTTC = this.formatCsvAmount(this.signAmount(invoice.amountTTC.toNumber(), invoice.kind));
      const amountVat = this.formatCsvAmount(
        this.signAmount(invoice.amountTTC.toNumber() - invoice.amountHT.toNumber(), invoice.kind),
      );

      return {
        'Num legal': invoice.legalNumber ?? '',
        'Ref interne': invoice.reference,
        Mission: missionReference,
        Organisation: organizationName,
        Objet: missionTitle,
        'Date sent': dateSent,
        Statut: this.formatInvoiceStatus(invoice.status),
        Type: this.formatInvoiceKind(invoice.kind),
        HT: amountHT,
        TVA: amountVat,
        TTC: amountTTC,
      };
    });

    const dateStamp = new Date().toISOString().slice(0, 10);
    return {
      filename: `export-factures-compta-${dateStamp}.csv`,
      contentType: 'text/csv',
      body: this.toCsv(rows, headers),
    };
  }

  private async buildImportPlan(type: ImportType, rows: Record<string, unknown>[]): Promise<ImportPlan> {
    if (type === 'organizations') {
      return this.buildOrganizationPlan(rows);
    }
    return this.buildContactPlan(rows);
  }

  private async buildOrganizationPlan(rows: Record<string, unknown>[]): Promise<ImportPlan> {
    const organizations = await this.prisma.organization.findMany();
    const orgBySiret = new Map<string, typeof organizations>();
    const orgByNameAddress = new Map<string, typeof organizations>();
    const orgByName = new Map<string, typeof organizations>();

    const addToMap = (map: Map<string, typeof organizations>, key: string, org: (typeof organizations)[number]) => {
      if (!key) {
        return;
      }
      const list = map.get(key) ?? [];
      list.push(org);
      map.set(key, list);
    };

    for (const org of organizations) {
      const siretKey = normalizeSiret(org.siret);
      const nameKey = normalizeKey(org.name);
      const addressKey = buildNameAddressKey(org.name, org.addressLine1, org.postalCode);
      if (siretKey) {
        addToMap(orgBySiret, siretKey, org);
      }
      if (addressKey) {
        addToMap(orgByNameAddress, addressKey, org);
      }
      if (nameKey) {
        addToMap(orgByName, nameKey, org);
      }
    }

    const planRows: ImportPlanRow[] = rows.map((row, index) => {
      const normalized = this.normalizeOrganizationRow(row);
      const data: Record<string, string> = {
        name: normalized.name,
        siret: normalized.siret,
        city: normalized.city,
        postalCode: normalized.postalCode,
      };

      if (!normalized.name) {
        return {
          index: index + 1,
          action: 'error',
          message: 'Nom manquant.',
          data,
        };
      }

      const siretKey = normalizeSiret(normalized.siret);
      const addressKey = buildNameAddressKey(normalized.name, normalized.addressLine1, normalized.postalCode);
      const matchBySiret = siretKey ? orgBySiret.get(siretKey) ?? [] : [];
      const matchByAddress = addressKey ? orgByNameAddress.get(addressKey) ?? [] : [];
      let match: (typeof organizations)[number] | undefined;

      if (matchBySiret.length > 1) {
        return {
          index: index + 1,
          action: 'error',
          message: 'SIRET duplique, organisation ambigue.',
          data,
        };
      }
      if (matchBySiret.length === 1) {
        match = matchBySiret[0];
      }

      if (!match && matchByAddress.length > 1) {
        return {
          index: index + 1,
          action: 'error',
          message: 'Nom + adresse ambigus.',
          data,
        };
      }
      if (!match && matchByAddress.length === 1) {
        match = matchByAddress[0];
      }

      const payload = this.buildOrganizationPayload(normalized);
      if (!payload.name) {
        return {
          index: index + 1,
          action: 'error',
          message: 'Nom invalide.',
          data,
        };
      }

      return {
        index: index + 1,
        action: match ? 'update' : 'create',
        message: match ? `Organisation trouvee: ${match.name}` : 'Nouvelle organisation.',
        data,
        matchId: match?.id,
        payload,
      };
    });

    return summarizeImportPlan('organizations', planRows);
  }

  private async buildContactPlan(rows: Record<string, unknown>[]): Promise<ImportPlan> {
    const organizations = await this.prisma.organization.findMany();
    const contacts = await this.prisma.contact.findMany();

    const orgBySiret = new Map<string, typeof organizations>();
    const orgByNameAddress = new Map<string, typeof organizations>();
    const orgByName = new Map<string, typeof organizations>();
    const contactByEmail = new Map<string, (typeof contacts)[number]>();
    const contactByName = new Map<string, (typeof contacts)[number]>();

    const addOrg = (map: Map<string, typeof organizations>, key: string, org: (typeof organizations)[number]) => {
      if (!key) {
        return;
      }
      const list = map.get(key) ?? [];
      list.push(org);
      map.set(key, list);
    };

    for (const org of organizations) {
      const siretKey = normalizeSiret(org.siret);
      const nameKey = normalizeKey(org.name);
      const addressKey = buildNameAddressKey(org.name, org.addressLine1, org.postalCode);
      if (siretKey) {
        addOrg(orgBySiret, siretKey, org);
      }
      if (addressKey) {
        addOrg(orgByNameAddress, addressKey, org);
      }
      if (nameKey) {
        addOrg(orgByName, nameKey, org);
      }
    }

    for (const contact of contacts) {
      const emailKey = contact.email ? buildContactEmailKey(contact.organizationId, contact.email) : '';
      const nameKey = buildContactNameKey(contact.organizationId, contact.firstName, contact.lastName);
      if (emailKey) {
        contactByEmail.set(emailKey, contact);
      }
      if (nameKey) {
        contactByName.set(nameKey, contact);
      }
    }

    const planRows: ImportPlanRow[] = rows.map((row, index) => {
      const normalized = this.normalizeContactRow(row);
      const data: Record<string, string> = {
        organization: normalized.organizationName,
        firstName: normalized.firstName,
        lastName: normalized.lastName,
        email: normalized.email,
      };

      const orgMatch = resolveOrganizationMatch(normalized, orgBySiret, orgByNameAddress, orgByName);
      if (!orgMatch.organization) {
        return {
          index: index + 1,
          action: 'error',
          message: orgMatch.message ?? 'Organisation introuvable.',
          data,
        };
      }

      normalized.organizationId = orgMatch.organization.id;
      normalized.organizationName = orgMatch.organization.name;

      if (!normalized.email && (!normalized.firstName || !normalized.lastName)) {
        return {
          index: index + 1,
          action: 'error',
          message: 'Email ou nom/prenom requis.',
          data: { ...data, organization: orgMatch.organization.name },
        };
      }

      const emailKey = normalized.email
        ? buildContactEmailKey(normalized.organizationId, normalized.email)
        : '';
      const nameKey = buildContactNameKey(normalized.organizationId, normalized.firstName, normalized.lastName);
      const existing = emailKey ? contactByEmail.get(emailKey) : contactByName.get(nameKey);

      const payload = this.buildContactPayload(normalized);

      if (existing) {
        return {
          index: index + 1,
          action: 'update',
          message: `Contact trouve: ${existing.firstName} ${existing.lastName}`,
          data: { ...data, organization: orgMatch.organization.name },
          matchId: existing.id,
          payload,
        };
      }

      if (!normalized.firstName || !normalized.lastName) {
        return {
          index: index + 1,
          action: 'error',
          message: 'Prenom et nom requis pour creer.',
          data: { ...data, organization: orgMatch.organization.name },
        };
      }

      return {
        index: index + 1,
        action: 'create',
        message: 'Nouveau contact.',
        data: { ...data, organization: orgMatch.organization.name },
        payload,
      };
    });

    return summarizeImportPlan('contacts', planRows);
  }

  private parseImportFile(
    content: string,
    format?: string,
  ): { format: ImportFormat; rows: Record<string, unknown>[] } {
    const trimmed = content.replace(/^\uFEFF/, '').trim();
    if (!trimmed) {
      throw new BadRequestException('Fichier vide.');
    }
    const rawFormat = (format ?? '').toLowerCase();
    let resolvedFormat: ImportFormat =
      rawFormat === 'csv' || rawFormat === 'json'
        ? (rawFormat as ImportFormat)
        : trimmed.startsWith('[') || trimmed.startsWith('{')
          ? 'json'
          : 'csv';

    if (resolvedFormat === 'json') {
      let parsed: unknown;
      try {
        parsed = JSON.parse(trimmed);
      } catch {
        throw new BadRequestException('JSON invalide.');
      }
      if (Array.isArray(parsed)) {
        return { format: 'json', rows: parsed as Record<string, unknown>[] };
      }
      if (parsed && typeof parsed === 'object') {
        const obj = parsed as { rows?: unknown; items?: unknown };
        if (Array.isArray(obj.rows)) {
          return { format: 'json', rows: obj.rows as Record<string, unknown>[] };
        }
        if (Array.isArray(obj.items)) {
          return { format: 'json', rows: obj.items as Record<string, unknown>[] };
        }
      }
      throw new BadRequestException('JSON invalide: tableau attendu.');
    }

    return { format: 'csv', rows: parseCsv(trimmed) };
  }

  private normalizeOrganizationRow(row: Record<string, unknown>): OrganizationImportRow {
    const normalized = normalizeRowKeys(row);
    return {
      name: pickField(normalized, ['name', 'nom', 'organisation', 'societe', 'company', 'raisonsociale']),
      type: pickField(normalized, ['type']),
      notes: pickField(normalized, ['notes', 'note', 'commentaire']),
      addressLine1: pickField(normalized, ['addressline1', 'adresse', 'adresse1', 'address']),
      addressLine2: pickField(normalized, ['addressline2', 'adresse2', 'adressesuite']),
      postalCode: pickField(normalized, ['postalcode', 'codepostal', 'cp', 'zipcode']),
      city: pickField(normalized, ['city', 'ville']),
      country: pickField(normalized, ['country', 'pays']),
      siret: pickField(normalized, ['siret']),
      vatNumber: pickField(normalized, ['tvaintracom', 'tva', 'vat', 'vatnumber']),
    };
  }

  private buildOrganizationPayload(payload: OrganizationImportRow): Prisma.OrganizationCreateInput {
    return stripEmptyValues({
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
    });
  }

  private normalizeContactRow(row: Record<string, unknown>): ContactImportRow {
    const normalized = normalizeRowKeys(row);
    return {
      organizationName: pickField(normalized, [
        'organisation',
        'organization',
        'organisationnom',
        'organizationname',
        'societe',
        'client',
        'company',
      ]),
      organizationSiret: pickField(normalized, ['organizationsiret', 'siret']),
      organizationAddressLine1: pickField(normalized, [
        'organisationadresse',
        'organizationaddress',
        'organizationaddressline1',
        'organisationadresse1',
        'adresseorganisation',
      ]),
      organizationPostalCode: pickField(normalized, ['organisationcodepostal', 'organizationpostalcode', 'codepostalorg']),
      organizationCity: pickField(normalized, ['organisationville', 'organizationcity', 'villeorg']),
      firstName: pickField(normalized, ['firstname', 'prenom', 'first']),
      lastName: pickField(normalized, ['lastname', 'nom', 'last']),
      email: pickField(normalized, ['email', 'mail']),
      phone: pickField(normalized, ['telephone', 'tel', 'phone', 'mobile']),
      position: pickField(normalized, ['poste', 'position', 'fonction', 'role']),
    };
  }

  private buildContactPayload(payload: ContactImportRow): Prisma.ContactCreateInput | Prisma.ContactUpdateInput {
    const base = stripEmptyValues({
      firstName: payload.firstName,
      lastName: payload.lastName,
      email: payload.email,
      phone: payload.phone,
      position: payload.position,
    });
    if (!payload.organizationId) {
      return base;
    }
    return {
      ...base,
      organization: { connect: { id: payload.organizationId } },
    };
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

  private formatDateFr(value?: Date | string | null): string {
    if (!value) {
      return '';
    }
    const date = value instanceof Date ? value : new Date(value);
    if (Number.isNaN(date.getTime())) {
      return '';
    }
    const day = String(date.getDate()).padStart(2, '0');
    const month = String(date.getMonth() + 1).padStart(2, '0');
    const year = date.getFullYear();
    return `${day}/${month}/${year}`;
  }

  private formatCsvAmount(value: number): string {
    if (!Number.isFinite(value)) {
      return '0,00';
    }
    return value.toFixed(2).replace('.', ',');
  }

  private formatInvoiceStatus(status: InvoiceStatus): string {
    switch (status) {
      case InvoiceStatus.SENT:
        return 'Envoyee';
      case InvoiceStatus.PAID:
        return 'Payee';
      case InvoiceStatus.REMIND:
        return 'Relance';
      default:
        return status;
    }
  }

  private formatInvoiceKind(kind?: InvoiceKind | null): string {
    switch (kind ?? InvoiceKind.STANDARD) {
      case InvoiceKind.SITUATION:
        return 'Situation';
      case InvoiceKind.SOLDE:
        return 'Solde';
      case InvoiceKind.CREDIT_NOTE:
        return 'Avoir';
      default:
        return 'Facture';
    }
  }

  private signAmount(value: number, kind?: InvoiceKind | null): number {
    if ((kind ?? InvoiceKind.STANDARD) !== InvoiceKind.CREDIT_NOTE) {
      return value;
    }
    return -Math.abs(value);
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
    estimateFollowUpDays: number | null;
    invoiceRemindDays: number | null;
    chargesDate: Date | null;
    chargesAmount: Prisma.Decimal | null;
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
      estimateFollowUpDays: settings.estimateFollowUpDays ?? 15,
      invoiceRemindDays: settings.invoiceRemindDays ?? 30,
      chargesDate: settings.chargesDate ? settings.chargesDate.toISOString() : undefined,
      chargesAmount: settings.chargesAmount === null ? null : Number(settings.chargesAmount),
      createdAt: settings.createdAt.toISOString(),
      updatedAt: settings.updatedAt.toISOString(),
    };
  }
}

const summarizeImportPlan = (type: ImportType, rows: ImportPlanRow[]): ImportPlan => {
  let creates = 0;
  let updates = 0;
  let skips = 0;
  let errors = 0;
  for (const row of rows) {
    if (row.action === 'create') {
      creates += 1;
    } else if (row.action === 'update') {
      updates += 1;
    } else if (row.action === 'skip') {
      skips += 1;
    } else if (row.action === 'error') {
      errors += 1;
    }
  }
  return {
    type,
    total: rows.length,
    creates,
    updates,
    skips,
    errors,
    rows,
  };
};

const normalizeKey = (value: string | null | undefined): string => {
  if (!value) {
    return '';
  }
  return value
    .toString()
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-z0-9]/g, '');
};

const normalizeSiret = (value: string | null | undefined): string =>
  normalizeKey(value).replace(/\s+/g, '');

const buildNameAddressKey = (
  name: string | null | undefined,
  addressLine1: string | null | undefined,
  postalCode: string | null | undefined,
): string => {
  const nameKey = normalizeKey(name);
  const addressKey = normalizeKey(addressLine1);
  const postalKey = normalizeKey(postalCode);
  if (!nameKey || !addressKey || !postalKey) {
    return '';
  }
  return `${nameKey}|${addressKey}|${postalKey}`;
};

const normalizeRowKeys = (row: Record<string, unknown>): Record<string, unknown> => {
  const result: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(row)) {
    const normalized = normalizeKey(key);
    if (normalized) {
      result[normalized] = value;
    }
  }
  return result;
};

const pickField = (row: Record<string, unknown>, keys: string[]): string => {
  for (const key of keys) {
    const value = row[key];
    if (value === undefined || value === null) {
      continue;
    }
    const text = String(value).trim();
    if (text) {
      return text;
    }
  }
  return '';
};

const stripEmptyValues = <T extends Record<string, string>>(values: T): T => {
  const result = {} as T;
  for (const [key, value] of Object.entries(values)) {
    const text = typeof value === 'string' ? value.trim() : value;
    if (text) {
      (result as Record<string, string>)[key] = text;
    }
  }
  return result;
};

const parseCsv = (content: string): Record<string, unknown>[] => {
  const lines = content.split(/\r?\n/).filter((line) => line.trim().length > 0);
  if (lines.length === 0) {
    return [];
  }
  const delimiter = detectDelimiter(lines[0]);
  const headers = parseCsvLine(lines[0], delimiter);
  return lines.slice(1).map((line) => {
    const values = parseCsvLine(line, delimiter);
    const row: Record<string, unknown> = {};
    headers.forEach((header, index) => {
      row[header] = values[index] ?? '';
    });
    return row;
  });
};

const detectDelimiter = (headerLine: string): string => {
  const semicolons = headerLine.split(';').length;
  const commas = headerLine.split(',').length;
  return semicolons >= commas ? ';' : ',';
};

const parseCsvLine = (line: string, delimiter: string): string[] => {
  const result: string[] = [];
  let current = '';
  let inQuotes = false;
  for (let i = 0; i < line.length; i += 1) {
    const char = line[i];
    if (char === '"') {
      const nextChar = line[i + 1];
      if (inQuotes && nextChar === '"') {
        current += '"';
        i += 1;
      } else {
        inQuotes = !inQuotes;
      }
      continue;
    }
    if (char === delimiter && !inQuotes) {
      result.push(current.trim());
      current = '';
      continue;
    }
    current += char;
  }
  result.push(current.trim());
  return result;
};

const buildContactEmailKey = (organizationId: string, email: string): string =>
  `${organizationId}|${normalizeKey(email)}`;

const buildContactNameKey = (organizationId: string, firstName: string, lastName: string): string => {
  if (!firstName || !lastName) {
    return '';
  }
  return `${organizationId}|${normalizeKey(firstName)}|${normalizeKey(lastName)}`;
};

const resolveOrganizationMatch = (
  row: ContactImportRow,
  orgBySiret: Map<string, Organization[]>,
  orgByNameAddress: Map<string, Organization[]>,
  orgByName: Map<string, Organization[]>,
): { organization?: Organization; message?: string } => {
  const siretKey = normalizeSiret(row.organizationSiret);
  if (siretKey) {
    const matches = orgBySiret.get(siretKey) ?? [];
    if (matches.length === 1) {
      return { organization: matches[0] };
    }
    if (matches.length > 1) {
      return { message: 'SIRET duplique, organisation ambigue.' };
    }
    return { message: 'Organisation introuvable (SIRET).' };
  }

  const addressKey = buildNameAddressKey(row.organizationName, row.organizationAddressLine1, row.organizationPostalCode);
  if (addressKey) {
    const matches = orgByNameAddress.get(addressKey) ?? [];
    if (matches.length === 1) {
      return { organization: matches[0] };
    }
    if (matches.length > 1) {
      return { message: 'Organisation ambigue (nom + adresse).' };
    }
  }

  const nameKey = normalizeKey(row.organizationName);
  if (!nameKey) {
    return { message: 'Organisation manquante.' };
  }
  const matches = orgByName.get(nameKey) ?? [];
  if (matches.length === 1) {
    return { organization: matches[0] };
  }
  if (matches.length > 1) {
    return { message: 'Organisation ambigue (nom).' };
  }
  return { message: 'Organisation introuvable.' };
};
