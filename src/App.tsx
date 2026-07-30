import React, { useState, useCallback, useRef, useEffect } from 'react';
import { PlacedTile, TileDefinition, CanvasTransform, RoadNetworkMap } from './types/road';
import { PRESETS } from './utils/presets';
import { exportMapToSVG, exportMapToPNG, exportMapToTiledJSON } from './utils/export';
import { findSnapAlignment } from './utils/geometry';
import { Toolbar } from './components/Toolbar';
import { Sidebar } from './components/Sidebar';
import { Canvas } from './components/Canvas';
import { PropertyPanel } from './components/PropertyPanel';
import { DiagnosticsModal } from './components/DiagnosticsModal';

const WORKSPACE_STORAGE_KEY = 'road-tile-editor-workspace-v1';
const DEFAULT_TRANSFORM: CanvasTransform = { x: 120, y: 80, zoom: 0.85 };

interface SavedWorkspace {
  tiles: PlacedTile[];
  transform: CanvasTransform;
  showGrid: boolean;
  isSnapEnabled: boolean;
  activeTool: 'select' | 'pan';
}

function loadSavedWorkspace(): SavedWorkspace | null {
  try {
    const raw = localStorage.getItem(WORKSPACE_STORAGE_KEY);
    if (!raw) return null;
    const saved = JSON.parse(raw) as Partial<SavedWorkspace>;
    if (!Array.isArray(saved.tiles)) return null;
    return {
      tiles: saved.tiles,
      transform: saved.transform ?? DEFAULT_TRANSFORM,
      showGrid: saved.showGrid ?? true,
      isSnapEnabled: saved.isSnapEnabled ?? true,
      activeTool: saved.activeTool === 'pan' ? 'pan' : 'select',
    };
  } catch {
    return null;
  }
}

const initialWorkspace = loadSavedWorkspace();

export default function App() {
  // Main road network state with preset default
  const initialTiles = initialWorkspace?.tiles ?? PRESETS.city_loop;
  const [tiles, setTiles] = useState<PlacedTile[]>(initialTiles);
  const tilesRef = useRef<PlacedTile[]>(initialTiles);
  tilesRef.current = tiles;
  const [selectedTileId, setSelectedTileId] = useState<string | null>(null);
  const [isDiagnosticsOpen, setIsDiagnosticsOpen] = useState<boolean>(false);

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

  useEffect(() => {
    const workspace: SavedWorkspace = { tiles, transform, showGrid, isSnapEnabled, activeTool };
    try {
      localStorage.setItem(WORKSPACE_STORAGE_KEY, JSON.stringify(workspace));
    } catch {
      // Keep the editor usable when browser storage is unavailable.
    }
  }, [tiles, transform, showGrid, isSnapEnabled, activeTool]);

  // Save current state to Undo history stack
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

  // Add new tile to map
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

  // Update existing tile in map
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

  // Delete tile from map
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

  // Duplicate tile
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

  // Quick click add tile from palette
  const handleQuickAddTile = (def: TileDefinition) => {
    const newTile: PlacedTile = {
      id: `tile_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      typeId: def.id,
      gridX: Math.floor((300 - transform.x) / (160 * transform.zoom)),
      gridY: Math.floor((200 - transform.y) / (160 * transform.zoom)),
      rotation: 0,
      zIndex: tiles.length + 1,
    };
    handleAddTile(newTile);
    setSelectedTileId(newTile.id);
  };

  // Save map JSON file download
  const handleSaveJSON = () => {
    const mapData: RoadNetworkMap = {
      version: '1.0',
      title: 'Driving Sim Road Map',
      gridSize: 160,
      createdAt: new Date().toISOString(),
      tiles: tiles,
    };

    const jsonString = JSON.stringify(mapData, null, 2);
    const blob = new Blob([jsonString], { type: 'application/json' });
    const url = URL.createObjectURL(blob);

    const link = document.createElement('a');
    link.href = url;
    link.download = `road_map_${Date.now()}.json`;
    document.body.appendChild(link);
    link.click();
    document.body.removeChild(link);
  };

  // Load map JSON
  const handleLoadJSON = (loadedMap: RoadNetworkMap) => {
    if (Array.isArray(loadedMap.tiles)) {
      setTiles(loadedMap.tiles);
      pushHistory(loadedMap.tiles);
      setSelectedTileId(null);
    }
  };

  // Load Preset route
  const handleLoadPreset = (presetKey: string) => {
    const presetTiles = PRESETS[presetKey];
    if (presetTiles) {
      setTiles(presetTiles);
      pushHistory(presetTiles);
      setSelectedTileId(null);
    }
  };

  // Clear Canvas
  const handleClearCanvas = () => {
    if (tiles.length === 0) return;
    if (confirm('Are you sure you want to clear all road tiles from the canvas?')) {
      setTiles([]);
      pushHistory([]);
      setSelectedTileId(null);
    }
  };

  const handleNewDesign = () => {
    if (tiles.length > 0 && !confirm('Start a new design? The current canvas will be replaced.')) return;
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

  // Auto-align nearest roads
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
    }
  };

  const selectedTile = tiles.find((t) => t.id === selectedTileId) || null;

  return (
    <div className="w-screen h-screen flex flex-col bg-slate-950 text-slate-100 overflow-hidden font-sans">
      {/* Top Header Toolbar */}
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
        onSelectTool={setActiveTool}
        onSaveJSON={handleSaveJSON}
        onLoadJSON={handleLoadJSON}
        onExportSVG={() => exportMapToSVG(tiles)}
        onExportGame={() => exportMapToTiledJSON(tiles)}
        onExportPNG={() => exportMapToPNG(tiles)}
        onClearCanvas={handleClearCanvas}
        onLoadPreset={handleLoadPreset}
        onNewDesign={handleNewDesign}
        onUndo={handleUndo}
        onRedo={handleRedo}
      />

      {/* Main Workspace Layout */}
      <div className="flex-1 flex overflow-hidden relative">
        {/* Left Catalog Sidebar */}
        <Sidebar
          onTileDragStart={(def) => setDraggedType(def)}
          onTileDragEnd={() => setDraggedType(null)}
          onQuickAddTile={handleQuickAddTile}
        />

        {/* Center SVG Interactive Canvas Workspace */}
        <main className="flex-1 h-full relative">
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
          />
        </main>

        {/* Right Inspector Property Panel */}
        <PropertyPanel
          selectedTile={selectedTile}
          totalTilesCount={tiles.length}
          onUpdateTile={handleUpdateTile}
          onDeleteTile={handleDeleteTile}
          onDuplicateTile={handleDuplicateTile}
        />
      </div>

      {/* Network Diagnostics Test Suite Modal */}
      <DiagnosticsModal
        isOpen={isDiagnosticsOpen}
        tiles={tiles}
        onClose={() => setIsDiagnosticsOpen(false)}
        onSelectTile={(id) => setSelectedTileId(id)}
        onAutoFix={handleAutoFix}
      />
    </div>
  );
}
