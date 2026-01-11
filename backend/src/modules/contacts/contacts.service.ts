import { Injectable, NotFoundException } from '@nestjs/common';
import { Contact } from '@prisma/client';

import { PrismaService } from '../../common/prisma/prisma.service';
import { OrganizationsService } from '../organizations/organizations.service';
import { CreateContactDto } from './dto/create-contact.dto';
import { UpdateContactDto } from './dto/update-contact.dto';

export interface ContactEntity {
  id: string;
  organizationId: string;
  firstName: string;
  lastName: string;
  email?: string;
  phone?: string;
  position?: string;
}

@Injectable()
export class ContactsService {
  constructor(
    private readonly organizationsService: OrganizationsService,
    private readonly prisma: PrismaService,
  ) {}

  async list(organizationId?: string): Promise<ContactEntity[]> {
    const contacts = await this.prisma.contact.findMany({
      where: organizationId ? { organizationId } : undefined,
      orderBy: { createdAt: 'desc' },
    });
    return contacts.map((contact) => this.toEntity(contact));
  }

  async get(id: string): Promise<ContactEntity> {
    const contact = await this.prisma.contact.findUnique({ where: { id } });
    if (!contact) {
      throw new NotFoundException(`Contact ${id} introuvable`);
    }
    return this.toEntity(contact);
  }

  async create(payload: CreateContactDto): Promise<ContactEntity> {
    await this.organizationsService.findOne(payload.organizationId);
    const contact = await this.prisma.contact.create({
      data: {
        organizationId: payload.organizationId,
        firstName: payload.firstName.trim(),
        lastName: payload.lastName.trim(),
        email: payload.email?.trim() || undefined,
        phone: payload.phone?.trim() || undefined,
        position: payload.position?.trim() || undefined,
      },
    });
    return this.toEntity(contact);
  }

  async update(id: string, payload: UpdateContactDto): Promise<ContactEntity> {
    await this.get(id);
    if (payload.organizationId) {
      await this.organizationsService.findOne(payload.organizationId);
    }
    const contact = await this.prisma.contact.update({
      where: { id },
      data: {
        ...payload,
        firstName: payload.firstName ? payload.firstName.trim() : undefined,
        lastName: payload.lastName ? payload.lastName.trim() : undefined,
        email: payload.email ? payload.email.trim() : payload.email,
        phone: payload.phone ? payload.phone.trim() : payload.phone,
        position: payload.position ? payload.position.trim() : payload.position,
      },
    });
    return this.toEntity(contact);
  }

  async remove(id: string): Promise<ContactEntity> {
    const existing = await this.get(id);
    await this.prisma.contact.delete({ where: { id } });
    return existing;
  }

  private toEntity(contact: Contact): ContactEntity {
    return {
      id: contact.id,
      organizationId: contact.organizationId,
      firstName: contact.firstName,
      lastName: contact.lastName,
      email: contact.email ?? undefined,
      phone: contact.phone ?? undefined,
      position: contact.position ?? undefined,
    };
  }
}
