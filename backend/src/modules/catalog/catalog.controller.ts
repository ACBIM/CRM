import { Body, Controller, Delete, Get, Param, Post, Put, Query } from '@nestjs/common';
import { UserRole } from '@prisma/client';

import { CatalogCategoryEntity, CatalogService, CatalogItemEntity } from './catalog.service';
import { CreateCatalogCategoryDto } from './dto/create-catalog-category.dto';
import { UpdateCatalogCategoryDto } from './dto/update-catalog-category.dto';
import { CreateCatalogItemDto } from './dto/create-catalog-item.dto';
import { UpdateCatalogItemDto } from './dto/update-catalog-item.dto';
import { Roles } from '../auth/roles.decorator';

@Roles(UserRole.ADMIN, UserRole.COMMERCIAL)
@Controller('catalog')
export class CatalogController {
  constructor(private readonly service: CatalogService) {}

  @Get()
  async list(
    @Query('categoryId') categoryId?: string,
    @Query('q') query?: string,
  ): Promise<CatalogItemEntity[]> {
    return this.service.list({ categoryId, query });
  }

  @Get('categories')
  async listCategories(): Promise<CatalogCategoryEntity[]> {
    return this.service.listCategories();
  }

  @Post('categories')
  async createCategory(@Body() payload: CreateCatalogCategoryDto): Promise<CatalogCategoryEntity> {
    return this.service.createCategory(payload);
  }

  @Put('categories/:id')
  async updateCategory(
    @Param('id') id: string,
    @Body() payload: UpdateCatalogCategoryDto,
  ): Promise<CatalogCategoryEntity> {
    return this.service.updateCategory(id, payload);
  }

  @Get(':id')
  async detail(@Param('id') id: string): Promise<CatalogItemEntity> {
    return this.service.get(id);
  }

  @Post()
  async create(@Body() payload: CreateCatalogItemDto): Promise<CatalogItemEntity> {
    return this.service.create(payload);
  }

  @Post(':id/duplicate')
  async duplicate(@Param('id') id: string): Promise<CatalogItemEntity> {
    return this.service.duplicate(id);
  }

  @Put(':id')
  async update(@Param('id') id: string, @Body() payload: UpdateCatalogItemDto): Promise<CatalogItemEntity> {
    return this.service.update(id, payload);
  }

  @Delete(':id')
  async remove(@Param('id') id: string): Promise<CatalogItemEntity> {
    return this.service.remove(id);
  }
}
