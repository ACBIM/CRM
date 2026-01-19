import { IsDateString, IsEnum, IsNumber, IsOptional, IsString } from 'class-validator';

import { InvoiceStatus } from '../invoices.types';

export class UpdateInvoiceDto {
  @IsOptional()
  @IsEnum(InvoiceStatus)
  status?: InvoiceStatus;

  @IsOptional()
  @IsDateString()
  issueDate?: string;

  @IsOptional()
  @IsDateString()
  dueDate?: string;

  @IsOptional()
  @IsNumber()
  amountHT?: number;

  @IsOptional()
  @IsString()
  comment?: string;
}
