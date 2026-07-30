import React from 'react';
import { PlacedTile } from '../types/road';
import { runNetworkDiagnostics, NetworkDiagnostics } from '../utils/geometry';
import { TILE_DEFINITIONS } from '../utils/tileDefinitions';
import { CheckCircle2, AlertTriangle, XCircle, Wrench, RefreshCw, Layers, Link2, ShieldAlert } from 'lucide-react';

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
  if (!isOpen) return null;

  const diag: NetworkDiagnostics = runNetworkDiagnostics(tiles);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-slate-950/80 backdrop-blur-sm p-4 animate-in fade-in duration-200">
      <div className="bg-slate-900 border border-slate-800 rounded-2xl w-full max-w-2xl shadow-2xl overflow-hidden flex flex-col max-h-[85vh]">
        {/* Modal Header */}
        <div className="px-6 py-4 bg-slate-900/90 border-b border-slate-800 flex items-center justify-between">
          <div className="flex items-center gap-3">
            <div className="p-2 bg-sky-500/10 border border-sky-500/20 rounded-xl text-sky-400">
              <RefreshCw size={20} />
            </div>
            <div>
              <h2 className="text-lg font-semibold text-white">Road Network Connectivity & Collision Tests</h2>
              <p className="text-xs text-slate-400">Automated diagnostic validation suite for driving simulation maps</p>
            </div>
          </div>
          <button
            onClick={onClose}
            className="p-2 text-slate-400 hover:text-white hover:bg-slate-800 rounded-xl transition"
          >
            ✕
          </button>
        </div>

        {/* Modal Body */}
        <div className="p-6 overflow-y-auto space-y-6 flex-1 text-slate-200 text-sm">
          {/* Status Summary Banner */}
          <div
            className={`p-4 rounded-xl border flex items-start gap-4 ${
              diag.isValidCircuit
                ? 'bg-emerald-950/40 border-emerald-500/30 text-emerald-200'
                : diag.collisions.length > 0
                ? 'bg-rose-950/40 border-rose-500/30 text-rose-200'
                : 'bg-amber-950/40 border-amber-500/30 text-amber-200'
            }`}
          >
            {diag.isValidCircuit ? (
              <CheckCircle2 size={24} className="text-emerald-400 shrink-0 mt-0.5" />
            ) : diag.collisions.length > 0 ? (
              <XCircle size={24} className="text-rose-400 shrink-0 mt-0.5" />
            ) : (
              <AlertTriangle size={24} className="text-amber-400 shrink-0 mt-0.5" />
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
            <div className="p-3 bg-slate-800/50 border border-slate-700/60 rounded-xl">
              <div className="text-xs text-slate-400 flex items-center gap-1.5 mb-1">
                <Layers size={14} className="text-sky-400" />
                Total Tiles
              </div>
              <div className="text-xl font-bold text-white">{diag.totalTiles}</div>
            </div>

            <div className="p-3 bg-slate-800/50 border border-slate-700/60 rounded-xl">
              <div className="text-xs text-slate-400 flex items-center gap-1.5 mb-1">
                <Link2 size={14} className="text-emerald-400" />
                Connected Ports
              </div>
              <div className="text-xl font-bold text-emerald-400">
                {diag.connectedPortsCount} / {diag.totalPorts}
              </div>
            </div>

            <div className="p-3 bg-slate-800/50 border border-slate-700/60 rounded-xl">
              <div className="text-xs text-slate-400 flex items-center gap-1.5 mb-1">
                <AlertTriangle size={14} className="text-amber-400" />
                Open Endpoints
              </div>
              <div className="text-xl font-bold text-amber-400">{diag.openEndpointsCount}</div>
            </div>

            <div className="p-3 bg-slate-800/50 border border-slate-700/60 rounded-xl">
              <div className="text-xs text-slate-400 flex items-center gap-1.5 mb-1">
                <ShieldAlert size={14} className="text-rose-400" />
                Collisions
              </div>
              <div className="text-xl font-bold text-rose-400">{diag.collisions.length}</div>
            </div>
          </div>

          {/* Collisions Detail List */}
          {diag.collisions.length > 0 && (
            <div className="space-y-2">
              <h4 className="text-xs font-semibold uppercase tracking-wider text-rose-400">Tile Overlaps / Collisions</h4>
              <div className="bg-slate-950 border border-slate-800 rounded-xl p-3 space-y-2 max-h-40 overflow-y-auto">
                {diag.collisions.map((col, idx) => {
                  const t1 = tiles.find((t) => t.id === col.tileId1);
                  const t2 = tiles.find((t) => t.id === col.tileId2);
                  const def1 = t1 ? TILE_DEFINITIONS.find((d) => d.id === t1.typeId) : null;
                  const def2 = t2 ? TILE_DEFINITIONS.find((d) => d.id === t2.typeId) : null;

                  return (
                    <div
                      key={idx}
                      className="flex items-center justify-between text-xs p-2 bg-slate-900 border border-rose-950/60 rounded-lg"
                    >
                      <div className="flex items-center gap-2 text-slate-300">
                        <span className="text-rose-400 font-medium">Cell ({col.gridX}, {col.gridY}):</span>
                        <span>{def1?.name || 'Tile 1'}</span>
                        <span className="text-slate-500">vs</span>
                        <span>{def2?.name || 'Tile 2'}</span>
                      </div>
                      <div className="flex gap-1">
                        <button
                          onClick={() => {
                            onSelectTile(col.tileId1);
                            onClose();
                          }}
                          className="px-2 py-1 bg-slate-800 hover:bg-slate-700 text-sky-400 rounded transition"
                        >
                          View #1
                        </button>
                        <button
                          onClick={() => {
                            onSelectTile(col.tileId2);
                            onClose();
                          }}
                          className="px-2 py-1 bg-slate-800 hover:bg-slate-700 text-sky-400 rounded transition"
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
              <h4 className="text-xs font-semibold uppercase tracking-wider text-amber-400">
                Disconnected Isolated Tiles ({diag.unconnectedTiles.length})
              </h4>
              <div className="flex flex-wrap gap-2">
                {diag.unconnectedTiles.map((id) => {
                  const tile = tiles.find((t) => t.id === id);
                  const def = tile ? TILE_DEFINITIONS.find((d) => d.id === tile.typeId) : null;
                  return (
                    <button
                      key={id}
                      onClick={() => {
                        onSelectTile(id);
                        onClose();
                      }}
                      className="px-2.5 py-1.5 bg-slate-800 hover:bg-slate-700 border border-slate-700 rounded-lg text-xs text-amber-300 flex items-center gap-1.5 transition"
                    >
                      <AlertTriangle size={13} />
                      {def?.name || id} ({tile?.gridX}, {tile?.gridY})
                    </button>
                  );
                })}
              </div>
            </div>
          )}
        </div>

        {/* Modal Footer */}
        <div className="px-6 py-4 bg-slate-900/90 border-t border-slate-800 flex items-center justify-between">
          <button
            onClick={onAutoFix}
            className="px-4 py-2 bg-gradient-to-r from-emerald-600 to-teal-600 hover:from-emerald-500 hover:to-teal-500 text-white font-medium text-xs rounded-xl shadow-lg flex items-center gap-2 transition"
          >
            <Wrench size={15} />
            Auto-Align & Connect Nearest Roads
          </button>
          <button
            onClick={onClose}
            className="px-4 py-2 bg-slate-800 hover:bg-slate-700 text-slate-300 text-xs rounded-xl font-medium transition"
          >
            Close Diagnostics
          </button>
        </div>
      </div>
    </div>
  );
};
