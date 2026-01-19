import { IsBoolean, IsEnum, IsNumber, IsOptional, IsString, Min } from 'class-validator';

import { MeasurementUnit } from '../catalog.types';

export class CreateCatalogItemDto {
  @IsString()
  label!: string;

  @IsString()
  categoryId!: string;

  @IsOptional()
  @IsString()
  description?: string;

  @IsEnum(MeasurementUnit)
  unit!: MeasurementUnit;

  @IsOptional()
  @IsBoolean()
  hidePrice?: boolean;

  @IsOptional()
  @IsNumber()
  @Min(0)
  unitPrice?: number;
}
