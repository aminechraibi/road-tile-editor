import React from 'react';
import { AlertTriangle, RotateCcw } from 'lucide-react';
import { logError } from '../utils/diagnosticsLogger';

interface ErrorBoundaryState {
  hasError: boolean;
  message: string;
}

export class ErrorBoundary extends React.Component<{ children: React.ReactNode }, ErrorBoundaryState> {
  declare props: { children: React.ReactNode };
  declare setState: (next: Partial<ErrorBoundaryState>) => void;
  state: ErrorBoundaryState = { hasError: false, message: '' };

  static getDerivedStateFromError(error: Error): ErrorBoundaryState {
    return {
      hasError: true,
      message: error?.message || 'An unexpected rendering error occurred.',
    };
  }

  componentDidCatch(error: Error, info: { componentStack?: string }): void {
    logError('ErrorBoundary', error, info.componentStack || 'React render failure');
  }

  handleReload = (): void => {
    this.setState({ hasError: false, message: '' });
    window.location.reload();
  };

  render(): React.ReactNode {
    if (!this.state.hasError) return this.props.children;

    return (
      <div
        role="alert"
        className="min-h-screen flex items-center justify-center p-6 bg-[var(--bg-app)] text-[var(--text-primary)]"
      >
        <div className="max-w-md w-full rounded-2xl border border-[var(--border-subtle)] bg-[var(--bg-surface)] p-6 shadow-xl space-y-4">
          <div className="flex items-center gap-3">
            <div className="p-2.5 rounded-xl bg-[var(--danger-bg)] border border-[var(--danger-border)] text-[var(--danger-text)]">
              <AlertTriangle size={20} aria-hidden="true" />
            </div>
            <div>
              <h1 className="text-base font-bold">Something went wrong</h1>
              <p className="text-xs text-[var(--text-muted)]">The error was recorded locally in Diagnostics.</p>
            </div>
          </div>
          <p className="text-sm text-[var(--text-secondary)] break-words">{this.state.message}</p>
          <button
            type="button"
            onClick={this.handleReload}
            className="min-h-11 px-4 rounded-xl bg-[var(--accent-bg)] hover:bg-[var(--accent-bg-hover)] text-[var(--accent-text)] text-sm font-semibold inline-flex items-center gap-2 transition cursor-pointer"
          >
            <RotateCcw size={16} aria-hidden="true" />
            Reload Editor
          </button>
        </div>
      </div>
    );
  }
}
