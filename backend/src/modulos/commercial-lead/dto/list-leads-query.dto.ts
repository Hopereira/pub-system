import { IsOptional, IsEnum, IsString, IsInt, Min, Max } from 'class-validator';
import { Type } from 'class-transformer';
import { CommercialLeadStatus, LeadPlanInterest } from '../entities/commercial-lead.entity';

export class ListLeadsQueryDto {
  @IsOptional()
  @IsEnum(CommercialLeadStatus)
  status?: CommercialLeadStatus;

  @IsOptional()
  @IsEnum(LeadPlanInterest)
  planInterest?: LeadPlanInterest;

  @IsOptional()
  @IsString()
  source?: string;

  @IsOptional()
  @IsString()
  search?: string;

  @IsOptional()
  @IsString()
  from?: string;

  @IsOptional()
  @IsString()
  to?: string;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  page?: number = 1;

  @IsOptional()
  @Type(() => Number)
  @IsInt()
  @Min(1)
  @Max(100)
  limit?: number = 20;
}
