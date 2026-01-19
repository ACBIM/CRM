import { IsDateString, IsInt, IsNumber, IsOptional, IsString, Min } from 'class-validator';

export class UpdateCompanySettingsDto {
  @IsOptional()
  @IsString()
  legalName?: string;

  @IsOptional()
  @IsString()
  addressLine1?: string;

  @IsOptional()
  @IsString()
  addressLine2?: string;

  @IsOptional()
  @IsString()
  postalCode?: string;

  @IsOptional()
  @IsString()
  city?: string;

  @IsOptional()
  @IsString()
  country?: string;

  @IsOptional()
  @IsString()
  siret?: string;

  @IsOptional()
  @IsString()
  vatNumber?: string;

  @IsOptional()
  @IsString()
  email?: string;

  @IsOptional()
  @IsString()
  phone?: string;

  @IsOptional()
  @IsString()
  legalNotice?: string;

  @IsOptional()
  @IsString()
  logoDataUrl?: string | null;

  @IsOptional()
  @IsString()
  footerDataUrl?: string | null;

  @IsOptional()
  @IsInt()
  @Min(1)
  logoWidthMm?: number | null;

  @IsOptional()
  @IsInt()
  @Min(1)
  footerHeightMm?: number | null;

  @IsOptional()
  @IsInt()
  @Min(1)
  estimateFollowUpDays?: number;

  @IsOptional()
  @IsInt()
  @Min(1)
  invoiceRemindDays?: number;

  @IsOptional()
  @IsDateString()
  chargesDate?: string | null;

  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  chargesAmount?: number | null;
}
