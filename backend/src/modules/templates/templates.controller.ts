import { Body, Controller, Get, Post } from '@nestjs/common';
import { UserRole } from '@prisma/client';

import { CreateTemplateDto } from './dto/create-template.dto';
import { TemplateEntity, TemplatesService } from './templates.service';
import { Roles } from '../auth/roles.decorator';

@Roles(UserRole.ADMIN, UserRole.COMMERCIAL)
@Controller('templates')
export class TemplatesController {
  constructor(private readonly service: TemplatesService) {}

  @Get()
  list(): TemplateEntity[] {
    return this.service.list();
  }

  @Post()
  upload(@Body() payload: CreateTemplateDto): TemplateEntity {
    return this.service.create(payload);
  }
}
