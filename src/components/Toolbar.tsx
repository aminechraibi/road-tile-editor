import React, { useRef } from 'react';
import {
  Download,
  Upload,
  Image,
  FileCode,
  Grid,
  Magnet,
  RotateCcw,
  RotateCw,
  Trash2,
  Map as MapIcon,
  CheckCircle2,
  FilePlus2,
  Boxes,
  Settings,
  PanelLeft,
  PanelRight,
  Car,
  Play,
  Pause,
} from 'lucide-react';
import { RoadNetworkMap } from '../types/road';
import { MAX_IMPORT_BYTES, validateRoadMapJSON } from '../utils/validation';
import { PRESET_OPTIONS } from '../utils/presets';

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
  onOpenSettings: () => void;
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
  onNotify: (kind: 'info' | 'success' | 'error', text: string) => void;
  mobilePanel?: 'catalog' | 'inspector' | null;
  onToggleMobilePanel?: (panel: 'catalog' | 'inspector') => void;
  vehicleCount?: number;
  isSimulationRunning?: boolean;
  onToggleSimulation?: () => void;
  onOpenVehiclesTab?: () => void;
}

export const Toolbar: React.FC<ToolbarProps> = ({
  showGrid,
  isSnapEnabled,
  activeTool,
  canUndo,
  canRedo,
  onToggleGrid,
  onToggleSnap,
  onOpenDiagnostics,
  onOpenSettings,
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
  onNotify,
  mobilePanel = null,
  onToggleMobilePanel,
  vehicleCount = 0,
  isSimulationRunning = false,
  onToggleSimulation,
  onOpenVehiclesTab,
}) => {
  const fileInputRef = useRef<HTMLInputElement>(null);

  const handleFileUpload = (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (fileInputRef.current) fileInputRef.current.value = '';
    if (!file) return;

    if (file.size > MAX_IMPORT_BYTES) {
      onNotify('error', 'File exceeds the 5 MB limit.');
      return;
    }

    const reader = new FileReader();
    reader.onload = (event) => {
      const content = typeof event.target?.result === 'string' ? event.target.result : '';
      const result = validateRoadMapJSON(content);
      if (result.ok === false) {
        onNotify('error', result.error);
        return;
      }
      onLoadJSON(result.data);
    };
    reader.onerror = () => {
      onNotify('error', 'Failed to read the selected JSON file.');
    };
    reader.readAsText(file);
  };

  return (
    <header className="w-full min-h-14 bg-[var(--bg-surface)] border-b border-[var(--border-subtle)] px-3 sm:px-4 py-1.5 flex items-center justify-between gap-2 z-30 select-none shadow-sm overflow-x-auto">
      {/* Brand & App Title */}
      <div className="flex items-center gap-2.5 shrink-0">
        {onToggleMobilePanel && (
          <button
            type="button"
            onClick={() => onToggleMobilePanel('catalog')}
            aria-pressed={mobilePanel === 'catalog'}
            aria-label="Toggle tile catalog"
            className={`md:hidden min-h-9 min-w-9 inline-flex items-center justify-center rounded-lg border transition cursor-pointer ${
              mobilePanel === 'catalog'
                ? 'bg-[var(--accent-bg)] border-[var(--accent-bg)] text-white'
                : 'bg-[var(--bg-surface-alt)] border-[var(--border-subtle)] text-[var(--text-secondary)]'
            }`}
            title="Tile Catalog"
          >
            <PanelLeft size={16} aria-hidden="true" />
          </button>
        )}
        <div className="flex items-center gap-2">
          <div className="w-8 h-8 rounded-lg bg-[var(--accent-bg)] flex items-center justify-center text-white shadow-sm font-bold shrink-0">
            <MapIcon size={18} aria-hidden="true" />
          </div>
          <div className="hidden md:block">
            <h1 className="text-sm font-bold text-[var(--text-primary)] leading-tight whitespace-nowrap">
              2D Road Editor
            </h1>
            <p className="text-[10px] text-[var(--text-muted)] font-medium whitespace-nowrap">
              Driving Sim Modular SVG System
            </p>
          </div>
        </div>

        <div className="h-6 w-px bg-[var(--border-subtle)] mx-0.5 hidden sm:block" />

        <button
          type="button"
          onClick={onNewDesign}
          className="min-h-9 px-2.5 py-1.5 bg-[var(--accent-soft)] hover:opacity-90 border border-[var(--accent-border)] text-[var(--accent-soft-text)] rounded-lg text-xs font-semibold flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap"
          title="Start a new blank design"
        >
          <FilePlus2 size={14} aria-hidden="true" />
          <span className="hidden sm:inline">New Design</span>
        </button>

        {/* Demo Presets Dropdown */}
        <select
          aria-label="Load preset route"
          defaultValue=""
          onChange={(e) => {
            if (e.target.value) {
              onLoadPreset(e.target.value);
              e.target.value = '';
            }
          }}
          className="min-h-9 bg-[var(--bg-surface-alt)] border border-[var(--border-subtle)] text-xs text-[var(--text-secondary)] rounded-lg px-2.5 py-1.5 focus:outline-none focus:border-[var(--accent-bg)] cursor-pointer"
        >
          <option value="">Load Preset Route...</option>
          {PRESET_OPTIONS.map((preset) => (
            <option key={preset.id} value={preset.id}>
              {preset.label}
            </option>
          ))}
        </select>
      </div>

      {/* Middle Tools & Snap Controls */}
      <div className="flex items-center gap-1 bg-[var(--bg-surface-alt)] p-1 rounded-xl border border-[var(--border-subtle)] shrink-0">
        <button
          type="button"
          aria-pressed={activeTool === 'select'}
          onClick={() => onSelectTool('select')}
          className={`min-h-8 px-2.5 sm:px-3 py-1 rounded-lg text-xs font-semibold transition cursor-pointer whitespace-nowrap ${
            activeTool === 'select'
              ? 'bg-[var(--accent-bg)] text-white shadow-sm'
              : 'text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)]'
          }`}
        >
          Select
        </button>
        <button
          type="button"
          aria-pressed={activeTool === 'pan'}
          onClick={() => onSelectTool('pan')}
          className={`min-h-8 px-2.5 sm:px-3 py-1 rounded-lg text-xs font-semibold transition cursor-pointer whitespace-nowrap ${
            activeTool === 'pan'
              ? 'bg-[var(--accent-bg)] text-white shadow-sm'
              : 'text-[var(--text-muted)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)]'
          }`}
        >
          Pan
        </button>

        <div className="h-4 w-px bg-[var(--border-subtle)] mx-0.5" />

        <button
          type="button"
          aria-pressed={showGrid}
          aria-label="Toggle grid lines"
          onClick={onToggleGrid}
          className={`min-h-8 px-2 rounded-lg text-xs flex items-center gap-1 transition cursor-pointer ${
            showGrid
              ? 'bg-[var(--bg-surface-hover)] text-[var(--accent-soft-text)] font-medium'
              : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
          }`}
          title="Toggle Grid Lines"
        >
          <Grid size={15} aria-hidden="true" />
          <span className="hidden lg:inline">Grid</span>
        </button>

        <button
          type="button"
          aria-pressed={isSnapEnabled}
          aria-label="Toggle grid snapping"
          onClick={onToggleSnap}
          className={`min-h-8 px-2 rounded-lg text-xs flex items-center gap-1 transition cursor-pointer ${
            isSnapEnabled
              ? 'bg-[var(--success-bg)] text-[var(--success-text)] font-medium'
              : 'text-[var(--text-muted)] hover:text-[var(--text-primary)]'
          }`}
          title="Toggle Grid Snapping"
        >
          <Magnet size={15} aria-hidden="true" />
          <span className="hidden lg:inline">Snap</span>
        </button>

        <div className="h-4 w-px bg-[var(--border-subtle)] mx-0.5" />

        <button
          type="button"
          onClick={onOpenDiagnostics}
          className="min-h-8 px-2.5 py-1 bg-[var(--success-bg)] hover:opacity-90 border border-[var(--success-border)] text-[var(--success-text)] rounded-lg text-xs font-semibold flex items-center gap-1.5 transition cursor-pointer whitespace-nowrap"
          title="Run Road Network Connectivity & Collision Checks"
          aria-label="Run road network connectivity checks"
        >
          <CheckCircle2 size={15} aria-hidden="true" />
          <span className="hidden xl:inline">Network Check</span>
        </button>

        <div className="h-4 w-px bg-[var(--border-subtle)] mx-0.5" />

        {onOpenVehiclesTab && (
          <button
            type="button"
            onClick={onOpenVehiclesTab}
            className="min-h-8 px-2 rounded-lg text-xs font-semibold flex items-center gap-1 bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-hover)] border border-[var(--border-subtle)] text-[var(--text-primary)] transition cursor-pointer whitespace-nowrap"
            title="Open Vehicles Catalog"
            aria-label="Open vehicles catalog"
          >
            <Car size={14} className="text-[var(--accent-soft-text)]" aria-hidden="true" />
            <span className="font-mono">{vehicleCount}</span>
          </button>
        )}

        {onToggleSimulation && (
          <button
            type="button"
            onClick={onToggleSimulation}
            aria-pressed={isSimulationRunning}
            disabled={vehicleCount === 0}
            className={`min-h-8 px-2.5 py-1 rounded-lg text-xs font-semibold flex items-center gap-1.5 border transition cursor-pointer whitespace-nowrap disabled:opacity-40 ${
              isSimulationRunning
                ? 'bg-amber-500 border-amber-600 text-white hover:bg-amber-600'
                : 'bg-[var(--accent-bg)] border-[var(--accent-bg)] text-white hover:bg-[var(--accent-bg-hover)]'
            }`}
            title={isSimulationRunning ? 'Pause Vehicle Simulation' : 'Start All Vehicles'}
            aria-label={isSimulationRunning ? 'Pause vehicle simulation' : 'Start vehicle simulation'}
          >
            {isSimulationRunning ? <Pause size={14} aria-hidden="true" /> : <Play size={14} aria-hidden="true" />}
            <span className="hidden lg:inline">{isSimulationRunning ? 'Stop Sim' : 'Drive'}</span>
          </button>
        )}
      </div>

      {/* Right Actions & File Export */}
      <div className="flex items-center gap-1.5 shrink-0">
        {/* Undo / Redo */}
        <div className="flex items-center gap-0.5 bg-[var(--bg-surface-alt)] p-0.5 rounded-lg border border-[var(--border-subtle)]">
          <button
            type="button"
            onClick={onUndo}
            disabled={!canUndo}
            aria-label="Undo"
            className="min-h-8 min-w-8 inline-flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] disabled:opacity-30 transition cursor-pointer"
            title="Undo"
          >
            <RotateCcw size={15} aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={onRedo}
            disabled={!canRedo}
            aria-label="Redo"
            className="min-h-8 min-w-8 inline-flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] disabled:opacity-30 transition cursor-pointer"
            title="Redo"
          >
            <RotateCw size={15} aria-hidden="true" />
          </button>
        </div>

        <button
          type="button"
          onClick={onSaveJSON}
          className="min-h-9 px-2.5 py-1.5 bg-[var(--bg-surface-alt)] hover:bg-[var(--bg-surface-hover)] text-[var(--text-primary)] rounded-lg text-xs font-medium flex items-center gap-1.5 border border-[var(--border-subtle)] transition cursor-pointer"
          title="Save Map JSON"
          aria-label="Save map JSON"
        >
          <Download size={14} aria-hidden="true" />
          <span className="hidden sm:inline">JSON</span>
        </button>

        <input
          type="file"
          ref={fileInputRef}
          onChange={handleFileUpload}
          accept=".json,application/json"
          className="hidden"
          aria-label="Load map JSON file"
        />
        <button
          type="button"
          onClick={() => fileInputRef.current?.click()}
          className="min-h-9 px-2.5 py-1.5 bg-[var(--bg-surface-alt)] hover:bg-[var(--bg-surface-hover)] text-[var(--text-primary)] rounded-lg text-xs font-medium flex items-center gap-1.5 border border-[var(--border-subtle)] transition cursor-pointer"
          title="Load Map JSON"
          aria-label="Load map JSON"
        >
          <Upload size={14} aria-hidden="true" />
          <span className="hidden sm:inline">Load</span>
        </button>

        <button
          type="button"
          onClick={onExportSVG}
          className="min-h-9 px-2.5 py-1.5 bg-[var(--bg-surface-alt)] hover:bg-[var(--bg-surface-hover)] text-[var(--text-primary)] rounded-lg text-xs font-medium flex items-center gap-1.5 border border-[var(--border-subtle)] transition cursor-pointer"
          title="Export as SVG"
          aria-label="Export map as SVG"
        >
          <FileCode size={14} className="text-[var(--accent-soft-text)]" aria-hidden="true" />
          <span className="hidden sm:inline">SVG</span>
        </button>

        <button
          type="button"
          onClick={onExportGame}
          className="min-h-9 px-2.5 py-1.5 bg-[var(--bg-surface-alt)] hover:bg-[var(--bg-surface-hover)] text-[var(--text-primary)] rounded-lg text-xs font-medium flex items-center gap-1.5 border border-[var(--border-subtle)] transition cursor-pointer"
          title="Export Tiled JSON for game engines"
          aria-label="Export Tiled JSON for game engines"
        >
          <Boxes size={14} aria-hidden="true" />
          <span className="hidden xl:inline">Game</span>
        </button>

        <button
          type="button"
          onClick={onExportPNG}
          className="min-h-9 px-2.5 py-1.5 bg-[var(--accent-bg)] hover:bg-[var(--accent-bg-hover)] text-white rounded-lg text-xs font-semibold flex items-center gap-1.5 shadow-sm transition cursor-pointer whitespace-nowrap"
          title="Export high-resolution PNG"
          aria-label="Export map as PNG"
        >
          <Image size={14} aria-hidden="true" />
          <span className="hidden md:inline">PNG Export</span>
        </button>

        <button
          type="button"
          onClick={onClearCanvas}
          aria-label="Clear canvas"
          className="min-h-9 min-w-9 inline-flex items-center justify-center text-[var(--text-muted)] hover:text-[var(--danger-text)] hover:bg-[var(--danger-bg)] rounded-lg transition cursor-pointer"
          title="Clear Canvas"
        >
          <Trash2 size={16} aria-hidden="true" />
        </button>

        <button
          type="button"
          onClick={onOpenSettings}
          aria-label="Open settings"
          className="min-h-9 min-w-9 inline-flex items-center justify-center text-[var(--text-secondary)] hover:text-[var(--text-primary)] hover:bg-[var(--bg-surface-hover)] border border-[var(--border-subtle)] rounded-lg transition cursor-pointer"
          title="Settings"
        >
          <Settings size={16} aria-hidden="true" />
        </button>

        {onToggleMobilePanel && (
          <button
            type="button"
            onClick={() => onToggleMobilePanel('inspector')}
            aria-pressed={mobilePanel === 'inspector'}
            aria-label="Toggle road inspector"
            className={`md:hidden min-h-9 min-w-9 inline-flex items-center justify-center rounded-lg border transition cursor-pointer ${
              mobilePanel === 'inspector'
                ? 'bg-[var(--accent-bg)] border-[var(--accent-bg)] text-white'
                : 'bg-[var(--bg-surface-alt)] border-[var(--border-subtle)] text-[var(--text-secondary)]'
            }`}
            title="Road Inspector"
          >
            <PanelRight size={16} aria-hidden="true" />
          </button>
        )}
      </div>
    </header>
  );
};
