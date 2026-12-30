import React from 'react';
import { MiddleLineType, PlacedTile } from '../types/road';
import { findTileDef } from '../utils/geometry';
import { RotateCw, Copy, Trash2, Compass, Layers, Info, Sliders, CheckSquare, ShieldAlert } from 'lucide-react';

interface PropertyPanelProps {
  selectedTile: PlacedTile | null;
  totalTilesCount: number;
  onUpdateTile: (tile: PlacedTile) => void;
  onDeleteTile: (id: string) => void;
  onDuplicateTile: (tile: PlacedTile) => void;
}

export const PropertyPanel: React.FC<PropertyPanelProps> = ({
  selectedTile,
  totalTilesCount,
  onUpdateTile,
  onDeleteTile,
  onDuplicateTile,
}) => {
  const def = selectedTile ? findTileDef(selectedTile.typeId) : null;

  if (!selectedTile || !def) {
    return (
      <aside
        aria-label="Road inspector"
        className="w-full md:w-64 lg:w-80 shrink-0 h-full bg-[var(--bg-surface)] border-l border-[var(--border-subtle)] p-4 flex flex-col justify-between z-20 select-none text-[var(--text-secondary)]"
      >
        <div>
          <h3 className="text-xs font-bold text-[var(--text-primary)] uppercase tracking-wider mb-3 flex items-center gap-1.5">
            <Info size={14} className="text-[var(--accent-soft-text)]" aria-hidden="true" />
            Road Inspector
          </h3>
          <p className="text-xs text-[var(--text-muted)] leading-relaxed">
            Click on any placed tile on the canvas to inspect its properties, customize middle lines, lane count, road width, barricades, rotate, or delete it.
          </p>
        </div>

        <div className="bg-[var(--bg-surface-alt)] p-3 rounded-xl border border-[var(--border-subtle)] text-xs space-y-2">
          <div className="flex justify-between items-center text-[var(--text-secondary)]">
            <span>Total Placed Tiles:</span>
            <span className="font-mono font-bold text-[var(--accent-soft-text)]">{totalTilesCount}</span>
          </div>
          <div className="text-[11px] text-[var(--text-muted)] leading-snug">
            Shortcuts: <br />
            <span className="text-[var(--text-primary)] font-mono">R</span> - Rotate 90°
            <br />
            <span className="text-[var(--text-primary)] font-mono">Del</span> - Delete tile
            <br />
            <span className="text-[var(--text-primary)] font-mono">D</span> - Duplicate
            <br />
            <span className="text-[var(--text-primary)] font-mono">Middle-drag</span> - Pan view
          </div>
        </div>
      </aside>
    );
  }

  const isStraightTile = selectedTile.typeId === 'straight' || selectedTile.typeId.includes('straight');

  return (
    <aside
      aria-label="Road inspector"
      className="w-full md:w-64 lg:w-80 shrink-0 h-full bg-[var(--bg-surface)] border-l border-[var(--border-subtle)] p-4 flex flex-col justify-between z-20 select-none text-[var(--text-secondary)] overflow-y-auto"
    >
      <div className="space-y-4">
        {/* Header */}
        <div className="border-b border-[var(--border-subtle)] pb-3">
          <span className="text-[10px] font-bold uppercase tracking-wider text-[var(--accent-soft-text)] bg-[var(--accent-soft)] border border-[var(--accent-border)] px-2 py-0.5 rounded-full">
            {def.category}
          </span>
          <h3 className="text-base font-bold text-[var(--text-primary)] mt-1.5">{def.name}</h3>
          <p className="text-xs text-[var(--text-muted)] mt-1 leading-normal">{def.description}</p>
        </div>

        {/* Position & Orientation Controls */}
        <div className="space-y-3">
          <h4 className="text-xs font-semibold text-[var(--text-primary)] flex items-center gap-1.5">
            <Compass size={14} className="text-[var(--accent-soft-text)]" aria-hidden="true" />
            Position &amp; Orientation
          </h4>

          <div className="grid grid-cols-2 gap-2 text-xs">
            <label className="bg-[var(--bg-surface-alt)] p-2 rounded-lg border border-[var(--border-subtle)] block">
              <span className="text-[var(--text-muted)] text-[10px] block">Grid X</span>
              <input
                type="number"
                value={selectedTile.gridX}
                onChange={(e) => {
                  const val = parseInt(e.target.value, 10);
                  onUpdateTile({ ...selectedTile, gridX: Number.isFinite(val) ? val : 0 });
                }}
                className="w-full bg-transparent font-mono font-bold text-[var(--text-primary)] focus:outline-none"
              />
            </label>
            <label className="bg-[var(--bg-surface-alt)] p-2 rounded-lg border border-[var(--border-subtle)] block">
              <span className="text-[var(--text-muted)] text-[10px] block">Grid Y</span>
              <input
                type="number"
                value={selectedTile.gridY}
                onChange={(e) => {
                  const val = parseInt(e.target.value, 10);
                  onUpdateTile({ ...selectedTile, gridY: Number.isFinite(val) ? val : 0 });
                }}
                className="w-full bg-transparent font-mono font-bold text-[var(--text-primary)] focus:outline-none"
              />
            </label>
          </div>

          {/* Rotation buttons */}
          <div className="flex items-center justify-between bg-[var(--bg-surface-alt)] p-2 rounded-lg border border-[var(--border-subtle)] text-xs">
            <span className="text-[var(--text-secondary)]">Rotation</span>
            <div className="flex items-center gap-2">
              <span className="font-mono font-bold text-[var(--accent-soft-text)]">{selectedTile.rotation}°</span>
              <button
                type="button"
                aria-label="Rotate tile 90 degrees"
                onClick={() =>
                  onUpdateTile({
                    ...selectedTile,
                    rotation: (selectedTile.rotation + 90) % 360,
                  })
                }
                className="p-1.5 bg-[var(--bg-surface-hover)] hover:opacity-90 text-[var(--text-primary)] rounded-md transition cursor-pointer"
                title="Rotate 90°"
              >
                <RotateCw size={14} aria-hidden="true" />
              </button>
            </div>
          </div>
        </div>

        {/* Road Options & Features */}
        <div className="space-y-3 bg-[var(--bg-surface-alt)] p-3 rounded-xl border border-[var(--border-subtle)] text-xs">
          <h4 className="font-semibold text-[var(--text-primary)] flex items-center gap-1.5 border-b border-[var(--border-subtle)] pb-2">
            <Sliders size={14} className="text-[var(--accent-soft-text)]" aria-hidden="true" />
            Road Options &amp; Customization
          </h4>

          {/* Has Middle Line Checkbox */}
          <label className="flex items-center justify-between text-[var(--text-secondary)] cursor-pointer pt-1">
            <span className="flex items-center gap-1.5">
              <CheckSquare size={13} className="text-[var(--accent-soft-text)]" aria-hidden="true" />
              Middle Line / Marking
            </span>
            <input
              type="checkbox"
              checked={selectedTile.hasMiddleLine !== false}
              onChange={(e) => onUpdateTile({ ...selectedTile, hasMiddleLine: e.target.checked })}
              className="w-4 h-4 accent-[var(--accent-bg)] rounded cursor-pointer"
            />
          </label>

          {/* Middle Line Type */}
          {selectedTile.hasMiddleLine !== false && (
            <div className="space-y-1 pl-2 border-l-2 border-[var(--accent-border)] my-1">
              <label htmlFor="middle-line-style" className="text-[10px] text-[var(--text-muted)] block font-medium">
                Middle Line Style:
              </label>
              <select
                id="middle-line-style"
                value={selectedTile.middleLineType || 'dashed'}
                onChange={(e) => onUpdateTile({ ...selectedTile, middleLineType: e.target.value as MiddleLineType })}
                className="w-full bg-[var(--bg-surface)] border border-[var(--border-subtle)] text-[var(--text-primary)] rounded px-2 py-1.5 text-xs focus:outline-none focus:border-[var(--accent-bg)]"
              >
                <option value="dashed">Dashed White Line</option>
                <option value="solid">Solid White Line</option>
                <option value="double_yellow">Double Yellow Line</option>
                <option value="divided">Divided Median (Grass/Concrete)</option>
              </select>
            </div>
          )}

          {/* Lane Mode / Direction */}
          <div className="space-y-1.5 pt-1">
            <span className="text-[10px] text-[var(--text-muted)] block font-medium">Road Direction / Lane Count:</span>
            <div className="grid grid-cols-3 gap-1">
              {(['standard', 'one_way', 'two_way'] as const).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  aria-pressed={(selectedTile.laneMode || 'standard') === mode}
                  onClick={() => onUpdateTile({ ...selectedTile, laneMode: mode })}
                  className={`py-1.5 text-[11px] rounded font-medium transition border cursor-pointer ${
                    (selectedTile.laneMode || 'standard') === mode
                      ? 'bg-[var(--accent-bg)] border-[var(--accent-bg)] text-white'
                      : 'bg-[var(--bg-surface)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)]'
                  }`}
                >
                  {mode === 'standard' ? 'Standard' : mode === 'one_way' ? 'One-Way' : 'Two-Way'}
                </button>
              ))}
            </div>
          </div>

          {/* Is Narrow Checkbox */}
          <label className="flex items-center justify-between text-[var(--text-secondary)] cursor-pointer pt-1">
            <span>Narrow Road Width</span>
            <input
              type="checkbox"
              checked={!!selectedTile.isNarrow}
              onChange={(e) => onUpdateTile({ ...selectedTile, isNarrow: e.target.checked })}
              className="w-4 h-4 accent-[var(--accent-bg)] rounded cursor-pointer"
            />
          </label>

          {/* Start & End Blocked Barricades */}
          <div className="pt-2 border-t border-[var(--border-subtle)] space-y-1.5">
            <span className="text-[10px] text-[var(--text-muted)] font-semibold flex items-center gap-1">
              <ShieldAlert size={12} className="text-amber-500" aria-hidden="true" />
              Dead End Barricades:
            </span>
            <div className="grid grid-cols-2 gap-2">
              <label className="flex items-center gap-2 text-[11px] text-[var(--text-secondary)] cursor-pointer bg-[var(--bg-surface)] px-2 py-1.5 rounded border border-[var(--border-subtle)]">
                <input
                  type="checkbox"
                  checked={!!selectedTile.startBlocked}
                  onChange={(e) => onUpdateTile({ ...selectedTile, startBlocked: e.target.checked })}
                  className="w-3.5 h-3.5 accent-rose-500 rounded cursor-pointer"
                />
                <span>Block {def.ports[0] ? `Port 1 (${def.ports[0].dir})` : 'Start'}</span>
              </label>

              <label className="flex items-center gap-2 text-[11px] text-[var(--text-secondary)] cursor-pointer bg-[var(--bg-surface)] px-2 py-1.5 rounded border border-[var(--border-subtle)]">
                <input
                  type="checkbox"
                  checked={!!selectedTile.endBlocked}
                  onChange={(e) => onUpdateTile({ ...selectedTile, endBlocked: e.target.checked })}
                  className="w-3.5 h-3.5 accent-rose-500 rounded cursor-pointer"
                />
                <span>Block {def.ports[1] ? `Port 2 (${def.ports[1].dir})` : 'End'}</span>
              </label>

              {def.ports.length >= 3 && (
                <label className="flex items-center gap-2 text-[11px] text-[var(--text-secondary)] cursor-pointer bg-[var(--bg-surface)] px-2 py-1.5 rounded border border-[var(--border-subtle)]">
                  <input
                    type="checkbox"
                    checked={!!selectedTile.port3Blocked}
                    onChange={(e) => onUpdateTile({ ...selectedTile, port3Blocked: e.target.checked })}
                    className="w-3.5 h-3.5 accent-rose-500 rounded cursor-pointer"
                  />
                  <span>Block Port 3 ({def.ports[2].dir})</span>
                </label>
              )}

              {def.ports.length >= 4 && (
                <label className="flex items-center gap-2 text-[11px] text-[var(--text-secondary)] cursor-pointer bg-[var(--bg-surface)] px-2 py-1.5 rounded border border-[var(--border-subtle)]">
                  <input
                    type="checkbox"
                    checked={!!selectedTile.port4Blocked}
                    onChange={(e) => onUpdateTile({ ...selectedTile, port4Blocked: e.target.checked })}
                    className="w-3.5 h-3.5 accent-rose-500 rounded cursor-pointer"
                  />
                  <span>Block Port 4 ({def.ports[3].dir})</span>
                </label>
              )}
            </div>
          </div>

          {/* Bézier Curvature Offset */}
          {isStraightTile && (
            <div className="pt-2 border-t border-[var(--border-subtle)] space-y-1">
              <div className="flex items-center justify-between text-[11px]">
                <label htmlFor="bezier-offset-range" className="text-[var(--text-secondary)] font-medium">
                  Bézier Curve Offset
                </label>
                <span className="font-mono text-[var(--accent-soft-text)]">{selectedTile.bezierOffset || 0}px</span>
              </div>
              <input
                id="bezier-offset-range"
                type="range"
                min="-80"
                max="80"
                step="2"
                value={selectedTile.bezierOffset || 0}
                onChange={(e) =>
                  onUpdateTile({
                    ...selectedTile,
                    bezierOffset: parseInt(e.target.value, 10) || 0,
                  })
                }
                className="w-full accent-[var(--accent-bg)] h-1.5 bg-[var(--bg-surface-hover)] rounded-lg cursor-pointer"
              />
              <div className="flex justify-between items-center text-[10px] text-[var(--text-muted)] pt-0.5">
                <span>Left (-80)</span>
                <button
                  type="button"
                  onClick={() => onUpdateTile({ ...selectedTile, bezierOffset: 0 })}
                  className="text-[var(--accent-soft-text)] hover:underline cursor-pointer"
                >
                  Reset
                </button>
                <span>Right (+80)</span>
              </div>
            </div>
          )}
        </div>

        {/* Connection Ports Info */}
        <div className="space-y-2">
          <h4 className="text-xs font-semibold text-[var(--text-primary)] flex items-center gap-1.5">
            <Layers size={14} className="text-emerald-600 dark:text-emerald-400" aria-hidden="true" />
            Connection Ports ({def.ports.length})
          </h4>
          <div className="space-y-1">
            {def.ports.map((port) => (
              <div
                key={port.id}
                className="flex items-center justify-between text-[11px] bg-[var(--bg-surface-alt)] px-2.5 py-1.5 rounded-md border border-[var(--border-subtle)] text-[var(--text-secondary)]"
              >
                <span>
                  Port <strong className="text-[var(--text-primary)]">{port.id}</strong> ({port.dir})
                </span>
                <span className="text-emerald-600 dark:text-emerald-400 font-mono">
                  {selectedTile.isNarrow ? '64px Road' : '100px Road'}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Action Buttons */}
      <div className="pt-4 border-t border-[var(--border-subtle)] space-y-2 mt-4">
        <button
          type="button"
          onClick={() => onDuplicateTile(selectedTile)}
          className="w-full min-h-10 py-2 bg-[var(--bg-surface-alt)] hover:bg-[var(--bg-surface-hover)] border border-[var(--border-subtle)] text-[var(--text-primary)] rounded-xl text-xs font-semibold flex items-center justify-center gap-2 transition cursor-pointer"
        >
          <Copy size={15} aria-hidden="true" />
          Duplicate Tile
        </button>

        <button
          type="button"
          onClick={() => onDeleteTile(selectedTile.id)}
          className="w-full min-h-10 py-2 bg-[var(--danger-bg)] hover:opacity-90 text-[var(--danger-text)] rounded-xl text-xs font-semibold flex items-center justify-center gap-2 transition border border-[var(--danger-border)] cursor-pointer"
        >
          <Trash2 size={15} aria-hidden="true" />
          Delete Tile
        </button>
      </div>
    </aside>
  );
};
