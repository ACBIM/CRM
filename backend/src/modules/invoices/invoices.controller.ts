import { Body, Controller, Get, Param, Post, Put, Query, Req } from '@nestjs/common';
import type { Request } from 'express';
import { UserRole } from '@prisma/client';

import { CreateInvoiceDto } from './dto/create-invoice.dto';
import { LockInvoiceStatusDto } from './dto/lock-invoice-status.dto';
import { UpdateInvoiceDto } from './dto/update-invoice.dto';
import { InvoiceDetailEntity, InvoiceEntity, InvoicesService } from './invoices.service';
import type { AuthUser } from '../auth/auth.utils';
import { Roles } from '../auth/roles.decorator';

type AuthRequest = Request & { user: AuthUser };

@Roles(UserRole.ADMIN, UserRole.COMMERCIAL)
@Controller('invoices')
export class InvoicesController {
  constructor(private readonly service: InvoicesService) {}

  @Get()
  async list(@Query('includeArchived') includeArchived?: string): Promise<InvoiceEntity[]> {
    return this.service.list(includeArchived === 'true');
  }

  @Get(':id/details')
  async detailFull(@Param('id') id: string): Promise<InvoiceDetailEntity> {
    return this.service.getDetails(id);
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

  @Roles(UserRole.ADMIN)
  @Post(':id/lock')
  async lockStatus(
    @Param('id') id: string,
    @Body() payload: LockInvoiceStatusDto,
    @Req() request: AuthRequest,
  ): Promise<InvoiceEntity> {
    return this.service.lockStatus(id, payload.status, request.user.id);
  }

  @Roles(UserRole.ADMIN)
  @Post(':id/unlock')
  async unlockStatus(@Param('id') id: string): Promise<InvoiceEntity> {
    return this.service.unlockStatus(id);
  }
}
