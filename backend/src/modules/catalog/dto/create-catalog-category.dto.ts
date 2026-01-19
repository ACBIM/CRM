import { IsString } from 'class-validator';

export class CreateCatalogCategoryDto {
  @IsString()
  name!: string;
}
