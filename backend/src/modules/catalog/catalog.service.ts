import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { CatalogItem, MeasurementUnit as PrismaMeasurementUnit, Prisma } from '@prisma/client';

import { PrismaService } from '../../common/prisma/prisma.service';
import { MeasurementUnit } from './catalog.types';
import { CreateCatalogItemDto } from './dto/create-catalog-item.dto';
import { UpdateCatalogItemDto } from './dto/update-catalog-item.dto';

export interface CatalogItemEntity {
  id: string;
  label: string;
  description?: string;
  unit: MeasurementUnit;
  unitPrice: number;
}

@Injectable()
export class CatalogService {
  constructor(private readonly prisma: PrismaService) {}

  async list(): Promise<CatalogItemEntity[]> {
    const items = await this.prisma.catalogItem.findMany({
      orderBy: { createdAt: 'desc' },
    });
    return items.map((item) => this.toEntity(item));
  }

  async get(id: string): Promise<CatalogItemEntity> {
    const item = await this.prisma.catalogItem.findUnique({ where: { id } });
    if (!item) {
      throw new NotFoundException('Article introuvable');
    }
    return this.toEntity(item);
  }

  async create(payload: CreateCatalogItemDto): Promise<CatalogItemEntity> {
    const label = payload.label.trim();
    const description = payload.description?.trim() || undefined;
    await this.ensureUnique(label, payload.unit);
    const item = await this.prisma.catalogItem.create({
      data: {
        label,
        description,
        unit: payload.unit as PrismaMeasurementUnit,
        unitPrice: payload.unitPrice,
      },
    });
    return this.toEntity(item);
  }

  async update(id: string, payload: UpdateCatalogItemDto): Promise<CatalogItemEntity> {
    const existing = await this.get(id);
    const nextLabel = payload.label ? payload.label.trim() : existing.label;
    const nextUnit = payload.unit ?? existing.unit;
    if (payload.label || payload.unit) {
      await this.ensureUnique(nextLabel, nextUnit, id);
    }
    const item = await this.prisma.catalogItem.update({
      where: { id },
      data: {
        ...payload,
        label: payload.label ? payload.label.trim() : undefined,
        description: payload.description ? payload.description.trim() : payload.description,
        unit: payload.unit ? (payload.unit as PrismaMeasurementUnit) : undefined,
      },
    });
    return this.toEntity(item);
  }

  async remove(id: string): Promise<CatalogItemEntity> {
    const existing = await this.get(id);
    try {
      await this.prisma.catalogItem.delete({ where: { id } });
    } catch (error) {
      if (error instanceof Prisma.PrismaClientKnownRequestError && error.code === 'P2003') {
        throw new BadRequestException('Impossible de supprimer: article utilise dans un devis');
      }
      throw error;
    }
    return existing;
  }

  private toEntity(item: CatalogItem): CatalogItemEntity {
    return {
      id: item.id,
      label: item.label,
      description: item.description ?? undefined,
      unit: item.unit as MeasurementUnit,
      unitPrice: item.unitPrice.toNumber(),
    };
  }

  private async ensureUnique(label: string, unit: MeasurementUnit, excludeId?: string): Promise<void> {
    const existing = await this.prisma.catalogItem.findFirst({
      where: {
        label,
        unit: unit as PrismaMeasurementUnit,
        ...(excludeId ? { id: { not: excludeId } } : {}),
      },
    });
    if (existing) {
      throw new BadRequestException('Article deja existant pour cette unite');
    }
  }
}
