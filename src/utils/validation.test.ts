import { describe, expect, it } from 'vitest';
import { validateBackupJSON, validateRoadMapJSON, validateTilesArray } from './validation';

const DEFAULT_TRANSFORM = { x: 0, y: 0, zoom: 1 };

describe('validation', () => {
  it('validates valid road tiles and clamps rotation/bezierOffset', () => {
    const res = validateTilesArray([
      {
        id: 't1',
        typeId: 'straight',
        gridX: 2,
        gridY: 3,
        rotation: 92,
        zIndex: 1,
        bezierOffset: 200,
        middleLineType: 'double_yellow',
      },
    ]);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.data[0].rotation).toBe(90);
    expect(res.data[0].bezierOffset).toBe(80);
  });

  it('rejects unknown tile types and malformed JSON', () => {
    expect(validateRoadMapJSON('{not json').ok).toBe(false);
    const bad = validateTilesArray([{ id: 'x', typeId: 'nonexistent', gridX: 0, gridY: 0, rotation: 0, zIndex: 0 }]);
    expect(bad.ok).toBe(false);
  });

  it('validates full workspace backups and ignores unknown fields', () => {
    const raw = JSON.stringify({
      format: 'road-tile-editor-backup',
      schemaVersion: 1,
      appVersion: '0.1.0',
      exportedAt: '2026-12-30T00:00:00.000Z',
      preferences: { theme: 'dark' },
      workspace: {
        tiles: [{ id: 'a', typeId: 'curve_standard', gridX: 1, gridY: 1, rotation: 90, zIndex: 1 }],
        transform: { x: 10, y: 20, zoom: 1.5 },
        showGrid: false,
        isSnapEnabled: true,
        activeTool: 'pan',
      },
    });
    const res = validateBackupJSON(raw, DEFAULT_TRANSFORM);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.data.sourceFormat).toBe('backup');
    expect(res.data.theme).toBe('dark');
    expect(res.data.showGrid).toBe(false);
    expect(res.data.tileCount).toBe(1);
  });

  it('accepts legacy RoadNetworkMap files in backup restore', () => {
    const raw = JSON.stringify({
      version: '1.0',
      title: 'Legacy Map',
      gridSize: 160,
      createdAt: '2026-12-30T00:00:00.000Z',
      tiles: [{ id: 'a', typeId: 'straight', gridX: 0, gridY: 0, rotation: 0, zIndex: 1 }],
    });
    const res = validateBackupJSON(raw, DEFAULT_TRANSFORM);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.data.sourceFormat).toBe('road-map');
    expect(res.data.tileCount).toBe(1);
  });

  it('deduplicates colliding tile IDs with a warning', () => {
    const res = validateTilesArray([
      { id: 'dup', typeId: 'straight', gridX: 0, gridY: 0, rotation: 0, zIndex: 1 },
      { id: 'dup', typeId: 'straight', gridX: 1, gridY: 0, rotation: 0, zIndex: 2 },
    ]);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.data[0].id).not.toBe(res.data[1].id);
    expect(res.warnings.length).toBe(1);
  });
});
