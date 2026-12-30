import { safeReadJSON, safeRemoveItem, safeWriteJSON } from './storage';

export type LogLevel = 'error' | 'warn' | 'info';

export interface DiagnosticEntry {
  id: string;
  fingerprint: string;
  level: LogLevel;
  source: string;
  message: string;
  stack?: string;
  count: number;
  firstSeen: string;
  lastSeen: string;
}

export interface DiagnosticsReport {
  appName: string;
  appVersion: string;
  exportedAt: string;
  storageBytes: number;
  maxStorageBytes: number;
  environment: {
    userAgent: string;
    language: string;
    viewport: string;
    theme: string;
  };
  entries: DiagnosticEntry[];
}

export const DIAGNOSTICS_STORAGE_KEY = 'road-tile-editor-diagnostics-v1';
export const MAX_DIAGNOSTICS_BYTES = 500 * 1024; // Strict 500 KB limit
const MAX_STACK_LENGTH = 1200;
const MAX_MESSAGE_LENGTH = 500;

const SECRET_PATTERNS: RegExp[] = [
  /AIza[0-9A-Za-z\-_]{20,}/g,
  /sk-[0-9A-Za-z]{16,}/g,
  /ghp_[0-9A-Za-z]{20,}/g,
  /gho_[0-9A-Za-z]{20,}/g,
  /Bearer\s+[0-9A-Za-z\-._~+/]+=*/gi,
  /(api[_-]?key|token|secret|password)\s*[:=]\s*['"]?[^\s'",;]+/gi,
];

const listeners = new Set<() => void>();
let flushScheduled = false;
let pendingWrites: Array<{ level: LogLevel; source: string; message: string; stack?: string }> = [];

function redactSensitive(input: string): string {
  let result = input;
  for (const pattern of SECRET_PATTERNS) {
    result = result.replace(pattern, '[REDACTED]');
  }
  return result;
}

function truncate(input: string, max: number): string {
  return input.length > max ? `${input.slice(0, max)}…` : input;
}

function byteSize(value: unknown): number {
  const serialized = JSON.stringify(value);
  if (typeof TextEncoder !== 'undefined') {
    return new TextEncoder().encode(serialized).length;
  }
  return serialized.length;
}

function makeFingerprint(level: LogLevel, source: string, message: string): string {
  const normalized = message.replace(/\d+/g, '#').replace(/\s+/g, ' ').trim().toLowerCase();
  return `${level}|${source.toLowerCase()}|${normalized.slice(0, 180)}`;
}

function isValidEntry(value: unknown): value is DiagnosticEntry {
  if (!value || typeof value !== 'object') return false;
  const e = value as Partial<DiagnosticEntry>;
  return (
    typeof e.id === 'string' &&
    typeof e.fingerprint === 'string' &&
    (e.level === 'error' || e.level === 'warn' || e.level === 'info') &&
    typeof e.source === 'string' &&
    typeof e.message === 'string' &&
    typeof e.count === 'number' &&
    Number.isFinite(e.count) &&
    typeof e.firstSeen === 'string' &&
    typeof e.lastSeen === 'string'
  );
}

export function getDiagnosticEntries(): DiagnosticEntry[] {
  const stored = safeReadJSON<unknown>(DIAGNOSTICS_STORAGE_KEY);
  if (!Array.isArray(stored)) return [];
  return stored.filter(isValidEntry);
}

export function getDiagnosticsStorageBytes(entries: DiagnosticEntry[] = getDiagnosticEntries()): number {
  return byteSize(entries);
}

export function enforceDiagnosticsLimit(entries: DiagnosticEntry[], maxBytes: number = MAX_DIAGNOSTICS_BYTES): DiagnosticEntry[] {
  if (entries.length === 0) return [];
  // Keep newest entries first (index 0 = most recently updated)
  const trimmed = [...entries].sort((a, b) => Date.parse(b.lastSeen) - Date.parse(a.lastSeen));
  while (trimmed.length > 0 && byteSize(trimmed) > maxBytes) {
    trimmed.pop(); // Remove oldest entry
  }
  return trimmed;
}

function persistEntries(entries: DiagnosticEntry[]): void {
  const trimmed = enforceDiagnosticsLimit(entries, MAX_DIAGNOSTICS_BYTES);
  safeWriteJSON(DIAGNOSTICS_STORAGE_KEY, trimmed);
  listeners.forEach((cb) => {
    try {
      cb();
    } catch {
      // Never break logger notification loop
    }
  });
}

function commitBatch(batch: Array<{ level: LogLevel; source: string; message: string; stack?: string }>): void {
  if (batch.length === 0) return;
  const current = getDiagnosticEntries();
  const byFingerprint = new Map<string, DiagnosticEntry>();
  for (const entry of current) {
    byFingerprint.set(entry.fingerprint, entry);
  }

  for (const item of batch) {
    const cleanMessage = truncate(redactSensitive(item.message || 'Unknown error'), MAX_MESSAGE_LENGTH);
    const cleanSource = truncate(redactSensitive(item.source || 'app'), 64);
    const cleanStack = item.stack ? truncate(redactSensitive(item.stack), MAX_STACK_LENGTH) : undefined;
    const now = new Date().toISOString();
    const fp = makeFingerprint(item.level, cleanSource, cleanMessage);
    const existing = byFingerprint.get(fp);

    if (existing) {
      byFingerprint.set(fp, {
        ...existing,
        count: existing.count + 1,
        lastSeen: now,
        stack: cleanStack ?? existing.stack,
      });
    } else {
      byFingerprint.set(fp, {
        id: `log_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        fingerprint: fp,
        level: item.level,
        source: cleanSource,
        message: cleanMessage,
        stack: cleanStack,
        count: 1,
        firstSeen: now,
        lastSeen: now,
      });
    }
  }

  persistEntries(Array.from(byFingerprint.values()));
}

export function logDiagnostic(
  level: LogLevel,
  source: string,
  message: string,
  stack?: string,
  immediate: boolean = false
): void {
  pendingWrites.push({ level, source, message, stack });
  if (immediate) {
    const batch = pendingWrites;
    pendingWrites = [];
    flushScheduled = false;
    commitBatch(batch);
    return;
  }
  if (!flushScheduled) {
    flushScheduled = true;
    const schedule = typeof queueMicrotask === 'function' ? queueMicrotask : (fn: () => void) => setTimeout(fn, 0);
    schedule(() => {
      flushScheduled = false;
      const batch = pendingWrites;
      pendingWrites = [];
      commitBatch(batch);
    });
  }
}

export function logError(source: string, error: unknown, fallbackMessage?: string): void {
  if (error instanceof Error) {
    logDiagnostic('error', source, error.message || fallbackMessage || 'Unexpected error', error.stack);
  } else if (typeof error === 'string') {
    logDiagnostic('error', source, error);
  } else {
    logDiagnostic('error', source, fallbackMessage || 'Unexpected error');
  }
}

export function logWarning(source: string, message: string): void {
  logDiagnostic('warn', source, message);
}

export function clearDiagnosticEntries(): void {
  pendingWrites = [];
  safeRemoveItem(DIAGNOSTICS_STORAGE_KEY);
  listeners.forEach((cb) => {
    try {
      cb();
    } catch {
      // ignore
    }
  });
}

export function subscribeDiagnostics(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

let globalHandlersInstalled = false;

export function installGlobalErrorHandlers(): void {
  if (globalHandlersInstalled || typeof window === 'undefined') return;
  globalHandlersInstalled = true;

  window.addEventListener('error', (event) => {
    const err = event.error;
    const message = event.message || (err instanceof Error ? err.message : 'Unhandled script error');
    const stack = err instanceof Error ? err.stack : `${event.filename || 'unknown'}:${event.lineno || 0}:${event.colno || 0}`;
    logDiagnostic('error', 'window.error', message, stack);
  });

  window.addEventListener('unhandledrejection', (event) => {
    const reason = event.reason;
    if (reason instanceof Error) {
      logDiagnostic('error', 'unhandledrejection', reason.message || 'Unhandled promise rejection', reason.stack);
    } else {
      logDiagnostic('error', 'unhandledrejection', String(reason ?? 'Unhandled promise rejection'));
    }
  });
}

export function buildDiagnosticsReport(appName: string, appVersion: string, selectedIds?: Set<string>): DiagnosticsReport {
  const allEntries = getDiagnosticEntries();
  const entries = selectedIds && selectedIds.size > 0
    ? allEntries.filter((entry) => selectedIds.has(entry.id))
    : allEntries;

  return {
    appName,
    appVersion,
    exportedAt: new Date().toISOString(),
    storageBytes: getDiagnosticsStorageBytes(allEntries),
    maxStorageBytes: MAX_DIAGNOSTICS_BYTES,
    environment: {
      userAgent: typeof navigator !== 'undefined' ? navigator.userAgent : 'unknown',
      language: typeof navigator !== 'undefined' ? navigator.language : 'unknown',
      viewport: typeof window !== 'undefined' ? `${window.innerWidth}x${window.innerHeight}` : 'unknown',
      theme: typeof document !== 'undefined' ? document.documentElement.getAttribute('data-theme') || 'light' : 'light',
    },
    entries,
  };
}

export function formatDiagnosticsText(report: DiagnosticsReport): string {
  const lines = [
    `${report.appName} v${report.appVersion} — Local Diagnostics`,
    `Exported: ${report.exportedAt}`,
    `Storage: ${(report.storageBytes / 1024).toFixed(1)} KB / ${(report.maxStorageBytes / 1024).toFixed(0)} KB`,
    `Viewport: ${report.environment.viewport} | Theme: ${report.environment.theme}`,
    `Entries: ${report.entries.length}`,
    '',
  ];
  for (const e of report.entries) {
    lines.push(`[${e.level.toUpperCase()}] ${e.source} (x${e.count}) — ${e.message}`);
    lines.push(`  First: ${e.firstSeen} | Last: ${e.lastSeen}`);
    if (e.stack) {
      lines.push(`  Stack: ${e.stack.replace(/\n/g, '\n    ')}`);
    }
    lines.push('');
  }
  return lines.join('\n').trim();
}

export function downloadDiagnosticsJSON(report: DiagnosticsReport): void {
  const blob = new Blob([JSON.stringify(report, null, 2)], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `road-editor-diagnostics-${Date.now()}.json`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}
