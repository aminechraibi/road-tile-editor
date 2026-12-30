// @vitest-environment jsdom
import { beforeEach, describe, expect, it } from 'vitest';
import {
  clearDiagnosticEntries,
  enforceDiagnosticsLimit,
  getDiagnosticEntries,
  logDiagnostic,
  DiagnosticEntry,
} from './diagnosticsLogger';

describe('diagnosticsLogger', () => {
  beforeEach(() => {
    clearDiagnosticEntries();
  });

  it('deduplicates recurring errors and increments count', () => {
    logDiagnostic('error', 'canvas', 'Failed to render tile 1', undefined, true);
    logDiagnostic('error', 'canvas', 'Failed to render tile 2', undefined, true);
    const entries = getDiagnosticEntries();
    expect(entries).toHaveLength(1);
    expect(entries[0].count).toBe(2);
  });

  it('redacts common secret patterns from logged messages', () => {
    logDiagnostic('error', 'api', 'Request failed with token=supersecret12345', undefined, true);
    const entries = getDiagnosticEntries();
    expect(entries[0].message).not.toContain('supersecret12345');
    expect(entries[0].message).toContain('[REDACTED]');
  });

  it('enforces byte storage cap by removing oldest entries first', () => {
    const entries: DiagnosticEntry[] = Array.from({ length: 10 }, (_, idx) => ({
      id: `e_${idx}`,
      fingerprint: `fp_${idx}`,
      level: 'error',
      source: 'test',
      message: 'x'.repeat(200),
      count: 1,
      firstSeen: new Date(1000 + idx * 1000).toISOString(),
      lastSeen: new Date(1000 + idx * 1000).toISOString(),
    }));
    const trimmed = enforceDiagnosticsLimit(entries, 900);
    expect(trimmed.length).toBeLessThan(entries.length);
    expect(trimmed[0].id).toBe('e_9');
  });
});
