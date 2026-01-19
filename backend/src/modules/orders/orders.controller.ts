import { Body, Controller, Delete, Get, Param, Post, Put, Query } from '@nestjs/common';
import { UserRole } from '@prisma/client';

import { AssignOrderLineDto } from './dto/assign-order-line.dto';
import { CreateOrderDto } from './dto/create-order.dto';
import { UpdateOrderDto } from './dto/update-order.dto';
import { OrderDetailEntity, OrderEntity, TaskAssignmentResult, OrdersService } from './orders.service';
import { Roles } from '../auth/roles.decorator';
@Roles(UserRole.ADMIN, UserRole.COMMERCIAL)
@Controller('orders')
export class OrdersController {
  constructor(private readonly service: OrdersService) {}

  @Get()
  async list(@Query('includeArchived') includeArchived?: string): Promise<OrderEntity[]> {
    return this.service.list(includeArchived === 'true');
  }

  @Get(':id')
  async detail(@Param('id') id: string): Promise<OrderEntity> {
    return this.service.get(id);
  }

  @Get(':id/details')
  async details(@Param('id') id: string): Promise<OrderDetailEntity> {
    return this.service.getDetails(id);
  }

  @Post()
  async create(@Body() payload: CreateOrderDto): Promise<OrderEntity> {
    return this.service.create(payload);
  }

  @Put(':id')
  async update(@Param('id') id: string, @Body() payload: UpdateOrderDto): Promise<OrderEntity> {
    return this.service.update(id, payload);
  }

  @Delete(':id')
  async remove(@Param('id') id: string): Promise<OrderEntity> {
    return this.service.remove(id);
  }

  @Roles(UserRole.ADMIN)
  @Post(':id/lines/:lineId/assign')
  async assignLine(
    @Param('id') id: string,
    @Param('lineId') lineId: string,
    @Body() payload: AssignOrderLineDto,
  ): Promise<TaskAssignmentResult> {
    return this.service.assignLine(id, lineId, payload.assigneeId);
  }
}
