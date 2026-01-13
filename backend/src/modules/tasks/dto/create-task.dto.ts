import { IsEnum, IsInt, IsNotEmpty, IsOptional, Min } from 'class-validator';
import { TaskStatus } from '@prisma/client';

export class CreateTaskDto {
  @IsNotEmpty()
  title!: string;

  @IsOptional()
  description?: string;

  @IsOptional()
  comment?: string;

  @IsNotEmpty()
  assigneeId!: string;

  @IsOptional()
  dueDate?: string;

  @IsOptional()
  @IsEnum(TaskStatus)
  status?: TaskStatus;

  @IsOptional()
  @IsInt()
  @Min(0)
  timeSpentMinutes?: number;
}
