import { Type } from 'class-transformer';
import { IsArray, IsIn, IsNumber, IsOptional, IsString, ValidateNested } from 'class-validator';

export class CreditNoteLineDto {
  @IsString()
  lineId!: string;

  @IsNumber()
  percent!: number;
}

export class UpdateCreditNoteDto {
  @IsOptional()
  @IsIn(['LINES', 'GLOBAL'])
  mode?: 'LINES' | 'GLOBAL';

  @IsOptional()
  @IsNumber()
  percent?: number;

  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => CreditNoteLineDto)
  lines!: CreditNoteLineDto[];
}
