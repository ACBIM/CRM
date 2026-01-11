import { Body, Controller, Get, Post, Put, Query, Res } from '@nestjs/common';
import { UserRole } from '@prisma/client';
import { Response } from 'express';

import { Roles } from '../auth/roles.decorator';
import { ArchiveYearDto } from './dto/archive-year.dto';
import { UpdateCompanySettingsDto } from './dto/update-company-settings.dto';
import { ArchiveResult, CompanySettingsEntity, SettingsService } from './settings.service';

@Controller('settings')
export class SettingsController {
  constructor(private readonly service: SettingsService) {}

  @Get('public')
  async getPublicSettings(): Promise<CompanySettingsEntity> {
    return this.service.getSettings();
  }

  @Roles(UserRole.ADMIN)
  @Get()
  async getSettings(): Promise<CompanySettingsEntity> {
    return this.service.getSettings();
  }

  @Roles(UserRole.ADMIN)
  @Put()
  async updateSettings(@Body() payload: UpdateCompanySettingsDto): Promise<CompanySettingsEntity> {
    return this.service.updateSettings(payload);
  }

  @Roles(UserRole.ADMIN)
  @Post('archive')
  async archiveYear(@Body() payload: ArchiveYearDto): Promise<ArchiveResult> {
    return this.service.archiveYear(payload.year);
  }

  @Roles(UserRole.ADMIN)
  @Post('archive/restore')
  async restoreYear(@Body() payload: ArchiveYearDto): Promise<ArchiveResult> {
    return this.service.restoreYear(payload.year);
  }

  @Roles(UserRole.ADMIN)
  @Get('exports')
  async exportData(
    @Query('type') type: string,
    @Query('format') format: string,
    @Query('from') from: string | undefined,
    @Query('to') to: string | undefined,
    @Res() res: Response,
  ): Promise<void> {
    const exportResult = await this.service.exportData({ type, format, from, to });
    res.setHeader('Content-Type', exportResult.contentType);
    res.setHeader('Content-Disposition', `attachment; filename="${exportResult.filename}"`);
    res.send(exportResult.body);
  }
}
