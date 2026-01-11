import { Injectable } from '@nestjs/common';
import { randomUUID } from 'node:crypto';

import { CreateTemplateDto } from './dto/create-template.dto';

export interface TemplateEntity {
  id: string;
  label: string;
  filename: string;
  mimeType: string;
  url: string;
  createdAt: string;
}

@Injectable()
export class TemplatesService {
  private templates: TemplateEntity[] = [];

  list(): TemplateEntity[] {
    return this.templates;
  }

  create(payload: CreateTemplateDto): TemplateEntity {
    const entity: TemplateEntity = {
      id: randomUUID(),
      ...payload,
      createdAt: new Date().toISOString(),
    };
    this.templates.push(entity);
    return entity;
  }
}
