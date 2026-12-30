import { describe, expect, it } from 'vitest';
import type { PlacedTile } from '../types/road';
import { CELL_SIZE, ROAD_WIDTH } from './constants';
import {
  analyzePortConnections,
  findSnapAlignment,
  getAbsolutePorts,
  getEffectiveGridSize,
  runNetworkDiagnostics,
} from './geometry';
import { TILE_DEFINITIONS } from './tileDefinitions';

const tile = (overrides: Partial<PlacedTile> = {}): PlacedTile => ({
  id: 'tile',
  typeId: 'straight',
  gridX: 0,
  gridY: 0,
  rotation: 0,
  zIndex: 0,
  ...overrides,
});

describe('road connection geometry', () => {
  it('defines every port exactly on a tile boundary', () => {
    for (const def of TILE_DEFINITIONS) {
      const width = def.gridCols * CELL_SIZE;
      const height = def.gridRows * CELL_SIZE;
      for (const port of def.ports) {
        expect(port.x === 0 || port.x === width || port.y === 0 || port.y === height).toBe(true);
        expect(port.dir === 'N' ? port.y : port.dir === 'S' ? port.y - height : port.dir === 'W' ? port.x : port.x - width).toBe(0);
      }
    }
  });

  it('rotates ports into the effective top-left-aligned bounds', () => {
    const rectangularDef = {
      id: 'test_rect', name: 'Rect', category: 'straights' as const,
      gridCols: 1, gridRows: 2, description: 'test',
      ports: [{ id: 'N', x: 80, y: 0, dir: 'N' as const }],
    };
    TILE_DEFINITIONS.push(rectangularDef);
    try {
      const placed = tile({ typeId: 'test_rect', gridX: 3, gridY: 4, rotation: 90 });
      const [port] = getAbsolutePorts(placed);
      const size = getEffectiveGridSize(rectangularDef, placed.rotation);
      expect(size).toEqual({ cols: 2, rows: 1 });
      expect(port).toMatchObject({ x: 5 * CELL_SIZE, y: 4 * CELL_SIZE + 80, dir: 'E' });
    } finally {
      TILE_DEFINITIONS.pop();
    }
  });

  it('connects only exactly aligned, compatible ports', () => {
    const aligned = analyzePortConnections([
      tile({ id: 'a' }),
      tile({ id: 'b', gridY: -1 }),
    ]);
    expect(aligned.filter((port) => port.isConnected)).toHaveLength(2);

    const offsetDef = TILE_DEFINITIONS.find((def) => def.id === 'straight')!;
    const originalX = offsetDef.ports[0].x;
    offsetDef.ports[0].x = originalX + 1;
    try {
      const offset = analyzePortConnections([
        tile({ id: 'a' }),
        tile({ id: 'b', gridY: -1, rotation: 180 }),
      ]);
      expect(offset.some((port) => port.isConnected)).toBe(false);
    } finally {
      offsetDef.ports[0].x = originalX;
    }
  });

  it('requires matching road widths', () => {
    const narrowDef = {
      id: 'test_narrow', name: 'Narrow', category: 'straights' as const,
      gridCols: 1, gridRows: 1, description: 'test',
      ports: [{ id: 'S', x: 80, y: CELL_SIZE, dir: 'S' as const, width: ROAD_WIDTH - 20 }],
    };
    TILE_DEFINITIONS.push(narrowDef);
    try {
      const ports = analyzePortConnections([
        tile({ id: 'a' }),
        tile({ id: 'b', typeId: 'test_narrow', gridY: -1 }),
      ]);
      expect(ports.some((port) => port.isConnected)).toBe(false);
    } finally {
      TILE_DEFINITIONS.pop();
    }
  });

  it('does not connect narrow asphalt to a standard-width port', () => {
    const ports = analyzePortConnections([
      tile({ id: 'standard' }),
      tile({ id: 'narrow', gridY: -1, isNarrow: true }),
    ]);
    expect(ports.some((port) => port.isConnected)).toBe(false);
  });

  it('snaps a nearby port to the exact target coordinate', () => {
    const active = tile({ id: 'active', gridX: 0, gridY: 1 });
    const target = tile({ id: 'target', gridX: 0, gridY: 0 });
    const result = findSnapAlignment(active, [target], CELL_SIZE + 1);
    expect(result).not.toBeNull();
    const moved = getAbsolutePorts({ ...active, ...result! });
    const targets = getAbsolutePorts(target);
    expect(moved.some((a) => targets.some((b) => a.x === b.x && a.y === b.y && a.dir !== b.dir))).toBe(true);
  });

  it('treats barricaded ports as closed rather than open endpoints', () => {
    const diagnostics = runNetworkDiagnostics([
      tile({ id: 'a', endBlocked: true }),
      tile({ id: 'b', gridY: -1, startBlocked: true }),
    ]);

    expect(diagnostics.openEndpointsCount).toBe(0);
    expect(diagnostics.unconnectedTiles).toEqual([]);
    expect(diagnostics.isValidCircuit).toBe(true);
  });

  it('rejects disconnected closed islands in isValidCircuit', () => {
    const diagnostics = runNetworkDiagnostics([
      tile({ id: 'a1', gridX: 0, gridY: 0, endBlocked: true }),
      tile({ id: 'a2', gridX: 0, gridY: -1, startBlocked: true }),
      tile({ id: 'b1', gridX: 10, gridY: 0, endBlocked: true }),
      tile({ id: 'b2', gridX: 10, gridY: -1, startBlocked: true }),
    ]);

    expect(diagnostics.openEndpointsCount).toBe(0);
    expect(diagnostics.collisions).toHaveLength(0);
    expect(diagnostics.unconnectedTiles).toEqual([]);
    expect(diagnostics.isValidCircuit).toBe(false);
  });

  it('ships valid, fully connected built-in presets', async () => {
    const { PRESETS, PRESET_OPTIONS } = await import('./presets');
    expect(PRESET_OPTIONS.map((p) => p.id).sort()).toEqual(Object.keys(PRESETS).sort());
    for (const [name, presetTiles] of Object.entries(PRESETS)) {
      const diagnostics = runNetworkDiagnostics(presetTiles);
      expect(diagnostics.collisions, `${name} collisions`).toHaveLength(0);
      expect(diagnostics.openEndpointsCount, `${name} open endpoints`).toBe(0);
      expect(diagnostics.unconnectedTiles, `${name} unconnected`).toEqual([]);
      expect(diagnostics.isValidCircuit, `${name} isValidCircuit`).toBe(true);
    }
  });
});
