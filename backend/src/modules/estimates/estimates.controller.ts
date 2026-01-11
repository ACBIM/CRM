import { Body, Controller, Get, Param, Post, Put, Query } from '@nestjs/common';
import { UserRole } from '@prisma/client';

import { CreateEstimateDto, UpdateEstimateDto } from './dto/create-estimate.dto';
import { EstimateEntity, EstimatesService } from './estimates.service';
import { Roles } from '../auth/roles.decorator';

@Roles(UserRole.ADMIN, UserRole.COMMERCIAL)
@Controller('estimates')
export class EstimatesController {
  constructor(private readonly service: EstimatesService) {}

  @Get()
  async list(@Query('includeArchived') includeArchived?: string): Promise<EstimateEntity[]> {
    return this.service.list(includeArchived === 'true');
  }

  @Get(':id')
  async byId(@Param('id') id: string): Promise<EstimateEntity> {
    return this.service.get(id);
  }

  @Post()
  async create(@Body() payload: CreateEstimateDto): Promise<EstimateEntity> {
    return this.service.create(payload);
  }

  @Put(':id')
  async update(@Param('id') id: string, @Body() payload: UpdateEstimateDto): Promise<EstimateEntity> {
    return this.service.update(id, payload);
  }
}
