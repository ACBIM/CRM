import { IsEnum, IsNumber, IsOptional, Min } from 'class-validator';

import { OrderStatus } from '../orders.types';

export class UpdateOrderDto {
  @IsOptional()
  @IsEnum(OrderStatus)
  status?: OrderStatus;

  @IsOptional()
  @IsNumber()
  @Min(0)
  subcontractAmount?: number;
}
