import { IsEnum, IsInt, IsOptional, Min } from 'class-validator';
import { TaskStatus } from '@prisma/client';

export class UpdateTaskDto {
  @IsOptional()
  title?: string;

  @IsOptional()
  description?: string | null;

  @IsOptional()
  comment?: string | null;

  @IsOptional()
  assigneeId?: string;

  @IsOptional()
  dueDate?: string | null;

  @IsOptional()
  @IsEnum(TaskStatus)
  status?: TaskStatus;

  @IsOptional()
  @IsInt()
  @Min(0)
  timeSpentMinutes?: number;
}
