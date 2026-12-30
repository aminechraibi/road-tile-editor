import { PlacedTile } from '../types/road';
import { analyzePortConnections, findTileDef, getEffectiveGridSize } from './geometry';
import { logError } from './diagnosticsLogger';

export type ExportNotifier = (kind: 'info' | 'success' | 'error', text: string) => void;

export function getExportBounds(tiles: PlacedTile[], gridSize: number = 160, paddingCells: number = 1) {
  if (tiles.length === 0) return null;
  let minGridX = Infinity;
  let minGridY = Infinity;
  let maxGridX = -Infinity;
  let maxGridY = -Infinity;

  for (const tile of tiles) {
    const def = findTileDef(tile.typeId);
    const size = def ? getEffectiveGridSize(def, tile.rotation) : { cols: 1, rows: 1 };
    minGridX = Math.min(minGridX, tile.gridX);
    minGridY = Math.min(minGridY, tile.gridY);
    maxGridX = Math.max(maxGridX, tile.gridX + size.cols);
    maxGridY = Math.max(maxGridY, tile.gridY + size.rows);
  }

  return {
    minX: (minGridX - paddingCells) * gridSize,
    minY: (minGridY - paddingCells) * gridSize,
    width: (maxGridX - minGridX + paddingCells * 2) * gridSize,
    height: (maxGridY - minGridY + paddingCells * 2) * gridSize,
  };
}

const tiledProperty = (name: string, value: string | number | boolean) => ({
  name,
  type: typeof value === 'boolean' ? 'bool' : typeof value === 'number' ? 'float' : 'string',
  value,
});

export function getTiledMapData(tiles: PlacedTile[], gridSize: number = 160) {
  if (tiles.length === 0) return null;
  const bounds = getExportBounds(tiles, gridSize, 0);
  if (!bounds) return null;
  const originX = bounds.minX;
  const originY = bounds.minY;
  const roadObjects = [...tiles].sort((a, b) => a.zIndex - b.zIndex).map((tile, index) => {
    const def = findTileDef(tile.typeId);
    const size = def ? getEffectiveGridSize(def, tile.rotation) : { cols: 1, rows: 1 };
    const settings: Array<[string, string | number | boolean | undefined]> = [
      ['sourceId', tile.id], ['gridX', tile.gridX], ['gridY', tile.gridY], ['rotation', tile.rotation],
      ['zIndex', tile.zIndex], ['middleLineType', tile.middleLineType], ['laneMode', tile.laneMode],
      ['hasMiddleLine', tile.hasMiddleLine], ['isNarrow', tile.isNarrow], ['bezierOffset', tile.bezierOffset],
      ['startBlocked', tile.startBlocked], ['endBlocked', tile.endBlocked],
      ['port3Blocked', tile.port3Blocked], ['port4Blocked', tile.port4Blocked],
    ];
    return {
      id: index + 1,
      name: tile.label || def?.name || tile.typeId,
      type: tile.typeId,
      x: tile.gridX * gridSize - originX,
      y: tile.gridY * gridSize - originY,
      width: size.cols * gridSize,
      height: size.rows * gridSize,
      rotation: 0,
      visible: true,
      properties: settings
        .filter((setting): setting is [string, string | number | boolean] => setting[1] !== undefined)
        .map(([name, value]) => tiledProperty(name, value)),
    };
  });
  const portObjects = analyzePortConnections(tiles).map((port, index) => ({
    id: roadObjects.length + index + 1,
    name: `${port.tileId}:${port.portId}`,
    type: 'road-port',
    point: true,
    x: port.x - originX,
    y: port.y - originY,
    rotation: 0,
    visible: true,
    properties: [
      tiledProperty('tileId', port.tileId), tiledProperty('portId', port.portId),
      tiledProperty('direction', port.dir), tiledProperty('blocked', port.isBlocked),
      tiledProperty('connected', port.isConnected),
      tiledProperty('connectedTo', port.connectedTo ? `${port.connectedTo.tileId}:${port.connectedTo.portId}` : ''),
    ],
  }));

  return {
    compressionlevel: -1,
    height: Math.ceil(bounds.height / gridSize),
    infinite: false,
    layers: [
      { id: 1, name: 'Road Tiles', type: 'objectgroup', draworder: 'index', opacity: 1, visible: true, x: 0, y: 0, objects: roadObjects },
      { id: 2, name: 'Connection Ports', type: 'objectgroup', draworder: 'index', opacity: 1, visible: true, x: 0, y: 0, objects: portObjects },
    ],
    nextlayerid: 3,
    nextobjectid: roadObjects.length + portObjects.length + 1,
    orientation: 'orthogonal',
    renderorder: 'right-down',
    tiledversion: '1.12.2',
    tileheight: gridSize,
    tilewidth: gridSize,
    type: 'map',
    version: '1.10',
    width: Math.ceil(bounds.width / gridSize),
    properties: [
      tiledProperty('generator', '2D Road Editor'),
      tiledProperty('coordinateUnit', 'pixels'),
      tiledProperty('sourceOriginGridX', originX / gridSize),
      tiledProperty('sourceOriginGridY', originY / gridSize),
    ],
  };
}

export function exportMapToTiledJSON(tiles: PlacedTile[], gridSize: number = 160, onNotify?: ExportNotifier) {
  const map = getTiledMapData(tiles, gridSize);
  if (!map) {
    onNotify?.('error', 'Canvas is empty. Add some road tiles first.');
    return;
  }
  const blob = new Blob([JSON.stringify(map, null, 2)], { type: 'application/json;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `road_map_${Date.now()}.tmj`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function getCleanExportSVG(tiles: PlacedTile[], gridSize: number = 160): {
  svgElement: SVGElement;
  svgString: string;
  width: number;
  height: number;
} | null {
  if (!tiles || tiles.length === 0) return null;

  // 1. Calculate bounding box including multi-cell grid dimensions
  const bounds = getExportBounds(tiles, gridSize);
  if (!bounds) return null;
  const { minX: boundMinX, minY: boundMinY, width, height } = bounds;

  // 2. Create clean standalone SVG element
  const svgNS = 'http://www.w3.org/2000/svg';
  const exportSvg = document.createElementNS(svgNS, 'svg');
  exportSvg.setAttribute('xmlns', svgNS);
  exportSvg.setAttribute('xmlns:xlink', 'http://www.w3.org/1999/xlink');
  exportSvg.setAttribute('width', width.toString());
  exportSvg.setAttribute('height', height.toString());
  exportSvg.setAttribute('viewBox', `${boundMinX} ${boundMinY} ${width} ${height}`);

  // 3. Clone <defs> from live canvas DOM
  const liveDefs = document.querySelector('#road-svg-defs');
  if (liveDefs) {
    exportSvg.appendChild(liveDefs.cloneNode(true));
  }

  // 4. Create dark scene background rect (#0b1320)
  const bgRect = document.createElementNS(svgNS, 'rect');
  bgRect.setAttribute('x', boundMinX.toString());
  bgRect.setAttribute('y', boundMinY.toString());
  bgRect.setAttribute('width', width.toString());
  bgRect.setAttribute('height', height.toString());
  bgRect.setAttribute('fill', '#0b1320');
  exportSvg.appendChild(bgRect);

  // 5. Query and clone tile elements from DOM
  const mainGroup = document.querySelector('#main-road-canvas-group');
  const tileElements = mainGroup?.querySelectorAll(':scope > .road-tile-element[data-tile-id]') ?? [];

  const tilesGroup = document.createElementNS(svgNS, 'g');
  tilesGroup.setAttribute('id', 'road-scene-tiles');

  tileElements.forEach((tileEl) => {
    // Skip grid lines pattern group
    if (tileEl.id === 'grid-pattern') return;

    const clone = tileEl.cloneNode(true) as SVGElement;

    // Clean up UI selection handles / pulses
    clone.querySelectorAll('[data-export-exclude="true"]').forEach((element) => element.remove());
    clone.removeAttribute('class');

    tilesGroup.appendChild(clone);
  });

  exportSvg.appendChild(tilesGroup);

  const svgString = '<?xml version="1.0" encoding="UTF-8"?>\n' + new XMLSerializer().serializeToString(exportSvg);

  return { svgElement: exportSvg, svgString, width, height };
}

export function exportMapToSVG(tiles: PlacedTile[], gridSize: number = 160, onNotify?: ExportNotifier) {
  if (!tiles || tiles.length === 0) {
    onNotify?.('error', 'Canvas is empty. Add some road tiles first.');
    return;
  }

  const exportData = getCleanExportSVG(tiles, gridSize);
  if (!exportData) return;

  const blob = new Blob([exportData.svgString], { type: 'image/svg+xml;charset=utf-8' });
  const url = URL.createObjectURL(blob);

  const link = document.createElement('a');
  link.href = url;
  link.download = `road_map_${Date.now()}.svg`;
  document.body.appendChild(link);
  link.click();
  document.body.removeChild(link);
  window.setTimeout(() => URL.revokeObjectURL(url), 1000);
}

export function exportPNG(tiles: PlacedTile[], gridSize: number = 160, onNotify?: ExportNotifier) {
  if (!tiles || tiles.length === 0) {
    onNotify?.('error', 'Canvas is empty. Add some road tiles first.');
    return;
  }

  const exportData = getCleanExportSVG(tiles, gridSize);
  if (!exportData) return;

  const { svgString, width, height } = exportData;
  const blob = new Blob([svgString], { type: 'image/svg+xml;charset=utf-8' });
  const blobUrl = URL.createObjectURL(blob);

  const image = new Image();
  image.onload = () => {
    const scale = 2; // High-DPI 2x scale
    const canvas = document.createElement('canvas');
    canvas.width = width * scale;
    canvas.height = height * scale;
    const context = canvas.getContext('2d');
    if (!context) {
      URL.revokeObjectURL(blobUrl);
      return;
    }

    context.scale(scale, scale);
    context.fillStyle = '#0b1320';
    context.fillRect(0, 0, width, height);
    context.drawImage(image, 0, 0, width, height);

    const pngUrl = canvas.toDataURL('image/png');
    const downloadLink = document.createElement('a');
    downloadLink.href = pngUrl;
    downloadLink.download = `road_map_${Date.now()}.png`;
    document.body.appendChild(downloadLink);
    downloadLink.click();
    document.body.removeChild(downloadLink);
    URL.revokeObjectURL(blobUrl);
  };

  image.onerror = (err) => {
    logError('exportPNG', err, 'Failed to render PNG export image.');
    onNotify?.('error', 'Failed to render PNG export image.');
    URL.revokeObjectURL(blobUrl);
  };

  image.src = blobUrl;
}

export const exportMapToPNG = exportPNG;
