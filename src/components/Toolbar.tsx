import React, { useRef } from 'react';
import { Download, Upload, Image, FileCode, Grid, Magnet, RotateCcw, RotateCw, Trash2, Map, CheckCircle2, FilePlus2, Boxes } from 'lucide-react';
import { PlacedTile, RoadNetworkMap } from '../types/road';

interface ToolbarProps {
  showGrid: boolean;
  isSnapEnabled: boolean;
  activeTool: 'select' | 'pan';
  canUndo: boolean;
  canRedo: boolean;
  tileCount: number;
  onToggleGrid: () => void;
  onToggleSnap: () => void;
  onOpenDiagnostics: () => void;
  onSelectTool: (tool: 'select' | 'pan') => void;
  onSaveJSON: () => void;
  onLoadJSON: (map: RoadNetworkMap) => void;
  onExportSVG: () => void;
  onExportGame: () => void;
  onExportPNG: () => void;
  onClearCanvas: () => void;
  onNewDesign: () => void;
  onLoadPreset: (presetName: string) => void;
  onUndo: () => void;
  onRedo: () => void;
}

export const Toolbar: React.FC<ToolbarProps> = ({
  showGrid,
  isSnapEnabled,
  activeTool,
  canUndo,
  canRedo,
  tileCount,
  onToggleGrid,
  onToggleSnap,
  onOpenDiagnostics,
  onSelectTool,
  onSaveJSON,
  onLoadJSON,
  onExportSVG,
  onExportGame,
  onExportPNG,
  onClearCanvas,
  onLoadPreset,
  onNewDesign,
  onUndo,
  onRedo,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = (event) => {
      try {
        const parsed = JSON.parse(event.target?.result as string) as RoadNetworkMap;
        if (parsed && Array.isArray(parsed.tiles)) {
          onLoadJSON(parsed);
        } else {
          alert('Invalid road network JSON file format.');
        }
      } catch (err) {
        alert('Failed to parse JSON file.');
      }
    };
    reader.readAsText(file);
    if (fileInputRef.current) fileInputRef.current.value = '';
  };

  return (
    <header className="w-full h-14 bg-slate-900 border-b border-slate-800 px-4 flex items-center justify-between z-30 select-none shadow-md">
      {/* Brand & App Title */}
      <div className="flex items-center gap-3">
        <div className="flex items-center gap-2">
          <div className="w-8 h-8 rounded-lg bg-sky-600 flex items-center justify-center text-white shadow-lg shadow-sky-900/40 font-bold">
            <Map size={18} />
          </div>
          <div>
            <h1 className="text-sm font-bold text-slate-100 leading-tight">2D Road Editor</h1>
            <p className="text-[10px] text-slate-400 font-medium">Driving Sim Modular SVG System</p>
          </div>
        </div>

        <div className="h-6 w-px bg-slate-800 mx-1" />

        <button
          onClick={onNewDesign}
          className="px-2.5 py-1.5 bg-sky-950/60 hover:bg-sky-900/70 border border-sky-500/30 text-sky-200 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition"
          title="Start a new blank design"
        >
          <FilePlus2 size={14} />
          New Design
        </button>

        {/* Demo Presets Dropdown */}
        <select
          onChange={(e) => {
            if (e.target.value) {
              onLoadPreset(e.target.value);
              e.target.value = '';
            }
          }}
          className="bg-slate-950 border border-slate-800 text-xs text-slate-300 rounded-lg px-2.5 py-1.5 focus:outline-none focus:border-sky-500 cursor-pointer"
        >
          <option value="">Load Preset Route...</option>
          <option value="city_loop">City Outer Loop & Roundabout</option>
          <option value="highway_interchange">Highway Ramp Interchange</option>
          <option value="parking_hub">Parking Hub & Pedestrian Zone</option>
          <option value="grade_separation">Bridge & Tunnel Pass</option>
        </select>
      </div>

      {/* Middle Tools & Snap Controls */}
      <div className="flex items-center gap-1.5 bg-slate-950 p-1 rounded-xl border border-slate-800">
        <button
          onClick={() => onSelectTool('select')}
          className={`px-3 py-1 rounded-lg text-xs font-semibold transition ${
            activeTool === 'select'
              ? 'bg-sky-600 text-white shadow-sm'
              : 'text-slate-400 hover:text-slate-200 hover:bg-slate-900'
          }`}
        >
          Select
        </button>
        <button
          onClick={() => onSelectTool('pan')}
          className={`px-3 py-1 rounded-lg text-xs font-semibold transition ${
            activeTool === 'pan'
              ? 'bg-sky-600 text-white shadow-sm'
              : 'text-slate-400 hover:text-slate-200 hover:bg-slate-900'
          }`}
        >
          Pan Tool
        </button>

        <div className="h-4 w-px bg-slate-800 mx-1" />

        <button
          onClick={onToggleGrid}
          className={`p-1.5 rounded-lg text-xs flex items-center gap-1 transition ${
            showGrid ? 'bg-slate-800 text-sky-400' : 'text-slate-500 hover:text-slate-300'
          }`}
          title="Toggle Grid Lines"
        >
          <Grid size={15} />
          <span className="hidden sm:inline">Grid</span>
        </button>

        <button
          onClick={onToggleSnap}
          className={`p-1.5 rounded-lg text-xs flex items-center gap-1 transition ${
            isSnapEnabled ? 'bg-slate-800 text-emerald-400' : 'text-slate-500 hover:text-slate-300'
          }`}
          title="Toggle Grid Snapping"
        >
          <Magnet size={15} />
          <span className="hidden sm:inline">Snap</span>
        </button>

        <div className="h-4 w-px bg-slate-800 mx-1" />

        <button
          onClick={onOpenDiagnostics}
          className="px-2.5 py-1.5 bg-emerald-950/50 hover:bg-emerald-900/60 border border-emerald-500/30 text-emerald-300 rounded-lg text-xs font-semibold flex items-center gap-1.5 transition"
          title="Run Network Diagnostic Tests"
        >
          <CheckCircle2 size={15} className="text-emerald-400" />
          <span className="hidden sm:inline">Tests & Diagnostics</span>
        </button>
      </div>

      {/* Right Actions & File Export */}
      <div className="flex items-center gap-2">
        {/* Undo / Redo */}
        <div className="flex items-center gap-1 bg-slate-950 p-1 rounded-lg border border-slate-800">
          <button
            onClick={onUndo}
            disabled={!canUndo}
            className="p-1 text-slate-400 hover:text-white disabled:opacity-30 disabled:hover:text-slate-400 transition"
            title="Undo"
          >
            <RotateCcw size={15} />
          </button>
          <button
            onClick={onRedo}
            disabled={!canRedo}
            className="p-1 text-slate-400 hover:text-white disabled:opacity-30 disabled:hover:text-slate-400 transition"
            title="Redo"
          >
            <RotateCw size={15} />
          </button>
        </div>

        {/* Export SVG / PNG / JSON */}
        <div className="flex items-center gap-1">
          <button
            onClick={onSaveJSON}
            className="px-2.5 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-lg text-xs font-medium flex items-center gap-1.5 border border-slate-700 transition"
            title="Save Map JSON"
          >
            <Download size={14} />
            JSON
          </button>

          <input type="file" ref={fileInputRef} onChange={handleFileUpload} accept=".json" className="hidden" />
          <button
            onClick={() => fileInputRef.current?.click()}
            className="px-2.5 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-lg text-xs font-medium flex items-center gap-1.5 border border-slate-700 transition"
            title="Load Map JSON"
          >
            <Upload size={14} />
            Load
          </button>

          <button
            onClick={onExportSVG}
            className="px-2.5 py-1.5 bg-slate-800 hover:bg-slate-700 text-slate-200 rounded-lg text-xs font-medium flex items-center gap-1.5 border border-slate-700 transition"
            title="Export as SVG"
          >
            <FileCode size={14} className="text-sky-400" />
            SVG
          </button>

          <button
            onClick={onExportGame}
            className="px-2.5 py-1.5 bg-violet-950/60 hover:bg-violet-900/70 text-violet-200 rounded-lg text-xs font-medium flex items-center gap-1.5 border border-violet-500/30 transition"
            title="Export Tiled JSON for game engines"
          >
            <Boxes size={14} />
            Game
          </button>

          <button
            onClick={onExportPNG}
            className="px-2.5 py-1.5 bg-sky-600 hover:bg-sky-500 text-white rounded-lg text-xs font-semibold flex items-center gap-1.5 shadow-md shadow-sky-950 transition"
            title="Export high-resolution PNG"
          >
            <Image size={14} />
            PNG Export
          </button>

          <button
            onClick={onClearCanvas}
            className="p-1.5 text-slate-500 hover:text-rose-400 hover:bg-rose-950/40 rounded-lg transition ml-1"
            title="Clear Canvas"
          >
            <Trash2 size={16} />
          </button>
        </div>
      </div>
    </header>
  );
};
