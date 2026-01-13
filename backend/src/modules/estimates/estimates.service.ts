import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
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
import { PdfService } from '../../common/pdf/pdf.service';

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
  organizationId: string;
  status: EstimateStatus;
  currency: string;
  lines: EstimateLineEntity[];
  totalHT: number;
  totalTTC: number;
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
  label: string;
  unit: MeasurementUnit;
  unitPrice: number;
  quantity: number;
  total: number;
}

const TVA_RATE = 0.2;
const DEFAULT_LOGO_WIDTH_MM = 40;
const LOGO_SCALE = 1.6;
const DEFAULT_HEADER_HEIGHT_MM = 34;
const DEFAULT_FOOTER_HEIGHT_MM = 20;
const FOOTER_META_HEIGHT_MM = 8;

type EstimatePdfLine = EstimateLine & { catalogItem?: CatalogItem | null };
type EstimatePdfSource = Estimate & { lines: EstimatePdfLine[]; organization: Organization };

@Injectable()
export class EstimatesService {
  constructor(
    private readonly organizationsService: OrganizationsService,
    private readonly catalogService: CatalogService,
    private readonly prisma: PrismaService,
    private readonly pdfService: PdfService,
  ) {}

  async list(includeArchived = false): Promise<EstimateEntity[]> {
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

    const settings = await this.prisma.companySettings.findFirst();
    const orderedEstimate = { ...estimate, lines: this.orderLines(estimate.lines) };
    const html = this.buildEstimateHtml(orderedEstimate, settings);
    const buffer = await this.pdfService.renderHtml(html);
    const safeReference = estimate.reference.replace(/[^a-zA-Z0-9-_]+/g, '-');
    return {
      filename: `devis-${safeReference}.pdf`,
      buffer,
    };
  }

  async create(payload: CreateEstimateDto): Promise<EstimateEntity> {
    await this.organizationsService.findOne(payload.organizationId);
    const lines = await this.buildLines(payload.lines);
    const totals = this.computeTotals(lines);
    const reference = await this.generateReference();
    const versionPayload = { lines, totals } as unknown as Prisma.InputJsonValue;

    const estimate = await this.prisma.estimate.create({
      data: {
        organization: { connect: { id: payload.organizationId } },
        reference,
        title: payload.title,
        currency: payload.currency ?? 'EUR',
        status: payload.status ? (payload.status as PrismaEstimateStatus) : PrismaEstimateStatus.DRAFT,
        notes: payload.notes,
        totalHT: totals.ht,
        totalTTC: totals.ttc,
        validUntil: payload.validUntil ? new Date(payload.validUntil) : undefined,
        version: 1,
        lines: {
          create: lines.map((line, index) => ({
            catalogItemId: line.catalogItemId,
            label: line.label,
            unit: line.unit as PrismaMeasurementUnit,
            unitPrice: line.unitPrice,
            quantity: line.quantity,
            total: line.total,
            position: index + 1,
          })),
        },
        versions: {
          create: {
            version: 1,
            payload: versionPayload,
          },
        },
      },
      include: { lines: true, versions: true },
    });

    return this.toEntity(estimate);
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
    if (payload.title) {
      baseUpdate.title = payload.title;
    }
    if (payload.validUntil) {
      baseUpdate.validUntil = new Date(payload.validUntil);
    }
    if (payload.currency) {
      baseUpdate.currency = payload.currency;
    }
    if (payload.status) {
      baseUpdate.status = payload.status as PrismaEstimateStatus;
    }
    if (payload.notes !== undefined) {
      baseUpdate.notes = payload.notes;
    }

    if (payload.lines) {
      const lines = await this.buildLines(payload.lines);
      const totals = this.computeTotals(lines);
      const newVersion = existing.version + 1;
      const versionPayload = { lines, totals } as unknown as Prisma.InputJsonValue;

      await this.prisma.$transaction([
        this.prisma.estimate.update({
          where: { id },
          data: {
            ...baseUpdate,
            totalHT: totals.ht,
            totalTTC: totals.ttc,
            version: newVersion,
          },
        }),
        this.prisma.estimateLine.deleteMany({ where: { estimateId: id } }),
        this.prisma.estimateLine.createMany({
          data: lines.map((line, index) => ({
            estimateId: id,
            catalogItemId: line.catalogItemId,
            label: line.label,
            unit: line.unit as PrismaMeasurementUnit,
            unitPrice: line.unitPrice,
            quantity: line.quantity,
            total: line.total,
            position: index + 1,
          })),
        }),
        this.prisma.estimateVersion.create({
          data: {
            estimateId: id,
            version: newVersion,
            payload: versionPayload,
          },
        }),
      ]);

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

  private async buildLines(lines: EstimateLineDto[]): Promise<NormalizedLine[]> {
    return Promise.all(
      lines.map(async (line) => {
        let label = line.label;
        let unit = line.unit;
        let unitPrice = line.unitPrice;

        if (line.catalogItemId) {
          try {
            const catalogItem = await this.catalogService.get(line.catalogItemId);
            label = line.label ?? catalogItem.label;
            unit = line.unit ?? catalogItem.unit;
            unitPrice = line.unitPrice ?? catalogItem.unitPrice;
          } catch (error) {
            // fallback to provided values when catalog item is missing
          }
        }

        const total = unitPrice * line.quantity;
        return {
          catalogItemId: line.catalogItemId,
          label,
          unit,
          unitPrice,
          quantity: line.quantity,
          total,
        };
      }),
    );
  }

  private computeTotals(lines: NormalizedLine[]): { ht: number; ttc: number } {
    const ht = lines.reduce((acc, line) => acc + line.total, 0);
    return { ht, ttc: Math.round((ht * (1 + TVA_RATE)) * 100) / 100 };
  }

  private async generateReference(): Promise<string> {
    const count = await this.prisma.estimate.count();
    const sequence = count + 1;
    const year = new Date().getFullYear();
    return `DEV-${year}-${sequence.toString().padStart(4, '0')}`;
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
      organizationId: estimate.organizationId,
      status: estimate.status as EstimateStatus,
      currency: estimate.currency,
      lines: lines.map((line) => ({
        id: line.id,
        catalogItemId: line.catalogItemId ?? undefined,
        label: line.label,
        unit: line.unit as MeasurementUnit,
        unitPrice: line.unitPrice.toNumber(),
        quantity: line.quantity.toNumber(),
        total: line.total.toNumber(),
      })),
      totalHT: estimate.totalHT.toNumber(),
      totalTTC: estimate.totalTTC.toNumber(),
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

  private buildEstimateHtml(estimate: EstimatePdfSource, settings: CompanySettings | null): string {
    const currency = estimate.currency || 'EUR';
    const totalHT = estimate.totalHT.toNumber();
    const totalTTC = estimate.totalTTC.toNumber();
    const tvaAmount = Math.max(0, Math.round((totalTTC - totalHT) * 100) / 100);

    const logoWidth = (settings?.logoWidthMm ?? DEFAULT_LOGO_WIDTH_MM) * LOGO_SCALE;
    const headerHeight = DEFAULT_HEADER_HEIGHT_MM;
    const footerHeight = settings?.footerHeightMm ?? DEFAULT_FOOTER_HEIGHT_MM;

    const clientLines = buildClientLines(estimate.organization);
    const footerMetaLine = buildCompanyFooterLine(settings);
    const footerMetaHeight = footerMetaLine ? FOOTER_META_HEIGHT_MM : 0;
    const validUntil = estimate.validUntil ?? addDays(estimate.createdAt, 30);
    const subject = estimate.title?.trim() || 'Devis';

    const linesHtml = estimate.lines
      .map((line) => {
        const quantity = line.quantity.toNumber();
        const unitPrice = line.unitPrice.toNumber();
        const total = line.total.toNumber();
        const description = line.catalogItem?.description?.trim();
        const descriptionHtml = description
          ? `<div class="line-description">${escapeHtml(description)}</div>`
          : '';
        return `
          <tr>
            <td>
              <div class="line-label">${escapeHtml(line.label)}</div>
              ${descriptionHtml}
            </td>
            <td>${escapeHtml(line.unit)}</td>
            <td class="cell-right">${formatNumber(quantity)}</td>
            <td class="cell-right">${formatMoney(unitPrice, currency)}</td>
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

    const footerImageHtml = settings?.footerDataUrl
      ? `<div class="footer-image"><img src="${settings.footerDataUrl}" alt="Pied de page" /></div>`
      : '';
    const footerMetaHtml = footerMetaLine
      ? `<div class="footer-meta">${footerMetaLine}</div>`
      : '';
    const footerHtml = footerImageHtml || footerMetaHtml ? `${footerImageHtml}${footerMetaHtml}` : '';

    return `
<!DOCTYPE html>
<html lang="fr">
  <head>
    <meta charset="utf-8" />
    <title>Devis ${escapeHtml(estimate.reference)}</title>
    <style>
      @page { size: A4; margin: 0; }
      :root {
        --header-height: ${headerHeight}mm;
        --footer-height: ${footerHeight}mm;
        --footer-meta-height: ${footerMetaHeight}mm;
      }
      body {
        margin: 0;
        padding: calc(var(--header-height) + 6mm) 16mm calc(var(--footer-height) + var(--footer-meta-height) + 10mm);
        font-family: Arial, Helvetica, sans-serif;
        font-size: 12px;
        color: #0f172a;
      }
      .header {
        position: fixed;
        top: 0;
        left: 16mm;
        right: 16mm;
        height: var(--header-height);
        display: flex;
        justify-content: flex-start;
        gap: 8mm;
        padding-top: 6mm;
      }
      .logo {
        max-height: calc(var(--header-height) - 6mm);
        object-fit: contain;
      }
      .doc-meta {
        display: grid;
        grid-template-columns: 1.2fr 1fr;
        gap: 12mm;
        margin-bottom: 8mm;
      }
      .card {
        border: 1px solid #e2e8f0;
        border-radius: 6px;
        padding: 10px 12px;
        background: #f8fafc;
      }
      .card h4 {
        margin: 0 0 6px;
        font-size: 12px;
      }
      table {
        width: 100%;
        border-collapse: collapse;
        margin-top: 6mm;
      }
      th, td {
        border-bottom: 1px solid #e2e8f0;
        padding: 6px 4px;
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
      }
      .totals {
        margin-top: 6mm;
        width: 40%;
        margin-left: auto;
      }
      .totals td {
        border: none;
        padding: 4px 0;
      }
      .totals tr:last-child td {
        font-weight: 700;
        font-size: 13px;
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
      .footer-image {
        position: fixed;
        left: 0;
        right: 0;
        bottom: var(--footer-meta-height);
        height: var(--footer-height);
      }
      .footer-image img {
        width: 100%;
        height: 100%;
        object-fit: cover;
      }
      .footer-meta {
        position: fixed;
        left: 16mm;
        right: 16mm;
        bottom: 2mm;
        height: var(--footer-meta-height);
        font-size: 10px;
        text-align: center;
        color: #475569;
      }
      tr { page-break-inside: avoid; }
    </style>
  </head>
  <body>
    <div class="header">
      <div>${logoHtml}</div>
    </div>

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
          <th>Unite</th>
          <th class="cell-right">Quantite</th>
          <th class="cell-right">PU</th>
          <th class="cell-right">Total</th>
        </tr>
      </thead>
      <tbody>
        ${linesHtml}
      </tbody>
    </table>

    <table class="totals">
      <tbody>
        <tr>
          <td>Total HT</td>
          <td class="cell-right">${formatMoney(totalHT, currency)}</td>
        </tr>
        <tr>
          <td>TVA (20%)</td>
          <td class="cell-right">${formatMoney(tvaAmount, currency)}</td>
        </tr>
        <tr>
          <td>Total TTC</td>
          <td class="cell-right">${formatMoney(totalTTC, currency)}</td>
        </tr>
      </tbody>
    </table>

    ${notesHtml}
    ${footerHtml}
  </body>
</html>
    `;
  }
}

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
