import { IsEnum, IsNumber, IsOptional, IsString, Min } from 'class-validator';

import { MeasurementUnit } from '../catalog.types';

export class CreateCatalogItemDto {
  @IsString()
  label!: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsEnum(MeasurementUnit)
  unit!: MeasurementUnit;

  @IsNumber()
  @Min(0)
  unitPrice!: number;

}
