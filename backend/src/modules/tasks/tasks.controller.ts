import { Body, Controller, Delete, Get, Param, Post, Put, Query, Req } from '@nestjs/common';
import type { Request } from 'express';
import { UserRole } from '@prisma/client';

import { Roles } from '../auth/roles.decorator';
import type { AuthUser } from '../auth/auth.utils';
import { CreateTaskDto } from './dto/create-task.dto';
import { UpdateTaskDto } from './dto/update-task.dto';
import { TaskEntity, TasksService } from './tasks.service';

type AuthRequest = Request & { user: AuthUser };

@Controller('tasks')
export class TasksController {
  constructor(private readonly service: TasksService) {}

  @Roles(UserRole.ADMIN, UserRole.COMMERCIAL, UserRole.LECTURE)
  @Get()
  list(@Query('assigneeId') assigneeId?: string): Promise<TaskEntity[]> {
    return this.service.list(assigneeId);
  }

  @Roles(UserRole.ADMIN, UserRole.COMMERCIAL, UserRole.LECTURE)
  @Get(':id')
  get(@Param('id') id: string): Promise<TaskEntity> {
    return this.service.get(id);
  }

  @Roles(UserRole.ADMIN, UserRole.COMMERCIAL)
  @Post()
  create(@Body() payload: CreateTaskDto): Promise<TaskEntity> {
    return this.service.create(payload);
  }

  @Roles(UserRole.ADMIN, UserRole.COMMERCIAL, UserRole.LECTURE)
  @Put(':id')
  update(
    @Param('id') id: string,
    @Body() payload: UpdateTaskDto,
    @Req() request: AuthRequest,
  ): Promise<TaskEntity> {
    if (request.user.role === UserRole.LECTURE) {
      return this.service.updateAsAssignee(id, payload, request.user.id);
    }
    return this.service.update(id, payload);
  }

  @Roles(UserRole.ADMIN, UserRole.COMMERCIAL)
  @Delete(':id')
  remove(@Param('id') id: string): Promise<TaskEntity> {
    return this.service.remove(id);
  }
}
