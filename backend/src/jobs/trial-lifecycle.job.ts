import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { TrialLifecycleOrchestratorService } from './services/trial-lifecycle-orchestrator.service';

/**
 * Schedules the trial lifecycle orchestrator only. Domain transitions, e-mail,
 * suspension and deletion are intentionally not implemented in this job.
 */
@Injectable()
export class TrialLifecycleJob {
  private readonly logger = new Logger(TrialLifecycleJob.name);

  constructor(private readonly orchestrator: TrialLifecycleOrchestratorService) {}

  @Cron('0 * * * *')
  async runTrialLifecycleOrchestrator(): Promise<void> {
    try {
      await this.orchestrator.orchestrate();
    } catch (error) {
      const code = (error as { response?: { code?: string } })?.response?.code
        ?? (error instanceof Error ? error.name : 'UNKNOWN_ERROR');
      this.logger.error({ event: 'trial_lifecycle_orchestration_failed', errorCode: code });
    }
  }
}
