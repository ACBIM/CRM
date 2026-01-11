import { IsEnum, IsOptional } from 'class-validator';

import { OrderStatus } from '../orders.types';

export class UpdateOrderDto {
  @IsOptional()
  @IsEnum(OrderStatus)
  status?: OrderStatus;
}
