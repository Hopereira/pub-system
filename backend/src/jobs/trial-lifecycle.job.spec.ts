import { TrialLifecycleJob } from './trial-lifecycle.job';

describe('TrialLifecycleJob', () => {
  it('delegates the single existing cron to the orchestrator', async () => {
    const orchestrator = { orchestrate: jest.fn().mockResolvedValue(undefined) };
    const job = new TrialLifecycleJob(orchestrator as any);

    await job.runTrialLifecycleOrchestrator();

    expect(orchestrator.orchestrate).toHaveBeenCalledTimes(1);
  });

  it('contains an orchestration failure without triggering legacy side effects', async () => {
    const orchestrator = { orchestrate: jest.fn().mockRejectedValue(new Error('database unavailable')) };
    const job = new TrialLifecycleJob(orchestrator as any);

    await expect(job.runTrialLifecycleOrchestrator()).resolves.toBeUndefined();
    expect(orchestrator.orchestrate).toHaveBeenCalledTimes(1);
  });
});
