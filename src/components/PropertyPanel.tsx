import React from 'react';
import { PlacedTile } from '../types/road';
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
      <aside className="w-80 h-full bg-slate-900 border-l border-slate-800 p-4 flex flex-col justify-between z-20 select-none text-slate-400">
        <div>
          <h3 className="text-xs font-bold text-slate-200 uppercase tracking-wider mb-3 flex items-center gap-1.5">
            <Info size={14} className="text-sky-400" />
            Road Inspector
          </h3>
          <p className="text-xs text-slate-500 leading-relaxed">
            Click on any placed tile on the canvas to inspect its properties, customize middle lines, lane count, road width, barricades, rotate, or delete it.
          </p>
        </div>

        <div className="bg-slate-950/80 p-3 rounded-xl border border-slate-800 text-xs space-y-2">
          <div className="flex justify-between items-center text-slate-400">
            <span>Total Placed Tiles:</span>
            <span className="font-mono font-bold text-sky-400">{totalTilesCount}</span>
          </div>
          <div className="text-[11px] text-slate-500 leading-snug">
            Shortcuts: <br />
            <span className="text-slate-300 font-mono">R</span> - Rotate 90°
            <br />
            <span className="text-slate-300 font-mono">Del</span> - Delete tile
            <br />
            <span className="text-slate-300 font-mono">D</span> - Duplicate
            <br />
            <span className="text-slate-300 font-mono">Middle-drag</span> - Pan view
          </div>
        </div>
      </aside>
    );
  }

  const isStraightTile = selectedTile.typeId === 'straight' || selectedTile.typeId.includes('straight');

  return (
    <aside className="w-80 h-full bg-slate-900 border-l border-slate-800 p-4 flex flex-col justify-between z-20 select-none text-slate-300 overflow-y-auto">
      <div className="space-y-4">
        {/* Header */}
        <div className="border-b border-slate-800 pb-3">
          <span className="text-[10px] font-bold uppercase tracking-wider text-sky-400 bg-sky-950/80 border border-sky-800/60 px-2 py-0.5 rounded-full">
            {def.category}
          </span>
          <h3 className="text-base font-bold text-slate-100 mt-1.5">{def.name}</h3>
          <p className="text-xs text-slate-400 mt-1 leading-normal">{def.description}</p>
        </div>

        {/* Position & Orientation Controls */}
        <div className="space-y-3">
          <h4 className="text-xs font-semibold text-slate-200 flex items-center gap-1.5">
            <Compass size={14} className="text-sky-400" />
            Position & Orientation
          </h4>

          <div className="grid grid-cols-2 gap-2 text-xs">
            <div className="bg-slate-950 p-2 rounded-lg border border-slate-800">
              <span className="text-slate-500 text-[10px] block">Grid X</span>
              <input
                type="number"
                value={selectedTile.gridX}
                onChange={(e) => onUpdateTile({ ...selectedTile, gridX: parseInt(e.target.value) || 0 })}
                className="w-full bg-transparent font-mono font-bold text-slate-200 focus:outline-none"
              />
            </div>
            <div className="bg-slate-950 p-2 rounded-lg border border-slate-800">
              <span className="text-slate-500 text-[10px] block">Grid Y</span>
              <input
                type="number"
                value={selectedTile.gridY}
                onChange={(e) => onUpdateTile({ ...selectedTile, gridY: parseInt(e.target.value) || 0 })}
                className="w-full bg-transparent font-mono font-bold text-slate-200 focus:outline-none"
              />
            </div>
          </div>

          {/* Rotation buttons */}
          <div className="flex items-center justify-between bg-slate-950 p-2 rounded-lg border border-slate-800 text-xs">
            <span className="text-slate-400">Rotation</span>
            <div className="flex items-center gap-2">
              <span className="font-mono font-bold text-sky-400">{selectedTile.rotation}°</span>
              <button
                onClick={() =>
                  onUpdateTile({
                    ...selectedTile,
                    rotation: (selectedTile.rotation + 90) % 360,
                  })
                }
                className="p-1.5 bg-slate-800 hover:bg-slate-700 text-white rounded-md transition"
                title="Rotate 90°"
              >
                <RotateCw size={14} />
              </button>
            </div>
          </div>
        </div>

        {/* Road Options & Features */}
        <div className="space-y-3 bg-slate-950 p-3 rounded-xl border border-slate-800 text-xs">
          <h4 className="font-semibold text-slate-200 flex items-center gap-1.5 border-b border-slate-800/80 pb-2">
            <Sliders size={14} className="text-sky-400" />
            Road Options & Customization
          </h4>

          {/* Has Middle Line Checkbox */}
          <label className="flex items-center justify-between text-slate-300 cursor-pointer hover:text-white pt-1">
            <span className="flex items-center gap-1.5">
              <CheckSquare size={13} className="text-sky-400" />
              Middle Line / Marking
            </span>
            <input
              type="checkbox"
              checked={selectedTile.hasMiddleLine !== false}
              onChange={(e) => onUpdateTile({ ...selectedTile, hasMiddleLine: e.target.checked })}
              className="w-4 h-4 accent-sky-500 rounded cursor-pointer"
            />
          </label>

          {/* Middle Line Type */}
          {selectedTile.hasMiddleLine !== false && (
            <div className="space-y-1 pl-2 border-l-2 border-sky-800/80 my-1">
              <span className="text-[10px] text-slate-400 block font-medium">Middle Line Style:</span>
              <select
                value={selectedTile.middleLineType || 'dashed'}
                onChange={(e) => onUpdateTile({ ...selectedTile, middleLineType: e.target.value as any })}
                className="w-full bg-slate-900 border border-slate-700 text-slate-200 rounded px-2 py-1.5 text-xs focus:outline-none focus:border-sky-500"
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
            <span className="text-[10px] text-slate-400 block font-medium">Road Direction / Lane Count:</span>
            <div className="grid grid-cols-3 gap-1">
              <button
                type="button"
                onClick={() => onUpdateTile({ ...selectedTile, laneMode: 'standard' })}
                className={`py-1.5 text-[11px] rounded font-medium transition border ${
                  (selectedTile.laneMode || 'standard') === 'standard'
                    ? 'bg-sky-600 border-sky-500 text-white'
                    : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200'
                }`}
              >
                Standard
              </button>
              <button
                type="button"
                onClick={() => onUpdateTile({ ...selectedTile, laneMode: 'one_way' })}
                className={`py-1.5 text-[11px] rounded font-medium transition border ${
                  selectedTile.laneMode === 'one_way'
                    ? 'bg-sky-600 border-sky-500 text-white'
                    : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200'
                }`}
              >
                One-Way
              </button>
              <button
                type="button"
                onClick={() => onUpdateTile({ ...selectedTile, laneMode: 'two_way' })}
                className={`py-1.5 text-[11px] rounded font-medium transition border ${
                  selectedTile.laneMode === 'two_way'
                    ? 'bg-sky-600 border-sky-500 text-white'
                    : 'bg-slate-900 border-slate-800 text-slate-400 hover:text-slate-200'
                }`}
              >
                Two-Way
              </button>
            </div>
          </div>

          {/* Is Narrow Checkbox */}
          <label className="flex items-center justify-between text-slate-300 cursor-pointer hover:text-white pt-1">
            <span>Narrow Road Width</span>
            <input
              type="checkbox"
              checked={!!selectedTile.isNarrow}
              onChange={(e) => onUpdateTile({ ...selectedTile, isNarrow: e.target.checked })}
              className="w-4 h-4 accent-sky-500 rounded cursor-pointer"
            />
          </label>

          {/* Start & End Blocked Barricades */}
          <div className="pt-2 border-t border-slate-800/80 space-y-1.5">
            <span className="text-[10px] text-slate-400 font-semibold flex items-center gap-1">
              <ShieldAlert size={12} className="text-amber-400" />
              Dead End Barricades:
            </span>
            <div className="grid grid-cols-2 gap-2">
              <label className="flex items-center gap-2 text-[11px] text-slate-300 cursor-pointer hover:text-white bg-slate-900 px-2 py-1.5 rounded border border-slate-800">
                <input
                  type="checkbox"
                  checked={!!selectedTile.startBlocked}
                  onChange={(e) => onUpdateTile({ ...selectedTile, startBlocked: e.target.checked })}
                  className="w-3.5 h-3.5 accent-rose-500 rounded cursor-pointer"
                />
                <span>Block {def.ports[0] ? `Port 1 (${def.ports[0].dir})` : 'Start'}</span>
              </label>

              <label className="flex items-center gap-2 text-[11px] text-slate-300 cursor-pointer hover:text-white bg-slate-900 px-2 py-1.5 rounded border border-slate-800">
                <input
                  type="checkbox"
                  checked={!!selectedTile.endBlocked}
                  onChange={(e) => onUpdateTile({ ...selectedTile, endBlocked: e.target.checked })}
                  className="w-3.5 h-3.5 accent-rose-500 rounded cursor-pointer"
                />
                <span>Block {def.ports[1] ? `Port 2 (${def.ports[1].dir})` : 'End'}</span>
              </label>

              {def.ports.length >= 3 && (
                <label className="flex items-center gap-2 text-[11px] text-slate-300 cursor-pointer hover:text-white bg-slate-900 px-2 py-1.5 rounded border border-slate-800">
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
                <label className="flex items-center gap-2 text-[11px] text-slate-300 cursor-pointer hover:text-white bg-slate-900 px-2 py-1.5 rounded border border-slate-800">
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
            <div className="pt-2 border-t border-slate-800/80 space-y-1">
              <div className="flex items-center justify-between text-[11px]">
                <span className="text-slate-300 font-medium">Bézier Curve Offset</span>
                <span className="font-mono text-sky-400">{selectedTile.bezierOffset || 0}px</span>
              </div>
              <input
                type="range"
                min="-80"
                max="80"
                step="2"
                value={selectedTile.bezierOffset || 0}
                onChange={(e) =>
                  onUpdateTile({
                    ...selectedTile,
                    bezierOffset: parseInt(e.target.value) || 0,
                  })
                }
                className="w-full accent-sky-400 h-1.5 bg-slate-800 rounded-lg cursor-pointer"
              />
              <div className="flex justify-between items-center text-[10px] text-slate-500 pt-0.5">
                <span>Curve Left (-80)</span>
                <button
                  type="button"
                  onClick={() => onUpdateTile({ ...selectedTile, bezierOffset: 0 })}
                  className="text-sky-400 hover:underline"
                >
                  Reset (Straight)
                </button>
                <span>Curve Right (+80)</span>
              </div>
            </div>
          )}
        </div>

        {/* Connection Ports Info */}
        <div className="space-y-2">
          <h4 className="text-xs font-semibold text-slate-200 flex items-center gap-1.5">
            <Layers size={14} className="text-emerald-400" />
            Connection Ports ({def.ports.length})
          </h4>
          <div className="space-y-1">
            {def.ports.map((port) => (
              <div
                key={port.id}
                className="flex items-center justify-between text-[11px] bg-slate-950 px-2.5 py-1.5 rounded-md border border-slate-800/80 text-slate-400"
              >
                <span>
                  Port <strong className="text-slate-200">{port.id}</strong> ({port.dir})
                </span>
                <span className="text-emerald-400 font-mono">
                  {selectedTile.isNarrow ? '60px Road' : '100px Road'}
                </span>
              </div>
            ))}
          </div>
        </div>
      </div>

      {/* Action Buttons */}
      <div className="pt-4 border-t border-slate-800 space-y-2 mt-4">
        <button
          type="button"
          onClick={() => onDuplicateTile(selectedTile)}
          className="w-full py-2 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-xl text-xs font-semibold flex items-center justify-center gap-2 transition"
        >
          <Copy size={15} />
          Duplicate Tile
        </button>

        <button
          type="button"
          onClick={() => onDeleteTile(selectedTile.id)}
          className="w-full py-2 bg-rose-950/60 hover:bg-rose-900/80 text-rose-300 rounded-xl text-xs font-semibold flex items-center justify-center gap-2 transition border border-rose-900/50"
        >
          <Trash2 size={15} />
          Delete Tile
        </button>
      </div>
    </aside>
  );
};
