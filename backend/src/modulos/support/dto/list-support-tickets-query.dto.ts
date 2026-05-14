import { IsOptional, IsString, IsIn, IsUUID, IsDateString, IsInt, Min, Max } from 'class-validator';
import { Type } from 'class-transformer';
import { TICKET_STATUSES, TICKET_PRIORITIES, TICKET_CATEGORIES } from '../entities/support-ticket.entity';

export class ListSupportTicketsQueryDto {
  @IsOptional()
  @IsUUID()
  tenantId?: string;

  @IsOptional()
  @IsString()
  @IsIn([...TICKET_STATUSES])
  status?: string;

  @IsOptional()
  @IsString()
  @IsIn([...TICKET_PRIORITIES])
  priority?: string;

  @IsOptional()
  @IsString()
  @IsIn([...TICKET_CATEGORIES])
  category?: string;

  @IsOptional()
  @IsString()
  planCode?: string;

  @IsOptional()
  @IsDateString()
  dateFrom?: string;

  @IsOptional()
  @IsDateString()
  dateTo?: string;

  @IsOptional()
  @IsString()
  search?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number;
}
