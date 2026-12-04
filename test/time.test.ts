import assert from 'node:assert/strict';
import { test } from 'node:test';
import { midnight } from '../src/time.ts';

// Istanbul is 3 hours ahead of UTC all year.
test('days start at midnight in the time zone, not in UTC', () => {
  const start = Date.UTC(2026, 10, 26, 21);
  assert.equal(midnight(Date.UTC(2026, 11, 3, 21), 7), start, 'the first moment of 4 December');
  assert.equal(midnight(Date.UTC(2026, 11, 4, 20, 59, 59), 7), start, 'the last moment of 4 December');
  assert.equal(midnight(Date.UTC(2026, 11, 4, 21), 7), start + 24 * 60 * 60 * 1000);
});
