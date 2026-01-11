import { Body, Controller, Delete, Get, Param, Post, Put } from '@nestjs/common';
import { UserRole } from '@prisma/client';

import { CreateOrganizationDto } from './dto/create-organization.dto';
import { UpdateOrganizationDto } from './dto/update-organization.dto';
import { OrganizationEntity, OrganizationSummary, OrganizationsService } from './organizations.service';
import { Roles } from '../auth/roles.decorator';

@Roles(UserRole.ADMIN, UserRole.COMMERCIAL)
@Controller('organizations')
export class OrganizationsController {
  constructor(private readonly service: OrganizationsService) {}

  @Get()
  async list(): Promise<OrganizationEntity[]> {
    return this.service.findAll();
  }

  @Get(':id')
  async byId(@Param('id') id: string): Promise<OrganizationEntity> {
    return this.service.findOne(id);
  }

  @Get(':id/summary')
  async summary(@Param('id') id: string): Promise<OrganizationSummary> {
    return this.service.summary(id);
  }

  @Post()
  async create(@Body() payload: CreateOrganizationDto): Promise<OrganizationEntity> {
    return this.service.create(payload);
  }

  @Put(':id')
  async update(@Param('id') id: string, @Body() payload: UpdateOrganizationDto): Promise<OrganizationEntity> {
    return this.service.update(id, payload);
  }

  @Delete(':id')
  async remove(@Param('id') id: string): Promise<OrganizationEntity> {
    return this.service.remove(id);
  }
}
