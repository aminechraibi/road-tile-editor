// @vitest-environment jsdom
import { describe, expect, it } from 'vitest';
import type { PlacedTile } from '../types/road';
import { getCleanExportSVG, getExportBounds, getTiledMapData } from './export';

const placed = (overrides: Partial<PlacedTile> = {}): PlacedTile => ({
  id: 'tile',
  typeId: 'straight',
  gridX: 0,
  gridY: 0,
  rotation: 0,
  zIndex: 0,
  ...overrides,
});

describe('road export', () => {
  it('uses effective rotated dimensions in the export bounds', () => {
    const bounds = getExportBounds([placed({ typeId: 'roundabout_standard', rotation: 90 })]);
    expect(bounds).toEqual({ minX: -160, minY: -160, width: 800, height: 800 });
  });

  it('exports a Tiled-compatible object map with road and port layers', () => {
    const map = getTiledMapData([
      placed({ id: 'a', gridY: 1, endBlocked: true }),
      placed({ id: 'b', gridY: 0, startBlocked: true }),
    ]);
    expect(map).not.toBeNull();
    expect(map).toMatchObject({ type: 'map', orientation: 'orthogonal', tilewidth: 160, tileheight: 160 });
    expect(map!.layers[0]).toMatchObject({ type: 'objectgroup', name: 'Road Tiles' });
    expect(map!.layers[0].objects).toHaveLength(2);
    expect(map!.layers[1]).toMatchObject({ type: 'objectgroup', name: 'Connection Ports' });
    expect(map!.layers[1].objects).toHaveLength(4);
  });

  it('clones defs and strips all marked editor overlays', () => {
    document.body.innerHTML = `
      <svg id="main-road-canvas-svg">
        <defs id="road-svg-defs"><pattern id="asphaltPattern" /></defs>
        <g id="main-road-canvas-group">
          <g class="road-tile-element transition" data-tile-id="tile" transform="translate(0, 0)">
            <rect width="160" height="160" fill="url(#asphaltPattern)" />
            <rect data-export-exclude="true" width="160" height="160" fill="red" />
          </g>
          <circle class="port-overlay" />
        </g>
      </svg>`;

    const result = getCleanExportSVG([placed()]);
    expect(result).not.toBeNull();
    expect(result!.svgString).toContain('id="road-svg-defs"');
    expect(result!.svgString).toContain('fill="url(#asphaltPattern)"');
    expect(result!.svgString).not.toContain('data-export-exclude');
    expect(result!.svgString).not.toContain('port-overlay');
    expect(result!.svgString).not.toContain('class="road-tile-element');
  });
});
