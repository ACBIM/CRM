import { Body, Controller, Delete, Get, Param, Post, Put } from '@nestjs/common';
import { UserRole } from '@prisma/client';

import { CatalogService, CatalogItemEntity } from './catalog.service';
import { CreateCatalogItemDto } from './dto/create-catalog-item.dto';
import { UpdateCatalogItemDto } from './dto/update-catalog-item.dto';
import { Roles } from '../auth/roles.decorator';

@Roles(UserRole.ADMIN, UserRole.COMMERCIAL)
@Controller('catalog')
export class CatalogController {
  constructor(private readonly service: CatalogService) {}

  @Get()
  async list(): Promise<CatalogItemEntity[]> {
    return this.service.list();
  }

  @Get(':id')
  async detail(@Param('id') id: string): Promise<CatalogItemEntity> {
    return this.service.get(id);
  }

  @Post()
  async create(@Body() payload: CreateCatalogItemDto): Promise<CatalogItemEntity> {
    return this.service.create(payload);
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
