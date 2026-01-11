import { IsString } from 'class-validator';

export class AssignOrderLineDto {
  @IsString()
  assigneeId!: string;
}
