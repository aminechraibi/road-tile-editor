import React, { useState, useCallback, useRef, useEffect } from 'react';
import { PlacedTile, TileDefinition, CanvasTransform, RoadNetworkMap } from './types/road';
import { PRESETS } from './utils/presets';
import { exportMapToSVG, exportMapToPNG, exportMapToTiledJSON } from './utils/export';
import { findSnapAlignment } from './utils/geometry';
import { safeReadJSON, safeRemoveItem, safeWriteJSON } from './utils/storage';
import {
  applyTheme,
  getStoredThemePreference,
  setStoredThemePreference,
  subscribeToSystemTheme,
  ThemePreference,
} from './utils/theme';
import { clearDiagnosticEntries, logWarning } from './utils/diagnosticsLogger';
import { ParsedBackup, validateTilesArray, validateTransform, WorkspaceBackup } from './utils/validation';
import { Toolbar } from './components/Toolbar';
import { Sidebar } from './components/Sidebar';
import { Canvas } from './components/Canvas';
import { PropertyPanel } from './components/PropertyPanel';
import { DiagnosticsModal } from './components/DiagnosticsModal';
import { SettingsModal } from './components/SettingsModal';
import { ConfirmDialog } from './components/ConfirmDialog';
import { Toast, ToastMessage } from './components/Toast';

const WORKSPACE_STORAGE_KEY = 'road-tile-editor-workspace-v1';
const DEFAULT_TRANSFORM: CanvasTransform = { x: 120, y: 80, zoom: 0.85 };
const APP_VERSION = typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '0.1.0';

interface SavedWorkspace {
  tiles: PlacedTile[];
  transform: CanvasTransform;
  showGrid: boolean;
  isSnapEnabled: boolean;
  activeTool: 'select' | 'pan';
}

function loadSavedWorkspace(): SavedWorkspace | null {
  const saved = safeReadJSON<Partial<SavedWorkspace>>(WORKSPACE_STORAGE_KEY);
  if (!saved || !Array.isArray(saved.tiles)) return null;
  const validated = validateTilesArray(saved.tiles);
  if (validated.ok === false) {
    logWarning('workspace.load', `Ignored invalid saved workspace: ${validated.error}`);
    return null;
  }
  return {
    tiles: validated.data,
    transform: validateTransform(saved.transform, DEFAULT_TRANSFORM),
    showGrid: typeof saved.showGrid === 'boolean' ? saved.showGrid : true,
    isSnapEnabled: typeof saved.isSnapEnabled === 'boolean' ? saved.isSnapEnabled : true,
    activeTool: saved.activeTool === 'pan' ? 'pan' : 'select',
  };
}

const initialWorkspace = loadSavedWorkspace();

export default function App() {
  const initialTiles = initialWorkspace?.tiles ?? PRESETS.city_loop;
  const [tiles, setTiles] = useState<PlacedTile[]>(initialTiles);
  const tilesRef = useRef<PlacedTile[]>(initialTiles);
  tilesRef.current = tiles;
  const [selectedTileId, setSelectedTileId] = useState<string | null>(null);
  const [isDiagnosticsOpen, setIsDiagnosticsOpen] = useState<boolean>(false);
  const [isSettingsOpen, setIsSettingsOpen] = useState<boolean>(false);
  const [confirmAction, setConfirmAction] = useState<'clear' | 'new' | null>(null);
  const [pendingMapLoad, setPendingMapLoad] = useState<RoadNetworkMap | null>(null);
  const [pendingPresetKey, setPendingPresetKey] = useState<string | null>(null);
  const [mobilePanel, setMobilePanel] = useState<'catalog' | 'inspector' | null>(null);
  const [toast, setToast] = useState<ToastMessage | null>(null);

  const [themePreference, setThemePreference] = useState<ThemePreference>(() => getStoredThemePreference());

  // Undo / Redo history
  const [history, setHistory] = useState<PlacedTile[][]>([initialTiles]);
  const [historyIndex, setHistoryIndex] = useState<number>(0);
  const historyRef = useRef<PlacedTile[][]>([initialTiles]);
  const historyIndexRef = useRef(0);

  // Canvas Viewport transform
  const [transform, setTransform] = useState<CanvasTransform>(initialWorkspace?.transform ?? DEFAULT_TRANSFORM);

  // Workspace Settings
  const [showGrid, setShowGrid] = useState<boolean>(initialWorkspace?.showGrid ?? true);
  const [isSnapEnabled, setIsSnapEnabled] = useState<boolean>(initialWorkspace?.isSnapEnabled ?? true);
  const [activeTool, setActiveTool] = useState<'select' | 'pan'>(initialWorkspace?.activeTool ?? 'select');
  const [draggedType, setDraggedType] = useState<TileDefinition | null>(null);

  const notify = useCallback((kind: 'info' | 'success' | 'error', text: string) => {
    setToast({ id: Date.now(), kind, text });
  }, []);

  useEffect(() => {
    applyTheme(themePreference);
    setStoredThemePreference(themePreference);
    if (themePreference !== 'system') return;
    return subscribeToSystemTheme(() => {
      applyTheme('system');
    });
  }, [themePreference]);

  useEffect(() => {
    const workspace: SavedWorkspace = { tiles, transform, showGrid, isSnapEnabled, activeTool };
    const result = safeWriteJSON(WORKSPACE_STORAGE_KEY, workspace);
    if (!result.ok && result.error) {
      logWarning('workspace.save', result.error);
    }
  }, [tiles, transform, showGrid, isSnapEnabled, activeTool]);

  const pushHistory = useCallback((newTiles: PlacedTile[]) => {
    const nextHistory = historyRef.current.slice(0, historyIndexRef.current + 1);
    nextHistory.push(newTiles);
    historyRef.current = nextHistory;
    historyIndexRef.current = nextHistory.length - 1;
    setHistory(nextHistory);
    setHistoryIndex(historyIndexRef.current);
  }, []);

  const handleUndo = () => {
    if (historyIndexRef.current <= 0) return;
    historyIndexRef.current -= 1;
    const previous = historyRef.current[historyIndexRef.current];
    setTiles(previous);
    setHistoryIndex(historyIndexRef.current);
    setSelectedTileId(null);
  };

  const handleRedo = () => {
    if (historyIndexRef.current >= historyRef.current.length - 1) return;
    historyIndexRef.current += 1;
    const next = historyRef.current[historyIndexRef.current];
    setTiles(next);
    setHistoryIndex(historyIndexRef.current);
    setSelectedTileId(null);
  };

  const handleAddTile = (newTile: PlacedTile) => {
    const updated = [...tiles, newTile];
    setTiles(updated);
    pushHistory(updated);
  };

  const handleAddTiles = (newTiles: PlacedTile[]) => {
    const updated = [...tiles, ...newTiles];
    setTiles(updated);
    pushHistory(updated);
  };

  const handleUpdateTile = (updatedTile: PlacedTile) => {
    const updated = tiles.map((t) => (t.id === updatedTile.id ? updatedTile : t));
    setTiles(updated);
    pushHistory(updated);
  };

  const handleUpdateTiles = (updatedTiles: PlacedTile[]) => {
    const updatesById = new Map(updatedTiles.map((tile) => [tile.id, tile]));
    const updated = tiles.map((tile) => updatesById.get(tile.id) ?? tile);
    setTiles(updated);
    pushHistory(updated);
  };

  const handlePreviewTiles = (previewTiles: PlacedTile[]) => {
    const updatesById = new Map(previewTiles.map((tile) => [tile.id, tile]));
    const updated = tilesRef.current.map((tile) => updatesById.get(tile.id) ?? tile);
    tilesRef.current = updated;
    setTiles(updated);
  };

  const handleCommitPreview = () => {
    pushHistory(tilesRef.current);
  };

  const handleDeleteTile = (id: string) => {
    const updated = tiles.filter((t) => t.id !== id);
    setTiles(updated);
    pushHistory(updated);
    if (selectedTileId === id) setSelectedTileId(null);
  };

  const handleDeleteTiles = (ids: string[]) => {
    const idsToDelete = new Set(ids);
    const updated = tiles.filter((tile) => !idsToDelete.has(tile.id));
    setTiles(updated);
    pushHistory(updated);
    setSelectedTileId(null);
  };

  const handleDuplicateTile = (tile: PlacedTile) => {
    const dup: PlacedTile = {
      ...tile,
      id: `tile_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      gridX: tile.gridX + 1,
      gridY: tile.gridY + 1,
    };
    handleAddTile(dup);
    setSelectedTileId(dup.id);
  };

  const handleQuickAddTile = (def: TileDefinition) => {
    const topZIndex = Math.max(0, ...tiles.map((tile) => tile.zIndex));
    const newTile: PlacedTile = {
      id: `tile_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      typeId: def.id,
      gridX: Math.floor((300 - transform.x) / (160 * transform.zoom)),
      gridY: Math.floor((200 - transform.y) / (160 * transform.zoom)),
      rotation: 0,
      zIndex: topZIndex + 1,
    };
    handleAddTile(newTile);
    setSelectedTileId(newTile.id);
    setMobilePanel(null);
  };

  const handleSaveJSON = () => {
    const mapData: RoadNetworkMap = {
      version: '1.0',
      title: 'Driving Sim Road Map',
      gridSize: 160,
      createdAt: new Date().toISOString(),
      tiles,
    };

    const jsonString = JSON.stringify(mapData, null, 2);
    const blob = new Blob([jsonString], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);

    const link = document.createElement('a');
    link.href = url;
    link.download = `road_map_${Date.now()}.json`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    notify('success', 'Saved road map JSON.');
  };

  const handleExportBackup = () => {
    const backup: WorkspaceBackup = {
      format: 'road-tile-editor-backup',
      schemaVersion: 1,
      appVersion: APP_VERSION,
      exportedAt: new Date().toISOString(),
      preferences: {
        theme: themePreference,
      },
      workspace: {
        tiles,
        transform,
        showGrid,
        isSnapEnabled,
        activeTool,
      },
    };
    const blob = new Blob([JSON.stringify(backup, null, 2)], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const link = document.createElement('a');
    link.href = url;
    link.download = `road-editor-backup-${Date.now()}.json`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    notify('success', 'Exported workspace backup JSON.');
  };

  const handleApplyBackup = (backup: ParsedBackup) => {
    setTiles(backup.tiles);
    tilesRef.current = backup.tiles;
    pushHistory(backup.tiles);
    setSelectedTileId(null);
    if (backup.transform) setTransform(backup.transform);
    if (typeof backup.showGrid === 'boolean') setShowGrid(backup.showGrid);
    if (typeof backup.isSnapEnabled === 'boolean') setIsSnapEnabled(backup.isSnapEnabled);
    if (backup.activeTool) setActiveTool(backup.activeTool);
    if (backup.theme) setThemePreference(backup.theme);
    notify('success', `Restored ${backup.tileCount} tile${backup.tileCount === 1 ? '' : 's'} from backup.`);
  };

  const handleClearAllData = () => {
    const emptyDesign: PlacedTile[] = [];
    tilesRef.current = emptyDesign;
    historyRef.current = [emptyDesign];
    historyIndexRef.current = 0;
    setTiles(emptyDesign);
    setHistory([emptyDesign]);
    setHistoryIndex(0);
    setSelectedTileId(null);
    setTransform(DEFAULT_TRANSFORM);
    setShowGrid(true);
    setIsSnapEnabled(true);
    setActiveTool('select');
    setThemePreference('light');
    clearDiagnosticEntries();
    safeRemoveItem(WORKSPACE_STORAGE_KEY);
    notify('success', 'Cleared local workspace data and reset defaults.');
  };

  const applyLoadedMap = (loadedMap: RoadNetworkMap) => {
    setTiles(loadedMap.tiles);
    pushHistory(loadedMap.tiles);
    setSelectedTileId(null);
    notify('success', `Loaded ${loadedMap.tiles.length} tile${loadedMap.tiles.length === 1 ? '' : 's'} from JSON.`);
  };

  const handleLoadJSON = (loadedMap: RoadNetworkMap) => {
    if (tiles.length > 0) {
      setPendingMapLoad(loadedMap);
      return;
    }
    applyLoadedMap(loadedMap);
  };

  const applyPreset = (presetKey: string) => {
    const presetTiles = PRESETS[presetKey];
    if (!presetTiles) {
      notify('error', `Preset "${presetKey}" was not found.`);
      return;
    }
    setTiles(presetTiles);
    pushHistory(presetTiles);
    setSelectedTileId(null);
    notify('info', 'Loaded preset route.');
  };

  const handleLoadPreset = (presetKey: string) => {
    if (!PRESETS[presetKey]) {
      notify('error', `Preset "${presetKey}" was not found.`);
      return;
    }
    if (tiles.length > 0) {
      setPendingPresetKey(presetKey);
      return;
    }
    applyPreset(presetKey);
  };

  const handleClearCanvas = () => {
    if (tiles.length === 0) return;
    setConfirmAction('clear');
  };

  const handleNewDesign = () => {
    if (tiles.length > 0) {
      setConfirmAction('new');
      return;
    }
    const emptyDesign: PlacedTile[] = [];
    tilesRef.current = emptyDesign;
    historyRef.current = [emptyDesign];
    historyIndexRef.current = 0;
    setTiles(emptyDesign);
    setHistory([emptyDesign]);
    setHistoryIndex(0);
    setSelectedTileId(null);
    setTransform(DEFAULT_TRANSFORM);
    setActiveTool('select');
  };

  const handleConfirmAction = () => {
    if (confirmAction === 'clear') {
      setTiles([]);
      pushHistory([]);
      setSelectedTileId(null);
      notify('info', 'Cleared all tiles from canvas.');
    } else if (confirmAction === 'new') {
      const emptyDesign: PlacedTile[] = [];
      tilesRef.current = emptyDesign;
      historyRef.current = [emptyDesign];
      historyIndexRef.current = 0;
      setTiles(emptyDesign);
      setHistory([emptyDesign]);
      setHistoryIndex(0);
      setSelectedTileId(null);
      setTransform(DEFAULT_TRANSFORM);
      setActiveTool('select');
      notify('info', 'Started a new blank design.');
    }
    setConfirmAction(null);
  };

  const handleAutoFix = () => {
    let updatedTiles = [...tiles];
    let changed = false;

    updatedTiles = updatedTiles.map((tile, idx) => {
      const otherTiles = updatedTiles.filter((_, i) => i !== idx);
      const snap = findSnapAlignment(tile, otherTiles);
      if (snap) {
        changed = true;
        return { ...tile, gridX: snap.gridX, gridY: snap.gridY, rotation: snap.rotation };
      }
      return tile;
    });

    if (changed) {
      setTiles(updatedTiles);
      pushHistory(updatedTiles);
      notify('success', 'Auto-aligned adjacent road tiles.');
    } else {
      notify('info', 'No nearby snap alignments found.');
    }
  };

  const selectedTile = tiles.find((t) => t.id === selectedTileId) || null;

  return (
    <div className="w-screen h-screen flex flex-col bg-[var(--bg-app)] text-[var(--text-primary)] overflow-hidden font-sans">
      <Toolbar
        showGrid={showGrid}
        isSnapEnabled={isSnapEnabled}
        activeTool={activeTool}
        canUndo={historyIndex > 0}
        canRedo={historyIndex < history.length - 1}
        tileCount={tiles.length}
        onToggleGrid={() => setShowGrid(!showGrid)}
        onToggleSnap={() => setIsSnapEnabled(!isSnapEnabled)}
        onOpenDiagnostics={() => setIsDiagnosticsOpen(true)}
        onOpenSettings={() => setIsSettingsOpen(true)}
        onSelectTool={setActiveTool}
        onSaveJSON={handleSaveJSON}
        onLoadJSON={handleLoadJSON}
        onExportSVG={() => exportMapToSVG(tiles, 160, notify)}
        onExportGame={() => exportMapToTiledJSON(tiles, 160, notify)}
        onExportPNG={() => exportMapToPNG(tiles, 160, notify)}
        onClearCanvas={handleClearCanvas}
        onLoadPreset={handleLoadPreset}
        onNewDesign={handleNewDesign}
        onUndo={handleUndo}
        onRedo={handleRedo}
        onNotify={notify}
        mobilePanel={mobilePanel}
        onToggleMobilePanel={(panel) => setMobilePanel((cur) => (cur === panel ? null : panel))}
      />

      <div className="flex-1 flex overflow-hidden relative min-h-0">
        <div
          className={`${
            mobilePanel === 'catalog' ? 'block absolute inset-y-0 left-0 z-40 w-[min(20rem,85vw)] shadow-2xl' : 'hidden'
          } md:block md:relative md:w-auto md:shadow-none h-full shrink-0`}
        >
          <Sidebar
            onTileDragStart={(def) => setDraggedType(def)}
            onTileDragEnd={() => setDraggedType(null)}
            onQuickAddTile={handleQuickAddTile}
          />
        </div>

        <main className="flex-1 h-full relative min-w-0">
          <Canvas
            tiles={tiles}
            selectedTileId={selectedTileId}
            transform={transform}
            isSnapEnabled={isSnapEnabled}
            showGrid={showGrid}
            activeTool={activeTool}
            onToolChange={setActiveTool}
            draggedType={draggedType}
            onSelectTile={setSelectedTileId}
            onUpdateTile={handleUpdateTile}
            onUpdateTiles={handleUpdateTiles}
            onPreviewTiles={handlePreviewTiles}
            onCommitPreview={handleCommitPreview}
            onAddTile={handleAddTile}
            onAddTiles={handleAddTiles}
            onDeleteTiles={handleDeleteTiles}
            onTransformChange={setTransform}
            isModalOpen={
              isDiagnosticsOpen ||
              isSettingsOpen ||
              confirmAction !== null ||
              pendingMapLoad !== null ||
              pendingPresetKey !== null
            }
            onUndo={handleUndo}
            onRedo={handleRedo}
          />
        </main>

        <div
          className={`${
            mobilePanel === 'inspector' ? 'block absolute inset-y-0 right-0 z-40 w-[min(20rem,85vw)] shadow-2xl' : 'hidden'
          } md:block md:relative md:w-auto md:shadow-none h-full shrink-0`}
        >
          <PropertyPanel
            selectedTile={selectedTile}
            totalTilesCount={tiles.length}
            onUpdateTile={handleUpdateTile}
            onDeleteTile={handleDeleteTile}
            onDuplicateTile={handleDuplicateTile}
          />
        </div>

        {mobilePanel !== null && (
          <div
            aria-hidden="true"
            onClick={() => setMobilePanel(null)}
            className="md:hidden absolute inset-0 z-30 bg-slate-950/40"
          />
        )}
      </div>

      <DiagnosticsModal
        isOpen={isDiagnosticsOpen}
        tiles={tiles}
        onClose={() => setIsDiagnosticsOpen(false)}
        onSelectTile={(id) => setSelectedTileId(id)}
        onAutoFix={handleAutoFix}
      />

      <SettingsModal
        isOpen={isSettingsOpen}
        onClose={() => setIsSettingsOpen(false)}
        themePreference={themePreference}
        onThemeChange={setThemePreference}
        tileCount={tiles.length}
        defaultTransform={DEFAULT_TRANSFORM}
        onExportBackup={handleExportBackup}
        onApplyBackup={handleApplyBackup}
        onClearAllData={handleClearAllData}
        onNotify={notify}
      />

      <ConfirmDialog
        isOpen={confirmAction !== null}
        title={confirmAction === 'clear' ? 'Clear Canvas?' : 'Start a New Design?'}
        message={
          confirmAction === 'clear'
            ? 'Are you sure you want to remove all road tiles from the canvas?'
            : 'Starting a new design will replace your current canvas and reset undo history.'
        }
        confirmLabel={confirmAction === 'clear' ? 'Clear All' : 'Start New'}
        variant="danger"
        onCancel={() => setConfirmAction(null)}
        onConfirm={handleConfirmAction}
      />

      <ConfirmDialog
        isOpen={pendingMapLoad !== null}
        title="Replace Current Map?"
        message={
          pendingMapLoad
            ? `Validated road map "${pendingMapLoad.title}" with ${pendingMapLoad.tiles.length} tile${pendingMapLoad.tiles.length === 1 ? '' : 's'}. Replace your current canvas?`
            : ''
        }
        confirmLabel="Load Map"
        onCancel={() => setPendingMapLoad(null)}
        onConfirm={() => {
          if (pendingMapLoad) applyLoadedMap(pendingMapLoad);
          setPendingMapLoad(null);
        }}
      />

      <ConfirmDialog
        isOpen={pendingPresetKey !== null}
        title="Load Preset Route?"
        message="Loading a preset will replace your current road tiles on the canvas."
        confirmLabel="Load Preset"
        onCancel={() => setPendingPresetKey(null)}
        onConfirm={() => {
          if (pendingPresetKey) applyPreset(pendingPresetKey);
          setPendingPresetKey(null);
        }}
      />

      <Toast toast={toast} onDismiss={() => setToast(null)} />
    </div>
  );
}
