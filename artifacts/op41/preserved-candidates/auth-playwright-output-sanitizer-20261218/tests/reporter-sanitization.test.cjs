'use strict';

const assert = require('node:assert/strict');
const Reporter = require('../after/frontend/op41-sanitized-reporter.cjs');

const markers = [
  'FAKE_COOKIE_VALUE_9f8e7d',
  'FAKE_SESSION_ID_1234567890',
  'https://sensitive.example.invalid/path?query=hidden',
  'FAKE_REQUEST_HEADER_BEARER',
  'FAKE_RESPONSE_BODY_PRIVATE',
  'FAKE_PAGE_TEXT_PRIVATE',
  'FAKE_ATTACHMENT_PRIVATE',
];

const originalWrite = process.stdout.write;
let captured = '';
process.stdout.write = function capture(chunk) { captured += String(chunk); return true; };
try {
  const reporter = new Reporter();
  reporter.onTestEnd({ title: markers.join(' '), titlePath: () => markers, location: { file: markers[2] } }, {
    status: 'failed', duration: 12.9,
    error: { message: markers.join(' '), stack: markers.join('\n'), snippet: markers.join('\n') },
    attachments: markers.map((body) => ({ name: body, path: body, body: Buffer.from(body) })),
    stdout: markers.map((text) => ({ text })), stderr: markers.map((text) => ({ text })),
  });
  reporter.onEnd({ status: 'failed', error: { message: markers.join(' ') } });
} finally {
  process.stdout.write = originalWrite;
}

assert.match(captured, /^OP41_SAFE_REPORT\|case_1\|failed\|12\n/m);
assert.match(captured, /^OP41_SAFE_REPORT\|summary\|failed\|cases=1\|passed=0\|failed=1\|timedOut=0\|skipped=0\|interrupted=0\n/m);
for (const marker of markers) assert.equal(captured.includes(marker), false, `sanitizer emitted a synthetic marker: ${marker}`);
assert.equal(captured.split(/\r?\n/).filter(Boolean).length, 2);
process.stdout.write('sanitizer fixture check: PASS\n');
