import { IsString } from 'class-validator';

export class CreateTemplateDto {
  @IsString()
  label!: string;

  @IsString()
  filename!: string;

  @IsString()
  mimeType!: string;

  @IsString()
  url!: string;
}
