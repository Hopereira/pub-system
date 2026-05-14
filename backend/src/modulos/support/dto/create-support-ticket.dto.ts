import { IsString, IsNotEmpty, MinLength, MaxLength, IsOptional, IsIn } from 'class-validator';
import { TICKET_CATEGORIES, TICKET_PRIORITIES } from '../entities/support-ticket.entity';

export class CreateSupportTicketDto {
  @IsString()
  @IsNotEmpty()
  @MinLength(5)
  @MaxLength(120)
  title: string;

  @IsString()
  @IsIn([...TICKET_CATEGORIES])
  category: string;

  @IsOptional()
  @IsString()
  @IsIn([...TICKET_PRIORITIES])
  priority?: string;

  @IsOptional()
  @IsString()
  @MaxLength(5000)
  description?: string;

  @IsOptional()
  @IsString()
  @MaxLength(512)
  route?: string;

  @IsOptional()
  @IsString()
  @MaxLength(2048)
  url?: string;

  @IsOptional()
  @IsString()
  @MaxLength(512)
  userAgent?: string;

  @IsOptional()
  @IsString()
  @MaxLength(128)
  browser?: string;

  @IsOptional()
  @IsString()
  @MaxLength(128)
  os?: string;

  @IsOptional()
  @IsString()
  @MaxLength(128)
  frontendTraceId?: string;
}
