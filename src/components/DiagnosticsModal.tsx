import React, { useEffect } from 'react';
import { PlacedTile } from '../types/road';
import { runNetworkDiagnostics, NetworkDiagnostics } from '../utils/geometry';
import { TILE_DEFINITIONS } from '../utils/tileDefinitions';
import { CheckCircle2, AlertTriangle, XCircle, Wrench, RefreshCw, Layers, Link2, ShieldAlert, X } from 'lucide-react';

interface DiagnosticsModalProps {
  isOpen: boolean;
  tiles: PlacedTile[];
  onClose: () => void;
  onSelectTile: (id: string) => void;
  onAutoFix: () => void;
}

export const DiagnosticsModal: React.FC<DiagnosticsModalProps> = ({
  isOpen,
  tiles,
  onClose,
  onSelectTile,
  onAutoFix,
}) => {
  useEffect(() => {
    if (!isOpen) return;
    const handleKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('keydown', handleKey);
    return () => window.removeEventListener('keydown', handleKey);
  }, [isOpen, onClose]);

  if (!isOpen) return null;

  const diag: NetworkDiagnostics = runNetworkDiagnostics(tiles);

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/60 backdrop-blur-sm p-4"
      role="dialog"
      aria-modal="true"
      aria-labelledby="diagnostics-modal-title"
      onMouseDown={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-primary)] rounded-2xl w-full max-w-2xl shadow-2xl overflow-hidden flex flex-col max-h-[85vh]">
        {/* Modal Header */}
        <div className="px-6 py-4 bg-[var(--bg-surface)] border-b border-[var(--border-subtle)] flex items-center justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="p-2 bg-[var(--accent-soft)] border border-[var(--accent-border)] rounded-xl text-[var(--accent-soft-text)]">
              <RefreshCw size={20} aria-hidden="true" />
            </div>
            <div>
              <h2 id="diagnostics-modal-title" className="text-lg font-semibold">
                Road Network Connectivity &amp; Collision Tests
              </h2>
              <p className="text-xs text-[var(--text-muted)]">
                Automated diagnostic validation suite for driving simulation maps
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label="Close network diagnostics"
            className="min-h-11 min-w-11 inline-flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] rounded-xl transition cursor-pointer"
          >
            <X size={20} aria-hidden="true" />
          </button>
        </div>

        {/* Modal Body */}
        <div className="p-6 overflow-y-auto space-y-6 flex-1 text-sm">
          {/* Status Summary Banner */}
          <div
            className={`p-4 rounded-xl border flex items-start gap-4 ${
              diag.isValidCircuit
                ? 'bg-[var(--success-bg)] border-[var(--success-border)] text-[var(--success-text)]'
                : diag.collisions.length > 0
                ? 'bg-[var(--danger-bg)] border-[var(--danger-border)] text-[var(--danger-text)]'
                : 'bg-[var(--warn-bg)] border-[var(--warn-border)] text-[var(--warn-text)]'
            }`}
          >
            {diag.isValidCircuit ? (
              <CheckCircle2 size={24} className="shrink-0 mt-0.5" aria-hidden="true" />
            ) : diag.collisions.length > 0 ? (
              <XCircle size={24} className="shrink-0 mt-0.5" aria-hidden="true" />
            ) : (
              <AlertTriangle size={24} className="shrink-0 mt-0.5" aria-hidden="true" />
            )}
            <div>
              <h3 className="font-semibold text-base mb-1">
                {diag.isValidCircuit
                  ? 'All Network Tests Passed Perfectly!'
                  : diag.collisions.length > 0
                  ? `Detected ${diag.collisions.length} Tile Collisions / Overlaps`
                  : `Network Has ${diag.openEndpointsCount} Open Road Ends`}
              </h3>
              <p className="text-xs opacity-90">
                {diag.isValidCircuit
                  ? 'Your road network forms a seamless, continuous driving circuit with 0 tile collisions and 0 open ends.'
                  : diag.collisions.length > 0
                  ? 'Multiple road tiles occupy the exact same grid coordinate. Rotate or reposition tiles to resolve overlap.'
                  : 'Connected ports join seamlessly without gaps. Align adjacent tiles or add end-caps to close remaining endpoints.'}
              </p>
            </div>
          </div>

          {/* Quick Stats Grid */}
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
            <div className="p-3 bg-[var(--bg-surface-alt)] border border-[var(--border-subtle)] rounded-xl">
              <div className="text-xs text-[var(--text-muted)] flex items-center gap-1.5 mb-1">
                <Layers size={14} className="text-[var(--accent-soft-text)]" aria-hidden="true" />
                Total Tiles
              </div>
              <div className="text-xl font-bold">{diag.totalTiles}</div>
            </div>

            <div className="p-3 bg-[var(--bg-surface-alt)] border border-[var(--border-subtle)] rounded-xl">
              <div className="text-xs text-[var(--text-muted)] flex items-center gap-1.5 mb-1">
                <Link2 size={14} className="text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
                Connected Ports
              </div>
              <div className="text-xl font-bold text-emerald-600 dark:text-emerald-400">
                {diag.connectedPortsCount} / {diag.totalPorts}
              </div>
            </div>

            <div className="p-3 bg-[var(--bg-surface-alt)] border border-[var(--border-subtle)] rounded-xl">
              <div className="text-xs text-[var(--text-muted)] flex items-center gap-1.5 mb-1">
                <AlertTriangle size={14} className="text-amber-600 dark:text-amber-400" aria-hidden="true" />
                Open Endpoints
              </div>
              <div className="text-xl font-bold text-amber-600 dark:text-amber-400">{diag.openEndpointsCount}</div>
            </div>

            <div className="p-3 bg-[var(--bg-surface-alt)] border border-[var(--border-subtle)] rounded-xl">
              <div className="text-xs text-[var(--text-muted)] flex items-center gap-1.5 mb-1">
                <ShieldAlert size={14} className="text-rose-600 dark:text-rose-400" aria-hidden="true" />
                Collisions
              </div>
              <div className="text-xl font-bold text-rose-600 dark:text-rose-400">{diag.collisions.length}</div>
            </div>
          </div>

          {/* Collisions Detail List */}
          {diag.collisions.length > 0 && (
            <div className="space-y-2">
              <h4 className="text-xs font-semibold uppercase tracking-wider text-[var(--danger-text)]">
                Tile Overlaps / Collisions
              </h4>
              <div className="bg-[var(--bg-surface-alt)] border border-[var(--border-subtle)] rounded-xl p-3 space-y-2 max-h-40 overflow-y-auto">
                {diag.collisions.map((col, idx) => {
                  const t1 = tiles.find((t) => t.id === col.tileId1);
                  const t2 = tiles.find((t) => t.id === col.tileId2);
                  const def1 = t1 ? TILE_DEFINITIONS.find((d) => d.id === t1.typeId) : null;
                  const def2 = t2 ? TILE_DEFINITIONS.find((d) => d.id === t2.typeId) : null;

                  return (
                    <div
                      key={idx}
                      className="flex flex-wrap items-center justify-between gap-2 text-xs p-2 bg-[var(--bg-surface)] border border-[var(--danger-border)] rounded-lg"
                    >
                      <div className="flex items-center gap-2 text-[var(--text-secondary)]">
                        <span className="text-[var(--danger-text)] font-medium">
                          Cell ({col.gridX}, {col.gridY}):
                        </span>
                        <span>{def1?.name || 'Tile 1'}</span>
                        <span className="text-[var(--text-muted)]">vs</span>
                        <span>{def2?.name || 'Tile 2'}</span>
                      </div>
                      <div className="flex gap-1">
                        <button
                          type="button"
                          onClick={() => {
                            onSelectTile(col.tileId1);
                            onClose();
                          }}
                          className="px-2 py-1 bg-[var(--bg-surface-hover)] text-[var(--accent-soft-text)] rounded transition cursor-pointer"
                        >
                          View #1
                        </button>
                        <button
                          type="button"
                          onClick={() => {
                            onSelectTile(col.tileId2);
                            onClose();
                          }}
                          className="px-2 py-1 bg-[var(--bg-surface-hover)] text-[var(--accent-soft-text)] rounded transition cursor-pointer"
                        >
                          View #2
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          )}

          {/* Unconnected Tiles Detail List */}
          {diag.unconnectedTiles.length > 0 && (
            <div className="space-y-2">
              <h4 className="text-xs font-semibold uppercase tracking-wider text-[var(--warn-text)]">
                Disconnected Isolated Tiles ({diag.unconnectedTiles.length})
              </h4>
              <div className="flex flex-wrap gap-2">
                {diag.unconnectedTiles.map((id) => {
                  const tile = tiles.find((t) => t.id === id);
                  const def = tile ? TILE_DEFINITIONS.find((d) => d.id === tile.typeId) : null;
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => {
                        onSelectTile(id);
                        onClose();
                      }}
                      className="px-2.5 py-1.5 bg-[var(--warn-bg)] border border-[var(--warn-border)] rounded-lg text-xs text-[var(--warn-text)] flex items-center gap-1.5 transition cursor-pointer"
                    >
                      <AlertTriangle size={13} aria-hidden="true" />
                      {def?.name || id} ({tile?.gridX}, {tile?.gridY})
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Modal Footer */}
        <div className="px-6 py-4 bg-[var(--bg-surface-alt)] border-t border-[var(--border-subtle)] flex flex-wrap items-center justify-between gap-2">
          <button
            type="button"
            onClick={onAutoFix}
            className="min-h-11 px-4 py-2 bg-emerald-600 hover:bg-emerald-500 text-white font-semibold text-xs rounded-xl shadow-sm flex items-center gap-2 transition cursor-pointer"
          >
            <Wrench size={15} aria-hidden="true" />
            Auto-Align &amp; Connect Nearest Roads
          </button>
          <button
            type="button"
            onClick={onClose}
            className="min-h-11 px-4 py-2 bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-hover)] border border-[var(--border-subtle)] text-[var(--text-primary)] text-xs rounded-xl font-medium transition cursor-pointer"
          >
            Close Diagnostics
          </button>
        </div>
      </div>
    </div>
  );
};
