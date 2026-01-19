import {
  IsArray,
  IsDateString,
  IsIn,
  IsNumber,
  IsObject,
  IsOptional,
  IsString,
  Max,
  Min,
} from 'class-validator';

export class CreateInvoiceDto {
  @IsString()
  orderId!: string;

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
  @IsIn(['LINES', 'GLOBAL'])
  situationMode?: 'LINES' | 'GLOBAL';

  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  situationLineIds?: string[];

  @IsOptional()
  @IsNumber()
  @Min(0)
  @Max(100)
  situationPercent?: number;

  @IsOptional()
  @IsObject()
  situationLinePercents?: Record<string, number>;
}
