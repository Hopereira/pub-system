import { IsString, IsOptional, IsIn, IsUUID } from 'class-validator';
import { TICKET_STATUSES, TICKET_PRIORITIES, TICKET_CATEGORIES } from '../entities/support-ticket.entity';

export class UpdateSupportTicketDto {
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
  @IsUUID()
  assignedToSuperAdminId?: string;
}
