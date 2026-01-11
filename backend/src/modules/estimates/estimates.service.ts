import { ConflictException, Injectable, NotFoundException } from '@nestjs/common';
import {
  Estimate,
  EstimateLine,
  EstimateVersion,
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

@Injectable()
export class EstimatesService {
  constructor(
    private readonly organizationsService: OrganizationsService,
    private readonly catalogService: CatalogService,
    private readonly prisma: PrismaService,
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
        totalHT: totals.ht,
        totalTTC: totals.ttc,
        validUntil: payload.validUntil ? new Date(payload.validUntil) : undefined,
        version: 1,
        lines: {
          create: lines.map((line) => ({
            catalogItemId: line.catalogItemId,
            label: line.label,
            unit: line.unit as PrismaMeasurementUnit,
            unitPrice: line.unitPrice,
            quantity: line.quantity,
            total: line.total,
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
          data: lines.map((line) => ({
            estimateId: id,
            catalogItemId: line.catalogItemId,
            label: line.label,
            unit: line.unit as PrismaMeasurementUnit,
            unitPrice: line.unitPrice,
            quantity: line.quantity,
            total: line.total,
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
    const lines = estimate.lines ?? [];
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
}
