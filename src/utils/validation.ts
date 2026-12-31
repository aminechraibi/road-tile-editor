import { CanvasTransform, LaneMode, MiddleLineType, PlacedTile, RoadNetworkMap } from '../types/road';
import { PlacedVehicle, VehicleTypeId } from '../types/vehicle';
import { isThemePreference, ThemePreference } from './theme';
import { TILE_DEFINITIONS } from './tileDefinitions';
import { VEHICLE_DEFINITIONS } from './vehicleDefinitions';

export const MAX_IMPORT_BYTES = 5 * 1024 * 1024; // 5 MB safety limit
export const MAX_TILES_COUNT = 2000;
export const MAX_VEHICLES_COUNT = 200;

const VALID_MIDDLE_LINES = new Set<MiddleLineType>(['none', 'dashed', 'solid', 'double_yellow', 'divided']);
const VALID_LANE_MODES = new Set<LaneMode>(['standard', 'one_way', 'two_way']);
const VALID_TILE_IDS = new Set(TILE_DEFINITIONS.map((def) => def.id));
const VALID_VEHICLE_IDS = new Set<string>(VEHICLE_DEFINITIONS.map((def) => def.id));

export interface WorkspaceSnapshot {
  tiles: PlacedTile[];
  transform?: CanvasTransform;
  showGrid?: boolean;
  isSnapEnabled?: boolean;
  activeTool?: 'select' | 'pan';
}

export interface WorkspaceBackup {
  format: 'road-tile-editor-backup';
  schemaVersion: 1;
  appVersion: string;
  exportedAt: string;
  preferences?: {
    theme?: ThemePreference;
  };
  workspace: {
    tiles: PlacedTile[];
    vehicles?: PlacedVehicle[];
    transform: CanvasTransform;
    showGrid: boolean;
    isSnapEnabled: boolean;
    activeTool: 'select' | 'pan';
  };
}

export interface ValidationResult<T> {
  ok: true;
  data: T;
  warnings: string[];
}

export interface ValidationError {
  ok: false;
  error: string;
}

function isFiniteNumber(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function isKnownTileType(typeId: string): boolean {
  return VALID_TILE_IDS.has(typeId) || typeId.startsWith('straight') || typeId.includes('straight');
}

export function validatePlacedTile(value: unknown, index: number): { tile: PlacedTile | null; warning?: string } {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return { tile: null, warning: `Tile at index ${index} is not an object.` };
  }
  const raw = value as Record<string, unknown>;
  if (typeof raw.id !== 'string' || raw.id.trim().length === 0 || raw.id.length > 128) {
    return { tile: null, warning: `Tile at index ${index} has an invalid id.` };
  }
  if (typeof raw.typeId !== 'string' || !isKnownTileType(raw.typeId)) {
    return { tile: null, warning: `Tile "${raw.id}" uses an unknown typeId.` };
  }
  if (!isFiniteNumber(raw.gridX) || !isFiniteNumber(raw.gridY) || Math.abs(raw.gridX) > 10000 || Math.abs(raw.gridY) > 10000) {
    return { tile: null, warning: `Tile "${raw.id}" has out-of-range coordinates.` };
  }
  const rotation = isFiniteNumber(raw.rotation) ? (((Math.round(raw.rotation / 90) * 90) % 360) + 360) % 360 : 0;
  const zIndex = isFiniteNumber(raw.zIndex) ? Math.max(-10000, Math.min(100000, Math.round(raw.zIndex))) : index + 1;

  const tile: PlacedTile = {
    id: raw.id,
    typeId: raw.typeId,
    gridX: Math.round(raw.gridX),
    gridY: Math.round(raw.gridY),
    rotation,
    zIndex,
  };

  if (typeof raw.label === 'string') {
    tile.label = raw.label.slice(0, 80);
  }
  if (typeof raw.customColor === 'string' && /^#[0-9a-fA-F]{3,8}$/.test(raw.customColor)) {
    tile.customColor = raw.customColor;
  }
  if (isFiniteNumber(raw.bezierOffset)) {
    tile.bezierOffset = Math.max(-80, Math.min(80, raw.bezierOffset));
  }
  if (typeof raw.hasMiddleLine === 'boolean') {
    tile.hasMiddleLine = raw.hasMiddleLine;
  }
  if (typeof raw.middleLineType === 'string' && VALID_MIDDLE_LINES.has(raw.middleLineType as MiddleLineType)) {
    tile.middleLineType = raw.middleLineType as MiddleLineType;
  }
  if (typeof raw.laneMode === 'string' && VALID_LANE_MODES.has(raw.laneMode as LaneMode)) {
    tile.laneMode = raw.laneMode as LaneMode;
  }
  if (typeof raw.isNarrow === 'boolean') {
    tile.isNarrow = raw.isNarrow;
  }
  if (typeof raw.startBlocked === 'boolean') {
    tile.startBlocked = raw.startBlocked;
  }
  if (typeof raw.endBlocked === 'boolean') {
    tile.endBlocked = raw.endBlocked;
  }
  if (typeof raw.port3Blocked === 'boolean') {
    tile.port3Blocked = raw.port3Blocked;
  }
  if (typeof raw.port4Blocked === 'boolean') {
    tile.port4Blocked = raw.port4Blocked;
  }

  return { tile };
}

export function validateTransform(value: unknown, fallback: CanvasTransform): CanvasTransform {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return fallback;
  const raw = value as Record<string, unknown>;
  const x = isFiniteNumber(raw.x) && Math.abs(raw.x) <= 1_000_000 ? raw.x : fallback.x;
  const y = isFiniteNumber(raw.y) && Math.abs(raw.y) <= 1_000_000 ? raw.y : fallback.y;
  const zoom = isFiniteNumber(raw.zoom) ? Math.min(3.0, Math.max(0.25, raw.zoom)) : fallback.zoom;
  return { x, y, zoom };
}

export function validateTilesArray(input: unknown): ValidationResult<PlacedTile[]> | ValidationError {
  if (!Array.isArray(input)) {
    return { ok: false, error: 'Expected a list of road tiles.' };
  }
  if (input.length > MAX_TILES_COUNT) {
    return { ok: false, error: `Too many tiles (${input.length}). Maximum supported is ${MAX_TILES_COUNT}.` };
  }
  const tiles: PlacedTile[] = [];
  const seenIds = new Set<string>();
  const warnings: string[] = [];

  for (let i = 0; i < input.length; i++) {
    const res = validatePlacedTile(input[i], i);
    if (!res.tile) {
      return { ok: false, error: res.warning || `Invalid tile at index ${i}.` };
    }
    if (seenIds.has(res.tile.id)) {
      const uniqueId = `${res.tile.id}_${i}`;
      warnings.push(`Renamed duplicate tile ID "${res.tile.id}" to "${uniqueId}".`);
      res.tile.id = uniqueId;
    }
    seenIds.add(res.tile.id);
    tiles.push(res.tile);
  }

  return { ok: true, data: tiles, warnings };
}

export function validatePlacedVehicle(value: unknown, index: number): { vehicle: PlacedVehicle | null; warning?: string } {
  if (!value || typeof value !== 'object' || Array.isArray(value)) {
    return { vehicle: null, warning: `Vehicle at index ${index} is not an object.` };
  }
  const raw = value as Record<string, unknown>;
  if (typeof raw.id !== 'string' || raw.id.trim().length === 0 || raw.id.length > 128) {
    return { vehicle: null, warning: `Vehicle at index ${index} has an invalid id.` };
  }
  if (typeof raw.typeId !== 'string' || !VALID_VEHICLE_IDS.has(raw.typeId)) {
    return { vehicle: null, warning: `Vehicle "${raw.id}" uses an unknown typeId.` };
  }
  if (!isFiniteNumber(raw.x) || !isFiniteNumber(raw.y) || Math.abs(raw.x) > 1_000_000 || Math.abs(raw.y) > 1_000_000) {
    return { vehicle: null, warning: `Vehicle "${raw.id}" has out-of-range coordinates.` };
  }
  const heading = isFiniteNumber(raw.heading) ? (((raw.heading % 360) + 360) % 360) : 0;
  const speed = isFiniteNumber(raw.speed) ? Math.max(-200, Math.min(400, raw.speed)) : 0;
  const targetSpeed = isFiniteNumber(raw.targetSpeed) ? Math.max(0, Math.min(400, raw.targetSpeed)) : 120;
  const zIndex = isFiniteNumber(raw.zIndex) ? Math.max(0, Math.min(100000, Math.round(raw.zIndex))) : index + 1;

  const vehicle: PlacedVehicle = {
    id: raw.id,
    typeId: raw.typeId as VehicleTypeId,
    x: raw.x,
    y: raw.y,
    heading,
    speed,
    targetSpeed,
    isRunning: typeof raw.isRunning === 'boolean' ? raw.isRunning : false,
    driveMode: raw.driveMode === 'auto' ? 'auto' : 'manual',
    laneSide: raw.laneSide === 'left' ? 'left' : 'right',
    respectOneWay: typeof raw.respectOneWay === 'boolean' ? raw.respectOneWay : true,
    zIndex,
  };
  if (typeof raw.label === 'string') {
    vehicle.label = raw.label.slice(0, 60);
  }
  if (isFiniteNumber(raw.maxSpeedOverride) && raw.maxSpeedOverride > 0 && raw.maxSpeedOverride <= 400) {
    vehicle.maxSpeedOverride = raw.maxSpeedOverride;
  }
  return { vehicle };
}

export function validateVehiclesArray(input: unknown): ValidationResult<PlacedVehicle[]> | ValidationError {
  if (!Array.isArray(input)) {
    return { ok: false, error: 'Expected a list of vehicles.' };
  }
  if (input.length > MAX_VEHICLES_COUNT) {
    return { ok: false, error: `Too many vehicles (${input.length}). Maximum supported is ${MAX_VEHICLES_COUNT}.` };
  }
  const vehicles: PlacedVehicle[] = [];
  const seenIds = new Set<string>();
  const warnings: string[] = [];
  for (let i = 0; i < input.length; i++) {
    const res = validatePlacedVehicle(input[i], i);
    if (!res.vehicle) {
      warnings.push(res.warning || `Skipped invalid vehicle at index ${i}.`);
      continue;
    }
    if (seenIds.has(res.vehicle.id)) {
      res.vehicle.id = `${res.vehicle.id}_${i}`;
    }
    seenIds.add(res.vehicle.id);
    vehicles.push(res.vehicle);
  }
  return { ok: true, data: vehicles, warnings };
}

export function validateRoadMapJSON(rawText: string): ValidationResult<RoadNetworkMap> | ValidationError {
  if (rawText.length > MAX_IMPORT_BYTES) {
    return { ok: false, error: 'File is too large. Maximum supported size is 5 MB.' };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    return { ok: false, error: 'File is not valid JSON.' };
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { ok: false, error: 'Invalid road map structure.' };
  }
  const obj = parsed as Record<string, unknown>;
  const tilesResult = validateTilesArray(obj.tiles);
  if (tilesResult.ok === false) return { ok: false, error: tilesResult.error };

  return {
    ok: true,
    data: {
      version: typeof obj.version === 'string' ? obj.version.slice(0, 32) : '1.0',
      title: typeof obj.title === 'string' ? obj.title.slice(0, 120) : 'Imported Road Map',
      gridSize: isFiniteNumber(obj.gridSize) && obj.gridSize > 0 && obj.gridSize <= 1024 ? obj.gridSize : 160,
      createdAt: typeof obj.createdAt === 'string' ? obj.createdAt.slice(0, 64) : new Date().toISOString(),
      tiles: tilesResult.data,
    },
    warnings: tilesResult.warnings,
  };
}

export interface ParsedBackup {
  tiles: PlacedTile[];
  vehicles?: PlacedVehicle[];
  transform?: CanvasTransform;
  showGrid?: boolean;
  isSnapEnabled?: boolean;
  activeTool?: 'select' | 'pan';
  theme?: ThemePreference;
  sourceFormat: 'backup' | 'road-map';
  tileCount: number;
}

export function validateBackupJSON(rawText: string, defaultTransform: CanvasTransform): ValidationResult<ParsedBackup> | ValidationError {
  if (rawText.length > MAX_IMPORT_BYTES) {
    return { ok: false, error: 'Backup file is too large. Maximum supported size is 5 MB.' };
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    return { ok: false, error: 'Backup file is not valid JSON.' };
  }
  if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
    return { ok: false, error: 'Backup file must contain a JSON object.' };
  }
  const obj = parsed as Record<string, unknown>;

  // Full workspace backup format
  if (obj.format === 'road-tile-editor-backup' && obj.workspace && typeof obj.workspace === 'object') {
    if (obj.schemaVersion !== 1) {
      return { ok: false, error: `Unsupported backup schema version: ${String(obj.schemaVersion)}.` };
    }
    const ws = obj.workspace as Record<string, unknown>;
    const tilesResult = validateTilesArray(ws.tiles);
    if (tilesResult.ok === false) return { ok: false, error: tilesResult.error };

    const prefs = obj.preferences && typeof obj.preferences === 'object' ? (obj.preferences as Record<string, unknown>) : undefined;
    const theme = prefs && isThemePreference(prefs.theme) ? prefs.theme : undefined;
    const vehiclesResult = ws.vehicles !== undefined ? validateVehiclesArray(ws.vehicles) : null;
    const vehicles = vehiclesResult && vehiclesResult.ok ? vehiclesResult.data : undefined;

    return {
      ok: true,
      data: {
        sourceFormat: 'backup',
        tiles: tilesResult.data,
        vehicles,
        tileCount: tilesResult.data.length,
        transform: validateTransform(ws.transform, defaultTransform),
        showGrid: typeof ws.showGrid === 'boolean' ? ws.showGrid : undefined,
        isSnapEnabled: typeof ws.isSnapEnabled === 'boolean' ? ws.isSnapEnabled : undefined,
        activeTool: ws.activeTool === 'pan' ? 'pan' : ws.activeTool === 'select' ? 'select' : undefined,
        theme,
      },
      warnings: tilesResult.warnings,
    };
  }

  // Backward-compatible RoadNetworkMap format
  if (Array.isArray(obj.tiles)) {
    const tilesResult = validateTilesArray(obj.tiles);
    if (tilesResult.ok === false) return { ok: false, error: tilesResult.error };
    return {
      ok: true,
      data: {
        sourceFormat: 'road-map',
        tiles: tilesResult.data,
        tileCount: tilesResult.data.length,
      },
      warnings: tilesResult.warnings,
    };
  }

  return { ok: false, error: 'Unrecognized JSON format. Expected a 2D Road Editor backup or road map file.' };
}
