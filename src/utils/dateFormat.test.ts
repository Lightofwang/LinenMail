import assert from 'node:assert/strict';
import test from 'node:test';
import { formatEmailFullTime, formatEmailShortTime } from './dateFormat';

test('formats today email consistently for list and detail', () => {
  const now = new Date(2026, 11, 4, 15, 30, 0);
  const ts = new Date(2026, 11, 4, 9, 5, 0).getTime();

  assert.equal(formatEmailShortTime(ts, 'fallback', now), '09:05');
  assert.equal(formatEmailFullTime(ts, 'fallback', now), '今天 09:05');
});

test('formats yesterday email consistently for list and detail', () => {
  const now = new Date(2026, 11, 4, 9, 0, 0);
  const ts = new Date(2026, 11, 3, 21, 42, 0).getTime();

  assert.equal(formatEmailShortTime(ts, 'fallback', now), '昨天');
  assert.equal(formatEmailFullTime(ts, 'fallback', now), '昨天 21:42');
});

test('replaces stale "今天" detail string when email from Dec 2 is viewed on Dec 4', () => {
  const now = new Date(2026, 11, 4, 10, 0, 0);
  const dec2 = new Date(2026, 11, 2, 14, 18, 0).getTime();

  assert.equal(formatEmailShortTime(dec2, '14:18', now), '12月02日');
  assert.equal(formatEmailFullTime(dec2, '今天 14:18', now), '12月02日 14:18');
});

test('includes year for previous-year emails', () => {
  const now = new Date(2026, 0, 5, 10, 0, 0);
  const prevYear = new Date(2025, 11, 28, 8, 45, 0).getTime();

  assert.equal(formatEmailShortTime(prevYear, '', now), '2025/12/28');
  assert.equal(formatEmailFullTime(prevYear, '', now), '2025年12月28日 08:45');
});

test('falls back cleanly when timestampMs is absent', () => {
  assert.equal(formatEmailShortTime(undefined, '11月24日'), '11月24日');
  assert.equal(formatEmailFullTime(undefined, '11月24日 16:30'), '11月24日 16:30');
});
