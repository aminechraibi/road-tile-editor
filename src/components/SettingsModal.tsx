import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  X,
  Sun,
  Moon,
  Monitor,
  Download,
  Upload,
  Trash2,
  Bug,
  Copy,
  Share2,
  Info,
  ExternalLink,
  Coffee,
  ShieldCheck,
  Check,
  Palette,
  Database,
} from 'lucide-react';
import { ThemePreference } from '../utils/theme';
import {
  buildDiagnosticsReport,
  clearDiagnosticEntries,
  DiagnosticEntry,
  downloadDiagnosticsJSON,
  formatDiagnosticsText,
  getDiagnosticEntries,
  getDiagnosticsStorageBytes,
  MAX_DIAGNOSTICS_BYTES,
  subscribeDiagnostics,
} from '../utils/diagnosticsLogger';
import { MAX_IMPORT_BYTES, ParsedBackup, validateBackupJSON } from '../utils/validation';
import { CanvasTransform } from '../types/road';
import { ConfirmDialog } from './ConfirmDialog';

type SettingsTab = 'appearance' | 'data' | 'diagnostics' | 'about';

interface SettingsModalProps {
  isOpen: boolean;
  onClose: () => void;
  themePreference: ThemePreference;
  onThemeChange: (pref: ThemePreference) => void;
  tileCount: number;
  defaultTransform: CanvasTransform;
  onExportBackup: () => void;
  onApplyBackup: (backup: ParsedBackup) => void;
  onClearAllData: () => void;
  onNotify: (kind: 'info' | 'success' | 'error', text: string) => void;
}

const APP_NAME = typeof __APP_NAME__ !== 'undefined' ? __APP_NAME__ : '2D Road Editor';
const APP_VERSION = typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '0.3.0';
const REPO_URL = 'https://github.com/aminechraibi/road-tile-editor';
const RELEASES_URL = `${REPO_URL}/releases`;
const KOFI_URL = 'https://ko-fi.com/P5P21ZQGK2';

export const SettingsModal: React.FC<SettingsModalProps> = ({
  isOpen,
  onClose,
  themePreference,
  onThemeChange,
  tileCount,
  defaultTransform,
  onExportBackup,
  onApplyBackup,
  onClearAllData,
  onNotify,
}) => {
  const [activeTab, setActiveTab] = useState<SettingsTab>('appearance');
  const [entries, setEntries] = useState<DiagnosticEntry[]>([]);
  const [selectedLogIds, setSelectedLogIds] = useState<Set<string>>(new Set());
  const [pendingBackup, setPendingBackup] = useState<ParsedBackup | null>(null);
  const [pendingBackupWarnings, setPendingBackupWarnings] = useState<string[]>([]);
  const [confirmClearData, setConfirmClearData] = useState(false);
  const [confirmClearLogs, setConfirmClearLogs] = useState(false);
  const backupInputRef = useRef<HTMLInputElement>(null);
  const closeButtonRef = useRef<HTMLButtonElement>(null);

  useEffect(() => {
    if (!isOpen) return;
    setEntries(getDiagnosticEntries());
    closeButtonRef.current?.focus();
    const unsubscribe = subscribeDiagnostics(() => {
      setEntries(getDiagnosticEntries());
    });
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !pendingBackup && !confirmClearData && !confirmClearLogs) {
        onClose();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => {
      unsubscribe();
      window.removeEventListener('keydown', handleKeyDown);
    };
  }, [isOpen, onClose, pendingBackup, confirmClearData, confirmClearLogs]);

  const storageBytes = useMemo(() => getDiagnosticsStorageBytes(entries), [entries]);
  const storagePct = Math.min(100, (storageBytes / MAX_DIAGNOSTICS_BYTES) * 100);

  if (!isOpen) return null;

  const handleBackupFileChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (backupInputRef.current) backupInputRef.current.value = '';
    if (!file) return;
    if (file.size > MAX_IMPORT_BYTES) {
      onNotify('error', 'Backup file exceeds the 5 MB limit.');
      return;
    }

    const reader = new FileReader();
    reader.onload = (event) => {
      const text = typeof event.target?.result === 'string' ? event.target.result : '';
      const result = validateBackupJSON(text, defaultTransform);
      if (result.ok === false) {
        onNotify('error', result.error);
        return;
      }
      setPendingBackup(result.data);
      setPendingBackupWarnings(result.warnings);
    };
    reader.onerror = () => {
      onNotify('error', 'Could not read the selected file.');
    };
    reader.readAsText(file);
  };

  const toggleLogSelection = (id: string) => {
    setSelectedLogIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const handleCopyLogs = async () => {
    const report = buildDiagnosticsReport(APP_NAME, APP_VERSION, selectedLogIds);
    const text = formatDiagnosticsText(report);
    try {
      if (navigator.clipboard && typeof navigator.clipboard.writeText === 'function') {
        await navigator.clipboard.writeText(text);
        onNotify(
          'success',
          selectedLogIds.size > 0
            ? `Copied ${selectedLogIds.size} selected diagnostic entries.`
            : 'Copied all diagnostics to clipboard.'
        );
      } else {
        downloadDiagnosticsJSON(report);
        onNotify('info', 'Clipboard unavailable. Downloaded diagnostics JSON instead.');
      }
    } catch {
      downloadDiagnosticsJSON(report);
      onNotify('info', 'Clipboard access denied. Downloaded diagnostics JSON instead.');
    }
  };

  const handleDownloadLogs = () => {
    const report = buildDiagnosticsReport(APP_NAME, APP_VERSION, selectedLogIds);
    downloadDiagnosticsJSON(report);
    onNotify('success', 'Downloaded diagnostics report.');
  };

  const handleShareLogs = async () => {
    const report = buildDiagnosticsReport(APP_NAME, APP_VERSION, selectedLogIds);
    const text = formatDiagnosticsText(report);
    if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
      try {
        await navigator.share({
          title: `${APP_NAME} Diagnostics`,
          text,
        });
        return;
      } catch (err) {
        if (err instanceof DOMException && err.name === 'AbortError') return;
      }
    }
    downloadDiagnosticsJSON(report);
    onNotify('info', 'Sharing unavailable. Downloaded diagnostics JSON instead.');
  };

  const themeOptions: Array<{ id: ThemePreference; label: string; description: string; icon: React.ReactNode }> = [
    {
      id: 'light',
      label: 'Light',
      description: 'Crisp high-contrast daylight workspace (default)',
      icon: <Sun size={18} aria-hidden="true" />,
    },
    {
      id: 'dark',
      label: 'Dark',
      description: 'Low-glare dark blueprint workspace',
      icon: <Moon size={18} aria-hidden="true" />,
    },
    {
      id: 'system',
      label: 'System',
      description: 'Follow your operating system appearance',
      icon: <Monitor size={18} aria-hidden="true" />,
    },
  ];

  const tabs: Array<{ id: SettingsTab; label: string; icon: React.ReactNode }> = [
    { id: 'appearance', label: 'Appearance', icon: <Palette size={16} aria-hidden="true" /> },
    { id: 'data', label: 'Data & Backup', icon: <Database size={16} aria-hidden="true" /> },
    { id: 'diagnostics', label: 'Error Logs', icon: <Bug size={16} aria-hidden="true" /> },
    { id: 'about', label: 'About & Support', icon: <Info size={16} aria-hidden="true" /> },
  ];

  return (
    <>
      <div
        className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-sm p-3 sm:p-4"
        role="dialog"
        aria-modal="true"
        aria-labelledby="settings-modal-title"
        onMouseDown={(e) => {
          if (e.target === e.currentTarget) onClose();
        }}
      >
        <div className="w-full max-w-2xl max-h-[88vh] rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-[var(--text-primary)] shadow-2xl flex flex-col overflow-hidden">
          {/* Header */}
          <div className="px-5 py-4 border-b border-[var(--border-subtle)] flex items-center justify-between gap-3">
            <div>
              <h2 id="settings-modal-title" className="text-lg font-semibold leading-tight">
                Settings
              </h2>
              <p className="text-xs text-[var(--text-muted)] mt-0.5">
                Appearance, local backup, diagnostics, and app info
              </p>
            </div>
            <button
              ref={closeButtonRef}
              type="button"
              onClick={onClose}
              aria-label="Close settings"
              className="min-h-11 min-w-11 inline-flex items-center justify-center rounded-xl text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] transition cursor-pointer"
            >
              <X size={20} aria-hidden="true" />
            </button>
          </div>

          {/* Tab Bar */}
          <nav
            role="tablist"
            aria-label="Settings sections"
            className="px-3 sm:px-5 pt-2 border-b border-[var(--border-subtle)] bg-[var(--bg-surface-alt)] flex gap-1 overflow-x-auto"
          >
            {tabs.map((tab) => {
              const active = activeTab === tab.id;
              return (
                <button
                  key={tab.id}
                  type="button"
                  role="tab"
                  aria-selected={active}
                  onClick={() => setActiveTab(tab.id)}
                  className={`min-h-11 px-3.5 py-2 text-xs sm:text-sm font-medium whitespace-nowrap inline-flex items-center gap-2 border-b-2 transition cursor-pointer ${
                    active
                      ? 'border-[var(--accent-bg)] text-[var(--accent-soft-text)]'
                      : 'border-transparent text-[var(--text-muted)] hover:text-[var(--text-primary)]'
                  }`}
                >
                  {tab.icon}
                  {tab.label}
                  {tab.id === 'diagnostics' && entries.length > 0 && (
                    <span className="px-1.5 py-0.5 rounded-full text-[11px] font-semibold bg-[var(--warn-bg)] text-[var(--warn-text)] border border-[var(--warn-border)]">
                      {entries.length}
                    </span>
                  )}
                </button>
              );
            })}
          </nav>

          {/* Body */}
          <div className="flex-1 overflow-y-auto p-5 space-y-5 text-sm">
            {activeTab === 'appearance' && (
              <section aria-labelledby="theme-section-heading" className="space-y-3">
                <div>
                  <h3 id="theme-section-heading" className="text-sm font-semibold">
                    Theme
                  </h3>
                  <p className="text-xs text-[var(--text-muted)] mt-0.5">
                    Saved locally in your browser. System tracks your OS preference automatically.
                  </p>
                </div>
                <div role="radiogroup" aria-labelledby="theme-section-heading" className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  {themeOptions.map((opt) => {
                    const selected = themePreference === opt.id;
                    return (
                      <button
                        key={opt.id}
                        type="button"
                        role="radio"
                        aria-checked={selected}
                        onClick={() => onThemeChange(opt.id)}
                        className={`min-h-20 p-3.5 rounded-xl border text-left transition flex flex-col gap-1.5 cursor-pointer ${
                          selected
                            ? 'bg-[var(--accent-soft)] border-[var(--accent-bg)] text-[var(--text-primary)]'
                            : 'bg-[var(--bg-surface-alt)] border-[var(--border-subtle)] hover:bg-[var(--bg-surface-hover)] text-[var(--text-secondary)]'
                        }`}
                      >
                        <div className="flex items-center justify-between w-full">
                          <span className={selected ? 'text-[var(--accent-soft-text)]' : 'text-[var(--text-muted)]'}>
                            {opt.icon}
                          </span>
                          {selected && <Check size={16} className="text-[var(--accent-soft-text)]" aria-hidden="true" />}
                        </div>
                        <div className="font-semibold text-sm">{opt.label}</div>
                        <div className="text-xs text-[var(--text-muted)] leading-snug">{opt.description}</div>
                      </button>
                    );
                  })}
                </div>
              </section>
            )}

            {activeTab === 'data' && (
              <div className="space-y-5">
                <section className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-alt)] p-4 space-y-3">
                  <div>
                    <h3 className="text-sm font-semibold">JSON Backup & Restore</h3>
                    <p className="text-xs text-[var(--text-muted)] mt-0.5 leading-relaxed">
                      Export your workspace ({tileCount} tiles) and theme preference to a JSON file. Backups never include credentials or personal data.
                    </p>
                  </div>
                  <div className="flex flex-wrap gap-2.5">
                    <button
                      type="button"
                      onClick={onExportBackup}
                      className="min-h-11 px-4 rounded-xl bg-[var(--accent-bg)] hover:bg-[var(--accent-bg-hover)] text-[var(--accent-text)] text-xs sm:text-sm font-semibold inline-flex items-center gap-2 transition cursor-pointer"
                    >
                      <Download size={16} aria-hidden="true" />
                      Export Backup JSON
                    </button>
                    <input
                      ref={backupInputRef}
                      type="file"
                      accept=".json,application/json"
                      onChange={handleBackupFileChange}
                      className="hidden"
                      aria-label="Import backup JSON file"
                    />
                    <button
                      type="button"
                      onClick={() => backupInputRef.current?.click()}
                      className="min-h-11 px-4 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-hover)] text-[var(--text-primary)] text-xs sm:text-sm font-medium inline-flex items-center gap-2 transition cursor-pointer"
                    >
                      <Upload size={16} aria-hidden="true" />
                      Restore from JSON
                    </button>
                  </div>
                </section>

                <section className="rounded-xl border border-[var(--danger-border)] bg-[var(--danger-bg)] p-4 space-y-3">
                  <div>
                    <h3 className="text-sm font-semibold text-[var(--danger-text)]">Clear Local Data</h3>
                    <p className="text-xs text-[var(--text-secondary)] mt-0.5 leading-relaxed">
                      Removes your saved canvas, resets view settings to defaults, and clears local diagnostics from browser storage.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setConfirmClearData(true)}
                    className="min-h-11 px-4 rounded-xl bg-rose-600 hover:bg-rose-500 text-white text-xs sm:text-sm font-semibold inline-flex items-center gap-2 transition cursor-pointer"
                  >
                    <Trash2 size={16} aria-hidden="true" />
                    Clear Saved Workspace
                  </button>
                </section>
              </div>
            )}

            {activeTab === 'diagnostics' && (
              <div className="space-y-4">
                <div className="space-y-2">
                  <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                    <span className="font-semibold text-[var(--text-primary)]">
                      Local Error & Warning Log ({entries.length} {entries.length === 1 ? 'entry' : 'entries'})
                    </span>
                    <span className="text-[var(--text-muted)] font-mono">
                      {(storageBytes / 1024).toFixed(1)} KB / {(MAX_DIAGNOSTICS_BYTES / 1024).toFixed(0)} KB
                    </span>
                  </div>
                  <div className="w-full h-2 rounded-full bg-[var(--bg-surface-hover)] overflow-hidden" aria-hidden="true">
                    <div
                      className="h-full bg-[var(--accent-bg)] transition-all"
                      style={{ width: `${storagePct}%` }}
                    />
                  </div>
                  <p className="text-xs text-[var(--text-muted)]">
                    Stored strictly on this device. Oldest entries are removed automatically above 500 KB. Recurring entries are deduplicated.
                  </p>
                </div>

                <div className="flex flex-wrap gap-2">
                  <button
                    type="button"
                    disabled={entries.length === 0}
                    onClick={handleCopyLogs}
                    className="min-h-11 px-3.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-alt)] hover:bg-[var(--bg-surface-hover)] disabled:opacity-45 text-xs font-medium inline-flex items-center gap-1.5 transition cursor-pointer"
                  >
                    <Copy size={15} aria-hidden="true" />
                    {selectedLogIds.size > 0 ? `Copy (${selectedLogIds.size})` : 'Copy All'}
                  </button>
                  <button
                    type="button"
                    disabled={entries.length === 0}
                    onClick={handleDownloadLogs}
                    className="min-h-11 px-3.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-alt)] hover:bg-[var(--bg-surface-hover)] disabled:opacity-45 text-xs font-medium inline-flex items-center gap-1.5 transition cursor-pointer"
                  >
                    <Download size={15} aria-hidden="true" />
                    Download JSON
                  </button>
                  <button
                    type="button"
                    disabled={entries.length === 0}
                    onClick={handleShareLogs}
                    className="min-h-11 px-3.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-alt)] hover:bg-[var(--bg-surface-hover)] disabled:opacity-45 text-xs font-medium inline-flex items-center gap-1.5 transition cursor-pointer"
                  >
                    <Share2 size={15} aria-hidden="true" />
                    Share
                  </button>
                  <button
                    type="button"
                    disabled={entries.length === 0}
                    onClick={() => setConfirmClearLogs(true)}
                    className="min-h-11 px-3.5 rounded-xl border border-[var(--danger-border)] bg-[var(--danger-bg)] text-[var(--danger-text)] disabled:opacity-45 text-xs font-medium inline-flex items-center gap-1.5 transition cursor-pointer ml-auto"
                  >
                    <Trash2 size={15} aria-hidden="true" />
                    Clear Logs
                  </button>
                </div>

                {entries.length === 0 ? (
                  <div className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-alt)] p-6 text-center text-xs text-[var(--text-muted)]">
                    No errors or warnings recorded yet.
                  </div>
                ) : (
                  <ul className="space-y-2 max-h-64 overflow-y-auto pr-1">
                    {entries.map((entry) => {
                      const checked = selectedLogIds.has(entry.id);
                      return (
                        <li
                          key={entry.id}
                          className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-alt)] p-3 text-xs space-y-1.5"
                        >
                          <div className="flex items-start gap-2.5">
                            <input
                              type="checkbox"
                              checked={checked}
                              onChange={() => toggleLogSelection(entry.id)}
                              aria-label={`Select log entry from ${entry.source}`}
                              className="mt-0.5 w-4 h-4 accent-[var(--accent-bg)] cursor-pointer shrink-0"
                            />
                            <div className="flex-1 min-w-0">
                              <div className="flex flex-wrap items-center gap-2">
                                <span
                                  className={`px-1.5 py-0.5 rounded font-semibold uppercase text-[10px] ${
                                    entry.level === 'error'
                                      ? 'bg-[var(--danger-bg)] text-[var(--danger-text)] border border-[var(--danger-border)]'
                                      : 'bg-[var(--warn-bg)] text-[var(--warn-text)] border border-[var(--warn-border)]'
                                  }`}
                                >
                                  {entry.level}
                                </span>
                                <span className="font-mono font-semibold text-[var(--text-primary)]">{entry.source}</span>
                                {entry.count > 1 && (
                                  <span className="font-mono text-[var(--text-muted)]">×{entry.count}</span>
                                )}
                              </div>
                              <p className="mt-1 text-[var(--text-secondary)] break-words">{entry.message}</p>
                              <p className="mt-1 text-[10px] text-[var(--text-muted)] font-mono">
                                First: {entry.firstSeen} · Last: {entry.lastSeen}
                              </p>
                            </div>
                          </div>
                        </li>
                      );
                    })}
                  </ul>
                )}
              </div>
            )}

            {activeTab === 'about' && (
              <div className="space-y-4">
                <section className="rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface-alt)] p-4 space-y-3">
                  <div className="flex items-center justify-between gap-3 flex-wrap">
                    <div>
                      <h3 className="text-base font-bold">{APP_NAME}</h3>
                      <p className="text-xs text-[var(--text-muted)]">
                        Modular 2D drag-and-drop SVG road editor for driving simulation
                      </p>
                    </div>
                    <span className="px-2.5 py-1 rounded-full border border-[var(--border-subtle)] bg-[var(--bg-surface)] text-xs font-mono font-semibold">
                      v{APP_VERSION}
                    </span>
                  </div>

                  <div className="flex flex-wrap gap-2 pt-1">
                    <a
                      href={REPO_URL}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="min-h-11 px-3.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-hover)] text-xs font-medium inline-flex items-center gap-1.5 transition"
                    >
                      GitHub Repository
                      <ExternalLink size={14} aria-hidden="true" />
                    </a>
                    <a
                      href={RELEASES_URL}
                      target="_blank"
                      rel="noopener noreferrer"
                      className="min-h-11 px-3.5 rounded-xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-hover)] text-xs font-medium inline-flex items-center gap-1.5 transition"
                    >
                      Releases
                      <ExternalLink size={14} aria-hidden="true" />
                    </a>
                  </div>

                  <div className="pt-2 border-t border-[var(--border-subtle)] flex items-start gap-2 text-xs text-[var(--text-muted)]">
                    <ShieldCheck size={16} className="shrink-0 mt-0.5 text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                    <span>
                      Runs entirely in your browser. No accounts, no tracking, no API keys, and no external data uploads.
                    </span>
                  </div>
                </section>

                {/* Support Card */}
                <section className="rounded-xl border border-[var(--accent-border)] bg-[var(--accent-soft)] p-4 space-y-3">
                  <div className="flex items-center gap-2">
                    <Coffee size={18} className="text-[var(--accent-soft-text)]" aria-hidden="true" />
                    <h3 className="text-sm font-bold text-[var(--text-primary)]">Support</h3>
                  </div>
                  <p className="text-sm text-[var(--text-secondary)]">
                    Found this useful? A coffee goes a long way ☕
                  </p>
                  <a
                    href={KOFI_URL}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="min-h-11 px-4 rounded-xl bg-[var(--accent-bg)] hover:bg-[var(--accent-bg-hover)] text-[var(--accent-text)] text-sm font-semibold inline-flex items-center gap-2 transition"
                  >
                    <Coffee size={16} aria-hidden="true" />
                    Buy Me a Coffee
                    <ExternalLink size={14} aria-hidden="true" />
                  </a>
                </section>
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Confirm Restore Backup */}
      <ConfirmDialog
        isOpen={pendingBackup !== null}
        title="Restore Backup?"
        message={
          pendingBackup
            ? `Validated ${pendingBackup.sourceFormat === 'backup' ? 'workspace backup' : 'road map'} with ${pendingBackup.tileCount} tile${pendingBackup.tileCount === 1 ? '' : 's'}.${
                pendingBackupWarnings.length > 0 ? ` (${pendingBackupWarnings.length} adjustment${pendingBackupWarnings.length === 1 ? '' : 's'} noted.)` : ''
              } This will replace your current canvas.`
            : ''
        }
        confirmLabel="Restore Workspace"
        onCancel={() => {
          setPendingBackup(null);
          setPendingBackupWarnings([]);
        }}
        onConfirm={() => {
          if (pendingBackup) {
            onApplyBackup(pendingBackup);
          }
          setPendingBackup(null);
          setPendingBackupWarnings([]);
        }}
      />

      {/* Confirm Clear Workspace */}
      <ConfirmDialog
        isOpen={confirmClearData}
        title="Clear All Local Data?"
        message="This will remove your saved road tiles, reset your viewport, reset your theme to Light, and clear local diagnostics."
        confirmLabel="Clear Data"
        variant="danger"
        onCancel={() => setConfirmClearData(false)}
        onConfirm={() => {
          setConfirmClearData(false);
          onClearAllData();
          setSelectedLogIds(new Set());
          setEntries([]);
        }}
      />

      {/* Confirm Clear Diagnostics Logs */}
      <ConfirmDialog
        isOpen={confirmClearLogs}
        title="Clear Diagnostics Logs?"
        message="All locally recorded error and warning entries will be permanently removed from this browser."
        confirmLabel="Clear Logs"
        variant="danger"
        onCancel={() => setConfirmClearLogs(false)}
        onConfirm={() => {
          clearDiagnosticEntries();
          setSelectedLogIds(new Set());
          setEntries([]);
          setConfirmClearLogs(false);
          onNotify('success', 'Diagnostics logs cleared.');
        }}
      />
    </>
  );
};
