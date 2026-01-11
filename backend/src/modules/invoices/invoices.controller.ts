import { Body, Controller, Get, Param, Post, Put, Query } from '@nestjs/common';
import { UserRole } from '@prisma/client';

import { CreateInvoiceDto } from './dto/create-invoice.dto';
import { UpdateInvoiceDto } from './dto/update-invoice.dto';
import { InvoiceEntity, InvoicesService } from './invoices.service';
import { Roles } from '../auth/roles.decorator';

@Roles(UserRole.ADMIN, UserRole.COMMERCIAL)
@Controller('invoices')
export class InvoicesController {
  constructor(private readonly service: InvoicesService) {}

  @Get()
  async list(@Query('includeArchived') includeArchived?: string): Promise<InvoiceEntity[]> {
    return this.service.list(includeArchived === 'true');
  }

  @Get(':id')
  async detail(@Param('id') id: string): Promise<InvoiceEntity> {
    return this.service.get(id);
  }

  @Post()
  async create(@Body() payload: CreateInvoiceDto): Promise<InvoiceEntity> {
    return this.service.create(payload);
  }

  @Put(':id')
  async update(@Param('id') id: string, @Body() payload: UpdateInvoiceDto): Promise<InvoiceEntity> {
    return this.service.update(id, payload);
  }
}
