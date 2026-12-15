import { describe, expect, it } from 'vitest';
import { formatDuration, formatNumber, formatPercent, formatRunTimestamp } from './format';

describe('formatNumber', () => {
  it('groups thousands like the portal does', () => {
    expect(formatNumber(1458)).toBe('1,458');
    expect(formatNumber('1221')).toBe('1,221');
  });

  it('passes through what it cannot read', () => {
    expect(formatNumber(null)).toBe('');
    expect(formatNumber(undefined)).toBe('');
    expect(formatNumber('n/a')).toBe('n/a');
  });
});

describe('formatPercent', () => {
  it('renders the endpoint’s empty-category marker as N/A', () => {
    expect(formatPercent('-')).toBe('N/A');
    expect(formatPercent('')).toBe('N/A');
    expect(formatPercent(undefined)).toBe('N/A');
  });

  it('leaves a real percentage alone', () => {
    expect(formatPercent('95%')).toBe('95%');
  });
});

describe('formatRunTimestamp', () => {
  it('reads the artifact’s space-separated timestamp as local wall clock', () => {
    expect(formatRunTimestamp('2026-08-18 01:02:03')).toBe('August 18, 2026, 01:02');
  });

  it('reads an ISO timestamp with an offset as the exact instant', () => {
    const iso = '2026-08-18T09:02:03.100000+00:00';
    const parsed = new Date(iso);
    expect(formatRunTimestamp(iso)).toBe(
      `${parsed.toLocaleDateString('en-US', { month: 'long', day: 'numeric', year: 'numeric' })}, ${parsed.toLocaleTimeString('en-US', { hour: '2-digit', minute: '2-digit', hour12: false })}`,
    );
  });

  it('keeps an unparseable value visible instead of showing Invalid Date', () => {
    expect(formatRunTimestamp('not a date')).toBe('not a date');
    expect(formatRunTimestamp(undefined)).toBe('');
  });
});

describe('formatDuration', () => {
  it('prefers exact seconds, formatted like the Jobs page', () => {
    expect(formatDuration({ executionTime: '1 mins', executionTimeSeconds: 88 })).toBe('1m 28s');
    expect(formatDuration({ executionTimeSeconds: 225.6 })).toBe('3m 46s');
    expect(formatDuration({ executionTimeSeconds: 55 })).toBe('55s');
    expect(formatDuration({ executionTimeSeconds: 120 })).toBe('2m');
    expect(formatDuration({ executionTimeSeconds: 3725 })).toBe('1h 2m 5s');
    expect(formatDuration({ executionTimeSeconds: 7200 })).toBe('2h');
    expect(formatDuration({ executionTimeSeconds: 0 })).toBe('0s');
  });

  it('rounds seconds up like the Prefect UI', () => {
    expect(formatDuration({ executionTimeSeconds: 55.401701 })).toBe('56s');
    expect(formatDuration({ executionTimeSeconds: 91.934466 })).toBe('1m 32s');
  });

  it('carries a rounded-up 60 seconds into the minutes', () => {
    expect(formatDuration({ executionTimeSeconds: 59.1 })).toBe('1m');
    expect(formatDuration({ executionTimeSeconds: 120 + 59.12 })).toBe('3m');
    expect(formatDuration({ executionTimeSeconds: 3599.5 })).toBe('1h');
  });

  it('falls back to the artifact string when there are no seconds', () => {
    expect(formatDuration({ executionTime: '2 hours' })).toBe('2 hours');
    expect(formatDuration({ executionTime: '3 mins', executionTimeSeconds: Number.NaN })).toBe(
      '3 mins',
    );
  });

  it('says nothing when the run carried no timing', () => {
    expect(formatDuration(undefined)).toBe('');
    expect(formatDuration({})).toBe('');
  });
});
