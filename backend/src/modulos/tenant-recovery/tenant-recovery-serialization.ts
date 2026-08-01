import { createHash } from 'crypto';
import { Transform } from 'stream';
import { TenantRecoveryColumnPolicy } from './tenant-recovery-entity.registry';

const SENSITIVE_NAME = /(senha|password|hash|token|secret|credential|gatewayresponse|checkout|idempotency|signed.?url|metadata|payload)/i;

export const normalizeRecoveryValue = (value: unknown): unknown => {
  if (value === null) return null;
  if (value instanceof Date) return value.toISOString();
  if (typeof value === 'bigint') return value.toString(10);
  if (Buffer.isBuffer(value)) throw new Error('Binary values cannot be included in a recovery package');
  if (Array.isArray(value)) return value.map(normalizeRecoveryValue);
  if (typeof value === 'object') {
    const seen = new WeakSet<object>();
    const normalize = (item: unknown): unknown => {
      if (item === null || typeof item !== 'object') return normalizeRecoveryValue(item);
      if (item instanceof Date) return item.toISOString();
      if (Buffer.isBuffer(item)) throw new Error('Binary values cannot be included in a recovery package');
      if (seen.has(item)) throw new Error('Circular values cannot be included in a recovery package');
      seen.add(item);
      if (Array.isArray(item)) return item.map(normalize);
      const output: Record<string, unknown> = {};
      for (const key of Object.keys(item as Record<string, unknown>).sort()) output[key] = normalize((item as Record<string, unknown>)[key]);
      return output;
    };
    return normalize(value);
  }
  if (typeof value === 'undefined' || typeof value === 'function' || typeof value === 'symbol') throw new Error('Unsupported recovery value');
  return value;
};

export const stableStringify = (value: unknown): string => JSON.stringify(normalizeRecoveryValue(value));

export const redactRecoveryRecord = (record: Record<string, unknown>, policies: readonly TenantRecoveryColumnPolicy[]): Record<string, unknown> => {
  const byName = new Map(policies.map((policy) => [policy.propertyName, policy]));
  const result: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(record)) {
    const policy = byName.get(key);
    if (!policy) throw new Error(`Unclassified recovery column: ${key}`);
    if (policy.policy === 'CAPTURE' && SENSITIVE_NAME.test(key) && !policy.justification) throw new Error(`Sensitive recovery column cannot be captured: ${key}`);
    if (policy.policy === 'REDACT' || policy.policy === 'EXCLUDE') continue;
    if (value === null && policy.nullBehavior === 'OMIT_IF_NULL') continue;
    if (value === null && policy.nullBehavior === 'REJECT_IF_NULL') throw new Error(`Required recovery value is null: ${key}`);
    result[key] = normalizeRecoveryValue(value);
  }
  return result;
};

export class Sha256Passthrough extends Transform {
  private readonly hash = createHash('sha256');
  private finalized = false;
  _transform(chunk: Buffer, _encoding: BufferEncoding, callback: (error?: Error | null, data?: Buffer) => void): void { this.hash.update(chunk); callback(null, chunk); }
  digest(): string {
    if (this.finalized) throw new Error('Recovery checksum was already finalized');
    this.finalized = true;
    return this.hash.digest('hex');
  }
}
