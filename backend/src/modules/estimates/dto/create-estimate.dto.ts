import { Type } from 'class-transformer';
import {
  IsArray,
  IsDateString,
  IsEnum,
  IsNumber,
  IsOptional,
  IsPositive,
  IsString,
  Min,
  ValidateNested,
} from 'class-validator';
import { PartialType } from '@nestjs/mapped-types';

import { MeasurementUnit } from '../../catalog/catalog.types';
import { EstimateStatus } from '../estimates.types';

export class EstimateLineDto {
  @IsOptional()
  @IsString()
  catalogItemId?: string;

  @IsString()
  label!: string;

  @IsEnum(MeasurementUnit)
  unit!: MeasurementUnit;

  @IsNumber()
  @Min(0)
  unitPrice!: number;

  @IsNumber()
  @IsPositive()
  quantity!: number;
}

export class CreateEstimateDto {
  @IsString()
  organizationId!: string;

  @IsString()
  title!: string;

  @IsOptional()
  @IsDateString()
  validUntil?: string;

  @IsOptional()
  @IsString()
  currency?: string;

  @IsOptional()
  @IsEnum(EstimateStatus)
  status?: EstimateStatus;

  @IsOptional()
  @IsString()
  notes?: string;

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => EstimateLineDto)
  lines!: EstimateLineDto[];
}

export class UpdateEstimateDto extends PartialType(CreateEstimateDto) {}
