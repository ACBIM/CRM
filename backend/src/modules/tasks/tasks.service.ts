import { ForbiddenException, Injectable, NotFoundException } from '@nestjs/common';
import type { Prisma, Task, User } from '@prisma/client';

import { PrismaService } from '../../common/prisma/prisma.service';
import { CreateTaskDto } from './dto/create-task.dto';
import { UpdateTaskDto } from './dto/update-task.dto';

export type TaskEntity = {
  id: string;
  title: string;
  description?: string;
  comment?: string;
  status: string;
  orderId?: string | null;
  catalogItem?: {
    id: string;
    label: string;
  } | null;
  assignee: {
    id: string;
    firstName: string;
    lastName: string;
    role: User['role'];
    email: string;
  };
  dueDate?: Date | null;
  timeSpentMinutes?: number | null;
  createdAt: Date;
  updatedAt: Date;
};

@Injectable()
export class TasksService {
  constructor(private readonly prisma: PrismaService) {}

  async list(assigneeId?: string): Promise<TaskEntity[]> {
    const tasks = await this.prisma.task.findMany({
      where: assigneeId ? { assigneeId } : undefined,
      orderBy: { createdAt: 'desc' },
      include: { assignee: true, catalogItem: true },
    });
    return tasks.map((task) => this.toEntity(task, task.assignee, task.catalogItem));
  }

  async get(id: string): Promise<TaskEntity> {
    const task = await this.prisma.task.findUnique({
      where: { id },
      include: { assignee: true, catalogItem: true },
    });
    if (!task) {
      throw new NotFoundException(`Tache ${id} introuvable`);
    }
    return this.toEntity(task, task.assignee, task.catalogItem);
  }

  async create(payload: CreateTaskDto): Promise<TaskEntity> {
    const assignee = await this.prisma.user.findUnique({ where: { id: payload.assigneeId } });
    if (!assignee) {
      throw new NotFoundException('Collaborateur introuvable.');
    }
    const task = await this.prisma.task.create({
      data: {
        title: payload.title.trim(),
        description: payload.description?.trim() || undefined,
        comment: payload.comment?.trim() || undefined,
        status: payload.status,
        assignee: { connect: { id: payload.assigneeId } },
        dueDate: payload.dueDate ? new Date(payload.dueDate) : undefined,
        timeSpentMinutes: payload.timeSpentMinutes,
      },
    });
    return this.toEntity(task, assignee, null);
  }

  async update(id: string, payload: UpdateTaskDto): Promise<TaskEntity> {
    const existing = await this.prisma.task.findUnique({
      where: { id },
      include: { assignee: true, catalogItem: true },
    });
    if (!existing) {
      throw new NotFoundException(`Tache ${id} introuvable`);
    }

    let assignee = existing.assignee;
    if (payload.assigneeId && payload.assigneeId !== existing.assigneeId) {
      const candidate = await this.prisma.user.findUnique({ where: { id: payload.assigneeId } });
      if (!candidate) {
        throw new NotFoundException('Collaborateur introuvable.');
      }
      assignee = candidate;
    }

    const data: Prisma.TaskUpdateInput = {};
    if (payload.title !== undefined) {
      data.title = payload.title.trim();
    }
    if (payload.description !== undefined) {
      const trimmed = payload.description?.trim();
      data.description = trimmed ? trimmed : null;
    }
    if (payload.comment !== undefined) {
      const trimmed = payload.comment?.trim();
      data.comment = trimmed ? trimmed : null;
    }
    if (payload.status !== undefined) {
      data.status = payload.status;
    }
    if (payload.assigneeId !== undefined) {
      data.assignee = { connect: { id: payload.assigneeId } };
    }
    if (payload.dueDate !== undefined) {
      data.dueDate = payload.dueDate ? new Date(payload.dueDate) : null;
    }
    if (payload.timeSpentMinutes !== undefined) {
      data.timeSpentMinutes = payload.timeSpentMinutes;
    }

    const task = await this.prisma.task.update({ where: { id }, data });
    return this.toEntity(task, assignee, existing.catalogItem ?? null);
  }

  async updateAsAssignee(id: string, payload: UpdateTaskDto, actorId: string): Promise<TaskEntity> {
    const existing = await this.prisma.task.findUnique({
      where: { id },
      include: { assignee: true, catalogItem: true },
    });
    if (!existing) {
      throw new NotFoundException(`Tache ${id} introuvable`);
    }
    if (existing.assigneeId !== actorId) {
      throw new ForbiddenException('Acces refuse pour cette tache.');
    }

    const data: Prisma.TaskUpdateInput = {};
    if (payload.status !== undefined) {
      data.status = payload.status;
    }
    if (payload.timeSpentMinutes !== undefined) {
      data.timeSpentMinutes = payload.timeSpentMinutes;
    }
    if (payload.comment !== undefined) {
      const trimmed = payload.comment?.trim();
      data.comment = trimmed ? trimmed : null;
    }
    if (Object.keys(data).length === 0) {
      return this.toEntity(existing, existing.assignee, existing.catalogItem ?? null);
    }
    const task = await this.prisma.task.update({ where: { id }, data });
    return this.toEntity(task, existing.assignee, existing.catalogItem ?? null);
  }

  async remove(id: string): Promise<TaskEntity> {
    const existing = await this.prisma.task.findUnique({
      where: { id },
      include: { assignee: true, catalogItem: true },
    });
    if (!existing) {
      throw new NotFoundException(`Tache ${id} introuvable`);
    }
    await this.prisma.task.delete({ where: { id } });
    return this.toEntity(existing, existing.assignee, existing.catalogItem ?? null);
  }

  private toEntity(task: Task, assignee: User, catalogItem: { id: string; label: string } | null): TaskEntity {
    return {
      id: task.id,
      title: task.title,
      description: task.description ?? undefined,
      comment: task.comment ?? undefined,
      status: task.status,
      orderId: task.orderId ?? null,
      catalogItem: catalogItem ? { id: catalogItem.id, label: catalogItem.label } : null,
      assignee: {
        id: assignee.id,
        firstName: assignee.firstName,
        lastName: assignee.lastName,
        role: assignee.role,
        email: assignee.email,
      },
      dueDate: task.dueDate ?? null,
      timeSpentMinutes: task.timeSpentMinutes ?? null,
      createdAt: task.createdAt,
      updatedAt: task.updatedAt,
    };
  }
}
