import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  formatCurrency,
  formatDate,
  formatNumber,
  formatPlaytimeHours,
  formatTime,
  resolvePlayerPlaytime,
} from './formatters';

describe('formatters', () => {
  it('formats numbers and falls back to zero for non-finite values', () => {
    assert.equal(formatNumber(12500), '12.500');
    assert.equal(formatNumber(Number.NaN), '0');
    assert.equal(formatNumber(Number.POSITIVE_INFINITY), '0');
  });

  it('formats BRL currency values without decimal places', () => {
    const positive = formatCurrency(45000).replace(/\u00a0/g, ' ');
    assert.equal(positive, 'R$ 45.000');

    const fallback = formatCurrency(Number.NaN).replace(/\u00a0/g, ' ');
    assert.equal(fallback, 'R$ 0');
  });

  it('formats valid dates and times and returns dash for invalid inputs', () => {
    assert.equal(formatDate(null), '—');
    assert.equal(formatDate(undefined), '—');
    assert.equal(formatDate('invalid-date'), '—');
    assert.equal(formatTime(null), '—');
    assert.equal(formatTime('not-a-date'), '—');

    const sample = '2026-06-15T14:30:45.000Z';
    assert.match(formatDate(sample), /\d{2}\/\d{2}\/2026/);
    assert.match(formatTime(sample), /\d{2}:\d{2}:\d{2}/);
  });

  it('formats playtime hours and resolves maximum player playtime', () => {
    assert.equal(formatPlaytimeHours(0), '0m');
    assert.equal(formatPlaytimeHours(-15), '0m');
    assert.equal(formatPlaytimeHours(45), '45m');
    assert.equal(formatPlaytimeHours(120), '2h');
    assert.equal(formatPlaytimeHours(135), '2h 15m');

    assert.equal(resolvePlayerPlaytime({ playedTime: 300, totalPlaytime: 420 }), 420);
    assert.equal(resolvePlayerPlaytime({ playedTime: 510, totalPlaytime: 200 }), 510);
    assert.equal(resolvePlayerPlaytime({}), 0);
  });
});
