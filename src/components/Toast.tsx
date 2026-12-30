import React, { useEffect } from 'react';
import { CheckCircle2, AlertTriangle, Info, X } from 'lucide-react';

export interface ToastMessage {
  id: number;
  kind: 'info' | 'success' | 'error';
  text: string;
}

interface ToastProps {
  toast: ToastMessage | null;
  onDismiss: () => void;
}

export const Toast: React.FC<ToastProps> = ({ toast, onDismiss }) => {
  useEffect(() => {
    if (!toast) return;
    const timer = window.setTimeout(onDismiss, 4500);
    return () => window.clearTimeout(timer);
  }, [toast, onDismiss]);

  if (!toast) return null;

  const toneClasses =
    toast.kind === 'success'
      ? 'bg-[var(--success-bg)] border-[var(--success-border)] text-[var(--success-text)]'
      : toast.kind === 'error'
      ? 'bg-[var(--danger-bg)] border-[var(--danger-border)] text-[var(--danger-text)]'
      : 'bg-[var(--bg-surface)] border-[var(--border-subtle)] text-[var(--text-primary)]';

  const Icon = toast.kind === 'success' ? CheckCircle2 : toast.kind === 'error' ? AlertTriangle : Info;

  return (
    <div
      role="status"
      aria-live="polite"
      className={`fixed bottom-5 left-1/2 -translate-x-1/2 z-[80] max-w-md w-[calc(100%-2rem)] rounded-xl border px-4 py-3 shadow-xl flex items-center gap-3 text-sm ${toneClasses}`}
    >
      <Icon size={18} className="shrink-0" aria-hidden="true" />
      <span className="flex-1 leading-snug">{toast.text}</span>
      <button
        type="button"
        onClick={onDismiss}
        aria-label="Dismiss notification"
        className="min-h-8 min-w-8 inline-flex items-center justify-center rounded-lg hover:opacity-75 cursor-pointer"
      >
        <X size={16} aria-hidden="true" />
      </button>
    </div>
  );
};
