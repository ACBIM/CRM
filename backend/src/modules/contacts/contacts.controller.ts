import { Body, Controller, Delete, Get, Param, Post, Put, Query } from '@nestjs/common';
import { UserRole } from '@prisma/client';

import { CreateContactDto } from './dto/create-contact.dto';
import { UpdateContactDto } from './dto/update-contact.dto';
import { ContactEntity, ContactsService } from './contacts.service';
import { Roles } from '../auth/roles.decorator';

@Roles(UserRole.ADMIN, UserRole.COMMERCIAL)
@Controller('contacts')
export class ContactsController {
  constructor(private readonly service: ContactsService) {}

  @Get()
  async list(@Query('organizationId') organizationId?: string): Promise<ContactEntity[]> {
    return this.service.list(organizationId);
  }

  @Get(':id')
  async byId(@Param('id') id: string): Promise<ContactEntity> {
    return this.service.get(id);
  }

  @Post()
  async create(@Body() payload: CreateContactDto): Promise<ContactEntity> {
    return this.service.create(payload);
  }

  @Put(':id')
  async update(@Param('id') id: string, @Body() payload: UpdateContactDto): Promise<ContactEntity> {
    return this.service.update(id, payload);
  }

  @Delete(':id')
  async remove(@Param('id') id: string): Promise<ContactEntity> {
    return this.service.remove(id);
  }
}
