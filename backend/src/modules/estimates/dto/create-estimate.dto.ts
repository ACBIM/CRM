import { Type } from 'class-transformer';
import {
  IsArray,
  IsBoolean,
  IsDateString,
  IsEnum,
  IsNumber,
  IsOptional,
  IsPositive,
  IsString,
  Max,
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

  @IsOptional()
  @IsString()
  superCategoryId?: string;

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

  @IsNumber()
  @IsPositive()
  quantity!: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  extraFee?: number;

  @IsOptional()
  @IsBoolean()
  hidePrice?: boolean;

  @IsOptional()
  @IsBoolean()
  styleBold?: boolean;

  @IsOptional()
  @IsString()
  styleColor?: string;

  @IsOptional()
  @IsString()
  internalNote?: string;
}

export class CreateEstimateDto {
  @IsString()
  organizationId!: string;

  @IsString()
  title!: string;

  @IsOptional()
  @IsString()
  objectComment?: string;

  @IsOptional()
  @IsDateString()
  validUntil?: string;

  @IsOptional()
  @IsString()
  currency?: string;

  @IsOptional()
  @IsDateString()
  issueDate?: string;

  @IsOptional()
  @IsEnum(EstimateStatus)
  status?: EstimateStatus;

  @IsOptional()
  @IsString()
  notes?: string;

  @IsOptional()
  @IsNumber()
  @Min(0)
  subcontractAmount?: number;

  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(100)
  discountPercent?: number;

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => EstimateLineDto)
  lines!: EstimateLineDto[];
}

export class UpdateEstimateDto extends PartialType(CreateEstimateDto) {}
