'use strict';

const STATUSES = new Set(['passed', 'failed', 'timedOut', 'skipped', 'interrupted']);

class Op41SanitizedReporter {
  constructor() {
    this.caseNumber = 0;
    this.counts = { passed: 0, failed: 0, timedOut: 0, skipped: 0, interrupted: 0 };
  }

  onTestEnd(_test, result) {
    this.caseNumber += 1;
    const status = STATUSES.has(result.status) ? result.status : 'interrupted';
    this.counts[status] += 1;
    process.stdout.write(`OP41_SAFE_REPORT|case_${this.caseNumber}|${status}|${Number.isFinite(result.duration) ? Math.max(0, Math.floor(result.duration)) : 0}\n`);
  }

  onEnd(result) {
    const rawStatus = result && result.status === 'timedout' ? 'timedOut' : result && result.status;
    const status = STATUSES.has(rawStatus) ? rawStatus : 'interrupted';
    process.stdout.write(`OP41_SAFE_REPORT|summary|${status}|cases=${this.caseNumber}|passed=${this.counts.passed}|failed=${this.counts.failed}|timedOut=${this.counts.timedOut}|skipped=${this.counts.skipped}|interrupted=${this.counts.interrupted}\n`);
  }
}

module.exports = Op41SanitizedReporter;
