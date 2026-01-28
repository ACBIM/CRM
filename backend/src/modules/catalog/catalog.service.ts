import { BadRequestException, Injectable, NotFoundException } from '@nestjs/common';
import { CatalogCategory, CatalogItem, MeasurementUnit as PrismaMeasurementUnit, Prisma } from '@prisma/client';

import { PrismaService } from '../../common/prisma/prisma.service';
import { MeasurementUnit } from './catalog.types';
import { CreateCatalogItemDto } from './dto/create-catalog-item.dto';
import { UpdateCatalogItemDto } from './dto/update-catalog-item.dto';

export interface CatalogItemEntity {
  id: string;
  label: string;
  categoryId?: string;
  description?: string;
  unit: MeasurementUnit;
  unitPrice: number;
  hidePrice: boolean;
  starRating: number;
}

export interface CatalogCategoryEntity {
  id: string;
  name: string;
}

@Injectable()
export class CatalogService {
  constructor(private readonly prisma: PrismaService) {}

  async listCategories(): Promise<CatalogCategoryEntity[]> {
    const categories = await this.prisma.catalogCategory.findMany({
      orderBy: { name: 'asc' },
    });
    return categories.map((category) => this.toCategoryEntity(category));
  }

  async createCategory(payload: { name: string }): Promise<CatalogCategoryEntity> {
    const name = payload.name.trim();
    if (!name) {
      throw new BadRequestException('Nom de super categorie invalide');
    }
    await this.ensureUniqueCategoryName(name);
    const category = await this.prisma.catalogCategory.create({ data: { name } });
    return this.toCategoryEntity(category);
  }

  async updateCategory(id: string, payload: { name?: string }): Promise<CatalogCategoryEntity> {
    const existing = await this.prisma.catalogCategory.findUnique({ where: { id } });
    if (!existing) {
      throw new NotFoundException('Super categorie introuvable');
    }
    const nextName = payload.name ? payload.name.trim() : existing.name;
    if (!nextName) {
      throw new BadRequestException('Nom de super categorie invalide');
    }
    if (payload.name) {
      await this.ensureUniqueCategoryName(nextName, id);
    }
    const category = await this.prisma.catalogCategory.update({
      where: { id },
      data: { name: nextName },
    });
    return this.toCategoryEntity(category);
  }

  async list(filters?: { categoryId?: string; query?: string }): Promise<CatalogItemEntity[]> {
    const trimmedQuery = filters?.query?.trim();
    const query = trimmedQuery ? trimmedQuery : undefined;
    const items = await this.prisma.catalogItem.findMany({
      where: {
        ...(filters?.categoryId ? { categoryId: filters.categoryId } : {}),
        ...(query
          ? {
              OR: [
                { label: { contains: query, mode: 'insensitive' } },
                { description: { contains: query, mode: 'insensitive' } },
              ],
            }
          : {}),
      },
      orderBy: [{ starRating: 'desc' }, { createdAt: 'desc' }],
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
    const categoryId = payload.categoryId.trim();
    if (!categoryId) {
      throw new BadRequestException('Super categorie requise');
    }
    const hidePrice = Boolean(payload.hidePrice);
    const unitPrice = payload.unitPrice;
    if (!hidePrice && (unitPrice === undefined || unitPrice === null)) {
      throw new BadRequestException('Tarif requis si article facture.');
    }
    await this.ensureUniqueLabel(label);
    await this.ensureCategoryExists(categoryId);
    const item = await this.prisma.catalogItem.create({
      data: {
        label,
        description,
        categoryId,
        unit: payload.unit as PrismaMeasurementUnit,
        unitPrice: hidePrice ? 0 : (unitPrice ?? 0),
        hidePrice,
        starRating:
          typeof payload.starRating === 'number' && Number.isFinite(payload.starRating)
            ? Math.min(Math.max(Math.round(payload.starRating), 0), 5)
            : 0,
      },
    });
    return this.toEntity(item);
  }

  async update(id: string, payload: UpdateCatalogItemDto): Promise<CatalogItemEntity> {
    const existing = await this.get(id);
    const nextLabel = payload.label ? payload.label.trim() : existing.label;
    const nextCategoryId = payload.categoryId ? payload.categoryId.trim() : existing.categoryId;
    const nextHidePrice = payload.hidePrice !== undefined ? payload.hidePrice : existing.hidePrice;
    const nextUnitPrice =
      payload.unitPrice !== undefined && payload.unitPrice !== null
        ? payload.unitPrice
        : existing.unitPrice;
    const nextStarRating =
      payload.starRating !== undefined && payload.starRating !== null
        ? Math.min(Math.max(Math.round(payload.starRating), 0), 5)
        : existing.starRating;
    if (payload.label) {
      await this.ensureUniqueLabel(nextLabel, id);
    }
    if (!nextCategoryId) {
      throw new BadRequestException('Super categorie requise');
    }
    if (!nextHidePrice && (nextUnitPrice === undefined || nextUnitPrice === null)) {
      throw new BadRequestException('Tarif requis si article facture.');
    }
    await this.ensureCategoryExists(nextCategoryId);
    const item = await this.prisma.catalogItem.update({
      where: { id },
      data: {
        label: payload.label ? payload.label.trim() : undefined,
        description: payload.description ? payload.description.trim() : payload.description,
        categoryId: payload.categoryId ? payload.categoryId.trim() : undefined,
        unit: payload.unit ? (payload.unit as PrismaMeasurementUnit) : undefined,
        unitPrice: nextHidePrice ? 0 : nextUnitPrice,
        hidePrice: nextHidePrice,
        starRating: nextStarRating,
      },
    });
    return this.toEntity(item);
  }

  async duplicate(id: string): Promise<CatalogItemEntity> {
    const existing = await this.get(id);
    const baseLabel = this.stripCopySuffix(existing.label);
    const nextLabel = await this.findAvailableCopyLabel(baseLabel, id);
    const item = await this.prisma.catalogItem.create({
      data: {
        label: nextLabel,
        description: existing.description,
        categoryId: existing.categoryId ?? null,
        unit: existing.unit as PrismaMeasurementUnit,
        unitPrice: existing.unitPrice,
        hidePrice: existing.hidePrice,
        starRating: existing.starRating ?? 0,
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
      categoryId: item.categoryId ?? undefined,
      description: item.description ?? undefined,
      unit: item.unit as MeasurementUnit,
      unitPrice: item.unitPrice.toNumber(),
      hidePrice: item.hidePrice ?? false,
      starRating: item.starRating ?? 0,
    };
  }

  private toCategoryEntity(category: CatalogCategory): CatalogCategoryEntity {
    return {
      id: category.id,
      name: category.name,
    };
  }

  private async ensureUniqueLabel(label: string, excludeId?: string): Promise<void> {
    const existing = await this.prisma.catalogItem.findFirst({
      where: {
        label: { equals: label, mode: 'insensitive' },
        ...(excludeId ? { id: { not: excludeId } } : {}),
      },
    });
    if (existing) {
      throw new BadRequestException('Titre d\'article deja utilise');
    }
  }

  private async ensureUniqueCategoryName(name: string, excludeId?: string): Promise<void> {
    const existing = await this.prisma.catalogCategory.findFirst({
      where: {
        name: { equals: name, mode: 'insensitive' },
        ...(excludeId ? { id: { not: excludeId } } : {}),
      },
      select: { id: true },
    });
    if (existing) {
      throw new BadRequestException('Nom de super categorie deja utilise');
    }
  }

  private async ensureCategoryExists(categoryId: string): Promise<void> {
    const existing = await this.prisma.catalogCategory.findUnique({
      where: { id: categoryId },
      select: { id: true },
    });
    if (!existing) {
      throw new BadRequestException('Super categorie introuvable');
    }
  }

  private stripCopySuffix(label: string): string {
    return label.replace(/\s*\(copie(?:\s+\d+)?\)\s*$/i, '').trim();
  }

  private async labelExists(label: string, excludeId?: string): Promise<boolean> {
    const existing = await this.prisma.catalogItem.findFirst({
      where: {
        label: { equals: label, mode: 'insensitive' },
        ...(excludeId ? { id: { not: excludeId } } : {}),
      },
      select: { id: true },
    });
    return Boolean(existing);
  }

  private async findAvailableCopyLabel(baseLabel: string, excludeId?: string): Promise<string> {
    const normalizedBase = baseLabel.trim();
    for (let attempt = 0; attempt < 50; attempt += 1) {
      const suffix = attempt === 0 ? ' (copie)' : ` (copie ${attempt + 1})`;
      const candidate = `${normalizedBase}${suffix}`;
      const exists = await this.labelExists(candidate, excludeId);
      if (!exists) {
        return candidate;
      }
    }
    throw new BadRequestException('Impossible de generer un titre unique.');
  }
}
