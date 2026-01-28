import {
  BadRequestException,
  Body,
  Controller,
  Get,
  Post,
  Put,
  Query,
  Res,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import { UserRole } from '@prisma/client';
import { Response } from 'express';
import { memoryStorage } from 'multer';

import { Roles } from '../auth/roles.decorator';
import { ArchiveYearDto } from './dto/archive-year.dto';
import { UpdateCompanySettingsDto } from './dto/update-company-settings.dto';
import {
  ArchiveResult,
  CompanySettingsEntity,
  ImportPreviewResult,
  ImportResult,
  SettingsService,
} from './settings.service';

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
    @Query('includeContacts') includeContacts: string | undefined,
    @Query('mode') mode: string | undefined,
    @Res() res: Response,
  ): Promise<void> {
    const exportResult = await this.service.exportData({ type, format, from, to, includeContacts, mode });
    res.setHeader('Content-Type', exportResult.contentType);
    res.setHeader('Content-Disposition', `attachment; filename="${exportResult.filename}"`);
    res.send(exportResult.body);
  }

  @Roles(UserRole.ADMIN)
  @Post('imports/preview')
  @UseInterceptors(
    FileInterceptor('file', {
      storage: memoryStorage(),
      limits: { fileSize: 5 * 1024 * 1024 },
    }),
  )
  async previewImport(
    @UploadedFile() file: Express.Multer.File,
    @Body('type') type: string,
    @Body('format') format?: string,
  ): Promise<ImportPreviewResult> {
    if (!file) {
      throw new BadRequestException('Fichier manquant.');
    }
    const content = file.buffer.toString('utf-8');
    return this.service.previewImport({ type, format, content });
  }

  @Roles(UserRole.ADMIN)
  @Post('imports')
  @UseInterceptors(
    FileInterceptor('file', {
      storage: memoryStorage(),
      limits: { fileSize: 5 * 1024 * 1024 },
    }),
  )
  async importData(
    @UploadedFile() file: Express.Multer.File,
    @Body('type') type: string,
    @Body('format') format?: string,
  ): Promise<ImportResult> {
    if (!file) {
      throw new BadRequestException('Fichier manquant.');
    }
    const content = file.buffer.toString('utf-8');
    return this.service.importData({ type, format, content });
  }
}
