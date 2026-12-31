import React, { useState, useCallback, useRef, useEffect } from 'react';
import { PlacedTile, TileDefinition, CanvasTransform, RoadNetworkMap } from './types/road';
import {
  PlacedVehicle,
  VehicleControlInput,
  VehicleDefinition,
  VehicleRuntimeFeedback,
  VehicleTypeId,
} from './types/vehicle';
import { PRESETS } from './utils/presets';
import { exportMapToSVG, exportMapToPNG, exportMapToTiledJSON } from './utils/export';
import { analyzePortConnections, findSnapAlignment } from './utils/geometry';
import { getVehicleDefinition } from './utils/vehicleDefinitions';
import {
  getSuggestedHeading,
  isWrongWayOnSurface,
  sampleSurfaceAtPoint,
  validateVehiclePlacement,
} from './utils/roadNavigation';
import { normalizeAngle } from './utils/vehicleCollision';
import { findBestSpawnPose, stepVehicle } from './utils/vehiclePhysics';
import { safeReadJSON, safeRemoveItem, safeWriteJSON } from './utils/storage';
import {
  applyTheme,
  getStoredThemePreference,
  setStoredThemePreference,
  subscribeToSystemTheme,
  ThemePreference,
} from './utils/theme';
import { clearDiagnosticEntries, logWarning } from './utils/diagnosticsLogger';
import {
  ParsedBackup,
  validateTilesArray,
  validateTransform,
  validateVehiclesArray,
  WorkspaceBackup,
} from './utils/validation';
import { Toolbar } from './components/Toolbar';
import { Sidebar } from './components/Sidebar';
import { Canvas } from './components/Canvas';
import { PropertyPanel } from './components/PropertyPanel';
import { VehicleInspector } from './components/VehicleInspector';
import { VehicleHUD } from './components/VehicleHUD';
import { DiagnosticsModal } from './components/DiagnosticsModal';
import { SettingsModal } from './components/SettingsModal';
import { ConfirmDialog } from './components/ConfirmDialog';
import { Toast, ToastMessage } from './components/Toast';

const WORKSPACE_STORAGE_KEY = 'road-tile-editor-workspace-v1';
const DEFAULT_TRANSFORM: CanvasTransform = { x: 120, y: 80, zoom: 0.85 };
const APP_VERSION = typeof __APP_VERSION__ !== 'undefined' ? __APP_VERSION__ : '0.1.0';

interface SavedWorkspace {
  tiles: PlacedTile[];
  vehicles?: PlacedVehicle[];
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
  const vehiclesResult = saved.vehicles !== undefined ? validateVehiclesArray(saved.vehicles) : null;
  return {
    tiles: validated.data,
    vehicles: vehiclesResult && vehiclesResult.ok ? vehiclesResult.data : [],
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
  const [sidebarTab, setSidebarTab] = useState<'tiles' | 'vehicles'>('tiles');
  const [draggedType, setDraggedType] = useState<TileDefinition | null>(null);
  const [draggedVehicle, setDraggedVehicle] = useState<VehicleDefinition | null>(null);

  // Vehicle state
  const initialVehicles = initialWorkspace?.vehicles ?? [];
  const [vehicles, setVehicles] = useState<PlacedVehicle[]>(initialVehicles);
  const vehiclesRef = useRef<PlacedVehicle[]>(initialVehicles);
  vehiclesRef.current = vehicles;
  const [selectedVehicleId, setSelectedVehicleId] = useState<string | null>(null);
  const selectedVehicleIdRef = useRef<string | null>(null);
  selectedVehicleIdRef.current = selectedVehicleId;
  const [vehicleFeedbackById, setVehicleFeedbackById] = useState<Record<string, VehicleRuntimeFeedback>>({});
  const keyInputRef = useRef<VehicleControlInput>({ throttle: 0, brake: 0, steer: 0, handbrake: false });
  const hudInputRef = useRef<VehicleControlInput>({ throttle: 0, brake: 0, steer: 0, handbrake: false });
  const portsCacheRef = useRef(analyzePortConnections(initialTiles));
  const isModalOpenRef = useRef(false);
  isModalOpenRef.current =
    isDiagnosticsOpen ||
    isSettingsOpen ||
    confirmAction !== null ||
    pendingMapLoad !== null ||
    pendingPresetKey !== null;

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
    portsCacheRef.current = analyzePortConnections(tiles);
  }, [tiles]);

  useEffect(() => {
    const workspace: SavedWorkspace = { tiles, vehicles, transform, showGrid, isSnapEnabled, activeTool };
    const result = safeWriteJSON(WORKSPACE_STORAGE_KEY, workspace);
    if (!result.ok && result.error) {
      logWarning('workspace.save', result.error);
    }
  }, [tiles, vehicles, transform, showGrid, isSnapEnabled, activeTool]);

  // Keep surface/direction feedback fresh when tiles or vehicle placement change while stationary
  useEffect(() => {
    setVehicleFeedbackById((prev) => {
      const next: Record<string, VehicleRuntimeFeedback> = {};
      for (const v of vehicles) {
        const surface = sampleSurfaceAtPoint(v.x, v.y, tiles);
        next[v.id] = {
          onSurface: surface.onSurface,
          surfaceKind: surface.kind,
          wrongWay: isWrongWayOnSurface(surface, v.heading),
          blockedBy: prev[v.id]?.blockedBy,
          collidingVehicleIds: prev[v.id]?.collidingVehicleIds ?? [],
          braking: prev[v.id]?.braking ?? false,
        };
      }
      return next;
    });
  }, [tiles, vehicles.length]);

  // Keyboard driving controls (WASD / Arrow keys / Space handbrake) for selected vehicle
  useEffect(() => {
    const held = new Set<string>();
    const syncKeyInput = () => {
      const up = held.has('w') || held.has('arrowup');
      const down = held.has('s') || held.has('arrowdown');
      const left = held.has('a') || held.has('arrowleft');
      const right = held.has('d') || held.has('arrowright');
      keyInputRef.current = {
        throttle: up ? 1 : 0,
        brake: down ? 1 : 0,
        steer: (right ? 1 : 0) - (left ? 1 : 0),
        handbrake: held.has(' '),
      };
    };
    const isDrivingKey = (k: string) =>
      k === 'w' || k === 'a' || k === 's' || k === 'd' ||
      k === 'arrowup' || k === 'arrowdown' || k === 'arrowleft' || k === 'arrowright' || k === ' ';

    const onKeyDown = (e: KeyboardEvent) => {
      if (!selectedVehicleIdRef.current || isModalOpenRef.current) return;
      const target = e.target as HTMLElement | null;
      if (
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement ||
        target instanceof HTMLSelectElement ||
        target?.isContentEditable
      ) {
        return;
      }
      if (e.ctrlKey || e.metaKey || e.altKey) return;
      const k = e.key.toLowerCase();
      if (!isDrivingKey(k)) return;
      e.preventDefault();
      held.add(k);
      syncKeyInput();
    };

    const onKeyUp = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase();
      if (held.delete(k)) syncKeyInput();
    };

    const onBlur = () => {
      held.clear();
      syncKeyInput();
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, []);

  // Real-time vehicle physics simulation loop
  useEffect(() => {
    let rafId = 0;
    let lastTime = performance.now();

    const tick = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - lastTime) / 1000));
      lastTime = now;

      const currentVehicles = vehiclesRef.current;
      if (currentVehicles.length > 0 && !isModalOpenRef.current) {
        const ki = keyInputRef.current;
        const hi = hudInputRef.current;
        const mergedInput: VehicleControlInput = {
          throttle: Math.max(ki.throttle, hi.throttle),
          brake: Math.max(ki.brake, hi.brake),
          steer: Math.abs(hi.steer) > 0.01 ? hi.steer : ki.steer,
          handbrake: !!(ki.handbrake || hi.handbrake),
        };
        const hasManualInput =
          mergedInput.throttle > 0 || mergedInput.brake > 0 || mergedInput.steer !== 0 || !!mergedInput.handbrake;
        const selId = selectedVehicleIdRef.current;
        const needsUpdate = currentVehicles.some(
          (v) => v.isRunning || Math.abs(v.speed) > 0.1 || (hasManualInput && v.id === selId)
        );

        if (needsUpdate) {
          const working = currentVehicles.map((v) => ({ ...v }));
          const nextFeedback: Record<string, VehicleRuntimeFeedback> = {};
          let changed = false;

          for (let i = 0; i < working.length; i++) {
            const v = working[i];
            const isSelected = v.id === selId;
            const inputForVehicle: VehicleControlInput = isSelected
              ? mergedInput
              : { throttle: 0, brake: 0, steer: 0, handbrake: false };
            const others = working.filter((_, idx) => idx !== i);
            const result = stepVehicle(v, dt, inputForVehicle, tilesRef.current, others, portsCacheRef.current);
            if (
              Math.abs(result.vehicle.x - v.x) > 0.001 ||
              Math.abs(result.vehicle.y - v.y) > 0.001 ||
              Math.abs(result.vehicle.heading - v.heading) > 0.01 ||
              Math.abs(result.vehicle.speed - v.speed) > 0.01
            ) {
              changed = true;
            }
            working[i] = result.vehicle;
            nextFeedback[v.id] = result.feedback;
          }

          if (changed) {
            vehiclesRef.current = working;
            setVehicles(working);
          }
          setVehicleFeedbackById(nextFeedback);
        }
      }

      rafId = window.requestAnimationFrame(tick);
    };

    rafId = window.requestAnimationFrame(tick);
    return () => window.cancelAnimationFrame(rafId);
  }, []);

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
        vehicles,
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
    if (backup.vehicles) {
      setVehicles(backup.vehicles);
      vehiclesRef.current = backup.vehicles;
      setSelectedVehicleId(null);
    }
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
    setVehicles([]);
    vehiclesRef.current = [];
    setSelectedVehicleId(null);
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
    setVehicles([]);
    vehiclesRef.current = [];
    setSelectedVehicleId(null);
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

  // --- Vehicle Handlers ---
  const createVehicleInstance = (def: VehicleDefinition, x: number, y: number, heading: number): PlacedVehicle => ({
    id: `veh_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
    typeId: def.id,
    x,
    y,
    heading: normalizeAngle(heading),
    speed: 0,
    targetSpeed: Math.min(def.maxSpeed, Math.round(def.maxSpeed * 0.55)),
    isRunning: false,
    driveMode: 'auto',
    laneSide: 'right',
    respectOneWay: true,
    zIndex: Math.max(0, ...vehiclesRef.current.map((v) => v.zIndex)) + 1,
  });

  const handleQuickAddVehicle = (def: VehicleDefinition) => {
    const pose = findBestSpawnPose(tilesRef.current, def, vehiclesRef.current);
    if (!pose) {
      notify('error', 'No valid road or parking space available for this vehicle.');
      return;
    }
    const created = createVehicleInstance(def, pose.x, pose.y, pose.heading);
    const updated = [...vehiclesRef.current, created];
    vehiclesRef.current = updated;
    setVehicles(updated);
    setSelectedTileId(null);
    setSelectedVehicleId(created.id);
    setMobilePanel(null);
    notify('success', `Placed ${def.name} on the road.`);
  };

  const handleDropVehicle = (def: VehicleDefinition, x: number, y: number) => {
    const heading = getSuggestedHeading(x, y, tilesRef.current);
    const check = validateVehiclePlacement(x, y, heading, def, tilesRef.current, vehiclesRef.current);
    if (!check.valid) {
      const msg =
        check.reason === 'vehicle_collision'
          ? 'Cannot place vehicle overlapping another vehicle.'
          : check.reason === 'barricade'
            ? 'Cannot place vehicle on a barricade.'
            : check.reason === 'median'
              ? 'Cannot place vehicle on a divided median.'
              : 'Vehicles must be placed inside valid road or parking tiles.';
      notify('error', msg);
      return;
    }
    const created = createVehicleInstance(def, x, y, heading);
    const updated = [...vehiclesRef.current, created];
    vehiclesRef.current = updated;
    setVehicles(updated);
    setSelectedTileId(null);
    setSelectedVehicleId(created.id);
    notify('success', `Placed ${def.name}.`);
  };

  const handleMoveVehicle = useCallback((id: string, x: number, y: number, heading?: number) => {
    setVehicles((prev) => {
      const next = prev.map((v) =>
        v.id === id ? { ...v, x, y, heading: heading !== undefined ? normalizeAngle(heading) : v.heading, speed: 0 } : v
      );
      vehiclesRef.current = next;
      return next;
    });
  }, []);

  const handleUpdateVehicle = (updatedVehicle: PlacedVehicle) => {
    const next = vehiclesRef.current.map((v) => (v.id === updatedVehicle.id ? updatedVehicle : v));
    vehiclesRef.current = next;
    setVehicles(next);
  };

  const handleChangeVehicleType = (vehicleId: string, nextTypeId: VehicleTypeId) => {
    const current = vehiclesRef.current.find((v) => v.id === vehicleId);
    if (!current) return;
    const nextDef = getVehicleDefinition(nextTypeId);
    const check = validateVehiclePlacement(
      current.x,
      current.y,
      current.heading,
      nextDef,
      tilesRef.current,
      vehiclesRef.current,
      vehicleId
    );
    if (!check.valid) {
      notify('error', `A ${nextDef.name} does not fit at this spot without leaving the road or colliding.`);
      return;
    }
    handleUpdateVehicle({
      ...current,
      typeId: nextTypeId,
      targetSpeed: Math.min(nextDef.maxSpeed, Math.max(20, current.targetSpeed)),
      maxSpeedOverride: undefined,
      speed: Math.min(current.speed, nextDef.maxSpeed),
    });
  };

  const handleRotateVehicle = useCallback((vehicleId: string, deltaDeg: number) => {
    const current = vehiclesRef.current.find((v) => v.id === vehicleId);
    if (!current) return;
    const nextHeading = normalizeAngle(current.heading + deltaDeg);
    const def = getVehicleDefinition(current.typeId);
    const check = validateVehiclePlacement(
      current.x,
      current.y,
      nextHeading,
      def,
      tilesRef.current,
      vehiclesRef.current,
      vehicleId
    );
    if (!check.valid) {
      notify('error', 'Cannot rotate here—vehicle would cross a boundary or collide.');
      return;
    }
    const next = vehiclesRef.current.map((v) => (v.id === vehicleId ? { ...v, heading: nextHeading } : v));
    vehiclesRef.current = next;
    setVehicles(next);
  }, [notify]);

  const handleDeleteVehicle = useCallback((vehicleId: string) => {
    const next = vehiclesRef.current.filter((v) => v.id !== vehicleId);
    vehiclesRef.current = next;
    setVehicles(next);
    setSelectedVehicleId((cur) => (cur === vehicleId ? null : cur));
  }, []);

  const handleDuplicateVehicle = (vehicle: PlacedVehicle) => {
    const def = getVehicleDefinition(vehicle.typeId);
    const pose = findBestSpawnPose(tilesRef.current, def, vehiclesRef.current);
    if (!pose) {
      notify('error', 'No free road or parking space available to duplicate this vehicle.');
      return;
    }
    const dup: PlacedVehicle = {
      ...vehicle,
      id: `veh_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      x: pose.x,
      y: pose.y,
      heading: pose.heading,
      speed: 0,
      isRunning: false,
      zIndex: Math.max(0, ...vehiclesRef.current.map((v) => v.zIndex)) + 1,
    };
    const next = [...vehiclesRef.current, dup];
    vehiclesRef.current = next;
    setVehicles(next);
    setSelectedVehicleId(dup.id);
  };

  const handleAdjustVehicleSpeed = (vehicleId: string, deltaPxPerSec: number) => {
    const current = vehiclesRef.current.find((v) => v.id === vehicleId);
    if (!current) return;
    const def = getVehicleDefinition(current.typeId);
    const maxCap = Math.min(def.maxSpeed, current.maxSpeedOverride ?? def.maxSpeed);
    const nextSpeed = Math.max(-def.maxReverseSpeed, Math.min(maxCap, current.speed + deltaPxPerSec));
    const nextTarget = Math.max(20, Math.min(maxCap, Math.abs(nextSpeed) || current.targetSpeed));
    handleUpdateVehicle({
      ...current,
      speed: nextSpeed,
      targetSpeed: deltaPxPerSec > 0 ? nextTarget : Math.max(20, current.targetSpeed + deltaPxPerSec),
      isRunning: Math.abs(nextSpeed) > 1 ? true : current.isRunning,
    });
  };

  const handleEmergencyStop = () => {
    if (!selectedVehicleId) return;
    const current = vehiclesRef.current.find((v) => v.id === selectedVehicleId);
    if (!current) return;
    handleUpdateVehicle({ ...current, speed: 0, isRunning: false });
  };

  const isAnyVehicleRunning = vehicles.some((v) => v.isRunning);
  const handleToggleSimulation = () => {
    if (vehiclesRef.current.length === 0) return;
    const nextRunning = !isAnyVehicleRunning;
    const next = vehiclesRef.current.map((v) => ({
      ...v,
      isRunning: nextRunning,
      speed: nextRunning ? v.speed : 0,
    }));
    vehiclesRef.current = next;
    setVehicles(next);
  };

  const selectedTile = tiles.find((t) => t.id === selectedTileId) || null;
  const selectedVehicle = vehicles.find((v) => v.id === selectedVehicleId) || null;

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
        vehicleCount={vehicles.length}
        isSimulationRunning={isAnyVehicleRunning}
        onToggleSimulation={handleToggleSimulation}
        onOpenVehiclesTab={() => {
          setSidebarTab('vehicles');
          setMobilePanel('catalog');
        }}
      />

      <div className="flex-1 flex overflow-hidden relative min-h-0">
        <div
          className={`${
            mobilePanel === 'catalog' ? 'block absolute inset-y-0 left-0 z-40 w-[min(20rem,85vw)] shadow-2xl' : 'hidden'
          } md:block md:relative md:w-auto md:shadow-none h-full shrink-0`}
        >
          <Sidebar
            activeTab={sidebarTab}
            onTabChange={setSidebarTab}
            onTileDragStart={(def) => setDraggedType(def)}
            onTileDragEnd={() => setDraggedType(null)}
            onQuickAddTile={handleQuickAddTile}
            onVehicleDragStart={(def) => setDraggedVehicle(def)}
            onVehicleDragEnd={() => setDraggedVehicle(null)}
            onQuickAddVehicle={handleQuickAddVehicle}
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
            vehicles={vehicles}
            selectedVehicleId={selectedVehicleId}
            vehicleFeedbackById={vehicleFeedbackById}
            draggedVehicle={draggedVehicle}
            onSelectVehicle={setSelectedVehicleId}
            onDropVehicle={handleDropVehicle}
            onMoveVehicle={handleMoveVehicle}
            onRotateVehicle={handleRotateVehicle}
            onDeleteVehicle={handleDeleteVehicle}
          />

          {selectedVehicle && (
            <VehicleHUD
              vehicle={selectedVehicle}
              feedback={vehicleFeedbackById[selectedVehicle.id]}
              onToggleRun={() =>
                handleUpdateVehicle({
                  ...selectedVehicle,
                  isRunning: !selectedVehicle.isRunning,
                  speed: selectedVehicle.isRunning ? 0 : selectedVehicle.speed,
                })
              }
              onEmergencyStop={handleEmergencyStop}
              onSetControl={(partial) => {
                hudInputRef.current = { ...hudInputRef.current, ...partial };
              }}
            />
          )}
        </main>

        <div
          className={`${
            mobilePanel === 'inspector' ? 'block absolute inset-y-0 right-0 z-40 w-[min(20rem,85vw)] shadow-2xl' : 'hidden'
          } md:block md:relative md:w-auto md:shadow-none h-full shrink-0`}
        >
          {selectedVehicle ? (
            <VehicleInspector
              vehicle={selectedVehicle}
              feedback={vehicleFeedbackById[selectedVehicle.id]}
              totalVehiclesCount={vehicles.length}
              onUpdateVehicle={handleUpdateVehicle}
              onChangeVehicleType={handleChangeVehicleType}
              onRotateVehicle={handleRotateVehicle}
              onDeleteVehicle={handleDeleteVehicle}
              onDuplicateVehicle={handleDuplicateVehicle}
              onAdjustSpeed={handleAdjustVehicleSpeed}
            />
          ) : (
            <PropertyPanel
              selectedTile={selectedTile}
              totalTilesCount={tiles.length}
              onUpdateTile={handleUpdateTile}
              onDeleteTile={handleDeleteTile}
              onDuplicateTile={handleDuplicateTile}
            />
          )}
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
