import { IsString, IsOptional, MaxLength, IsIn, MinLength } from 'class-validator';
import { TIMELINE_SEVERITIES } from '../entities/tenant-timeline-event.entity';

export class CreateManualTimelineNoteDto {
  @IsString()
  @MinLength(3)
  @MaxLength(255)
  title: string;

  @IsOptional()
  @IsString()
  @MaxLength(5000)
  description?: string;

  @IsOptional()
  @IsIn([...TIMELINE_SEVERITIES])
  severity?: string;
}
