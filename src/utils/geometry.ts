import { PlacedTile, TileDefinition, ConnectionPort, PortDirection } from '../types/road';
import { CELL_SIZE, NARROW_ROAD_WIDTH, ROAD_WIDTH } from './constants';
import { TILE_DEFINITIONS } from './tileDefinitions';

export interface CalculatedPort {
  tileId: string;
  portId: string;
  x: number; // Absolute SVG X
  y: number; // Absolute SVG Y
  dir: PortDirection; // Transformed direction
  roadType?: string;
  width?: number;
  isConnected: boolean;
  isBlocked: boolean;
  connectedTo?: {
    tileId: string;
    portId: string;
  };
}

export interface TileOccupiedCell {
  x: number;
  y: number;
}

export interface CollisionResult {
  tileId1: string;
  tileId2: string;
  gridX: number;
  gridY: number;
}

export interface NetworkDiagnostics {
  totalTiles: number;
  totalPorts: number;
  connectedPortsCount: number;
  openEndpointsCount: number;
  collisions: CollisionResult[];
  unconnectedTiles: string[]; // Tiles with 0 connected ports
  isValidCircuit: boolean;
}

// Opposite direction helper
export const OPPOSITE_DIR: Record<PortDirection, PortDirection> = {
  N: 'S',
  S: 'N',
  E: 'W',
  W: 'E',
};

// Direction to angle mapping
export const DIR_ANGLES: Record<PortDirection, number> = {
  N: 0,
  E: 90,
  S: 180,
  W: 270,
};

// Helper to look up definition with fallback for straight variants
export function findTileDef(typeId: string): TileDefinition | undefined {
  let def = TILE_DEFINITIONS.find((d) => d.id === typeId);
  if (!def && (typeId.startsWith('straight') || typeId.includes('straight'))) {
    def = TILE_DEFINITIONS.find((d) => d.id === 'straight');
  }
  return def || TILE_DEFINITIONS[0];
}

// Return rotated bounds (width, height in grid cells)
export function getEffectiveGridSize(def: TileDefinition, rotation: number): { cols: number; rows: number } {
  const normRot = ((rotation % 360) + 360) % 360;
  if (normRot === 90 || normRot === 270) {
    return { cols: def.gridRows, rows: def.gridCols };
  }
  return { cols: def.gridCols, rows: def.gridRows };
}

export function getTileRotationTransform(def: TileDefinition, rotation: number): string {
  const width = def.gridCols * CELL_SIZE;
  const height = def.gridRows * CELL_SIZE;
  const normalized = ((rotation % 360) + 360) % 360;
  if (normalized === 90) return `translate(${height} 0) rotate(90)`;
  if (normalized === 180) return `translate(${width} ${height}) rotate(180)`;
  if (normalized === 270) return `translate(0 ${width}) rotate(270)`;
  return '';
}

function rotatePointInBounds(x: number, y: number, width: number, height: number, rotation: number) {
  const normalized = ((rotation % 360) + 360) % 360;
  if (normalized === 90) return { x: height - y, y: x };
  if (normalized === 180) return { x: width - x, y: height - y };
  if (normalized === 270) return { x: y, y: width - x };
  return { x, y };
}

// Get all grid cells occupied by a tile
export function getOccupiedCells(tile: PlacedTile): TileOccupiedCell[] {
  const def = findTileDef(tile.typeId);
  if (!def) return [];

  const { cols, rows } = getEffectiveGridSize(def, tile.rotation);
  const cells: TileOccupiedCell[] = [];

  for (let dx = 0; dx < cols; dx++) {
    for (let dy = 0; dy < rows; dy++) {
      cells.push({
        x: tile.gridX + dx,
        y: tile.gridY + dy,
      });
    }
  }

  return cells;
}

// Calculate absolute position and direction of all ports on a placed tile
export function getAbsolutePorts(tile: PlacedTile): CalculatedPort[] {
  const def = findTileDef(tile.typeId);
  if (!def) return [];

  const width = def.gridCols * CELL_SIZE;
  const height = def.gridRows * CELL_SIZE;
  const normalized = ((tile.rotation % 360) + 360) % 360;
  const dirOrder: PortDirection[] = ['N', 'E', 'S', 'W'];
  const steps = Math.round(normalized / 90) % 4;

  const blockedByPortIndex = [tile.startBlocked, tile.endBlocked, tile.port3Blocked, tile.port4Blocked];
  return def.ports.map((port, portIndex) => {
    const rotated = rotatePointInBounds(port.x, port.y, width, height, normalized);
    const currentDirection = dirOrder.indexOf(port.dir);
    return {
      tileId: tile.id,
      portId: port.id,
      x: tile.gridX * CELL_SIZE + rotated.x,
      y: tile.gridY * CELL_SIZE + rotated.y,
      dir: dirOrder[(currentDirection + steps) % 4],
      roadType: tile.isNarrow ? 'narrow' : port.roadType ?? 'standard',
      width: tile.isNarrow ? NARROW_ROAD_WIDTH : port.width ?? ROAD_WIDTH,
      isConnected: false,
      isBlocked: !!blockedByPortIndex[portIndex],
    };
  });
}

// Calculate connected port pairs across all placed tiles
export function analyzePortConnections(tiles: PlacedTile[]): CalculatedPort[] {
  const allPorts = tiles.flatMap(getAbsolutePorts);
  const epsilon = 0.01;

  for (let i = 0; i < allPorts.length; i++) {
    for (let j = i + 1; j < allPorts.length; j++) {
      const first = allPorts[i];
      const second = allPorts[j];
      if (first.tileId === second.tileId || first.isConnected || second.isConnected || first.isBlocked || second.isBlocked) continue;

      const positionsMatch = Math.abs(first.x - second.x) <= epsilon && Math.abs(first.y - second.y) <= epsilon;
      const directionsMatch = first.dir === OPPOSITE_DIR[second.dir];
      const widthsMatch = first.width === second.width;
      const typesMatch = first.roadType === second.roadType;
      if (!positionsMatch || !directionsMatch || !widthsMatch || !typesMatch) continue;

      first.isConnected = true;
      first.connectedTo = { tileId: second.tileId, portId: second.portId };
      second.isConnected = true;
      second.connectedTo = { tileId: first.tileId, portId: first.portId };
    }
  }

  return allPorts;
}

// Check for overlapping tile collisions
export function checkCollisions(tiles: PlacedTile[]): CollisionResult[] {
  const collisions: CollisionResult[] = [];
  const cellMap = new Map<string, string>(); // "x,y" -> tileId

  tiles.forEach((tile) => {
    const cells = getOccupiedCells(tile);
    cells.forEach((cell) => {
      const key = `${cell.x},${cell.y}`;
      if (cellMap.has(key)) {
        collisions.push({
          tileId1: cellMap.get(key)!,
          tileId2: tile.id,
          gridX: cell.x,
          gridY: cell.y,
        });
      } else {
        cellMap.set(key, tile.id);
      }
    });
  });

  return collisions;
}

// Run comprehensive diagnostics for test panel
export function runNetworkDiagnostics(tiles: PlacedTile[]): NetworkDiagnostics {
  const allPorts = analyzePortConnections(tiles);
  const collisions = checkCollisions(tiles);

  const connectedCount = allPorts.filter((port) => port.isConnected).length;
  const openCount = allPorts.filter((port) => !port.isConnected && !port.isBlocked).length;

  // A tile is isolated only when it exposes usable ports but none are connected.
  const unconnectedTiles = tiles.filter((tile) => {
    const ports = allPorts.filter((port) => port.tileId === tile.id);
    return ports.some((port) => !port.isBlocked) && !ports.some((port) => port.isConnected);
  }).map((tile) => tile.id);

  // Verify full graph reachability across all placed tiles (single connected component)
  let isFullyConnected = false;
  if (tiles.length > 1) {
    const adjacency = new Map<string, Set<string>>();
    for (const tile of tiles) {
      adjacency.set(tile.id, new Set());
    }
    for (const port of allPorts) {
      if (port.isConnected && port.connectedTo) {
        adjacency.get(port.tileId)?.add(port.connectedTo.tileId);
      }
    }
    const visited = new Set<string>([tiles[0].id]);
    const queue = [tiles[0].id];
    while (queue.length > 0) {
      const current = queue.shift()!;
      for (const neighbor of adjacency.get(current) ?? []) {
        if (!visited.has(neighbor)) {
          visited.add(neighbor);
          queue.push(neighbor);
        }
      }
    }
    isFullyConnected = visited.size === tiles.length;
  }

  const isValidCircuit =
    tiles.length > 1 && openCount === 0 && collisions.length === 0 && unconnectedTiles.length === 0 && isFullyConnected;

  return {
    totalTiles: tiles.length,
    totalPorts: allPorts.length,
    connectedPortsCount: connectedCount,
    openEndpointsCount: openCount,
    collisions,
    unconnectedTiles,
    isValidCircuit,
  };
}

// Find smart snap alignment for dragged/rotated tile (only when ports are close in pixel distance)
export function findSnapAlignment(
  activeTile: PlacedTile,
  otherTiles: PlacedTile[],
  maxSnapDistancePixels: number = 45
): { gridX: number; gridY: number; rotation: number; snappedPort?: CalculatedPort } | null {
  if (otherTiles.length === 0) return null;

  const targetPorts = analyzePortConnections(otherTiles).filter((port) => !port.isConnected);
  const candidateRotations = [activeTile.rotation, 0, 90, 180, 270].filter(
    (value, index, values) => values.indexOf(value) === index
  );
  let best: { gridX: number; gridY: number; rotation: number; snappedPort: CalculatedPort; distance: number } | null = null;

  for (const rotation of candidateRotations) {
    const localPorts = getAbsolutePorts({ ...activeTile, gridX: 0, gridY: 0, rotation });
    const currentPorts = getAbsolutePorts({ ...activeTile, rotation });

    for (let index = 0; index < localPorts.length; index++) {
      const localPort = localPorts[index];
      const currentPort = currentPorts[index];
      for (const targetPort of targetPorts) {
        if (localPort.dir !== OPPOSITE_DIR[targetPort.dir]) continue;
        if (localPort.width !== targetPort.width || localPort.roadType !== targetPort.roadType) continue;

        const exactGridX = (targetPort.x - localPort.x) / CELL_SIZE;
        const exactGridY = (targetPort.y - localPort.y) / CELL_SIZE;
        if (!Number.isInteger(exactGridX) || !Number.isInteger(exactGridY)) continue;

        const distance = Math.hypot(targetPort.x - currentPort.x, targetPort.y - currentPort.y);
        if (distance > maxSnapDistancePixels || (best && distance >= best.distance)) continue;

        const candidate = { ...activeTile, gridX: exactGridX, gridY: exactGridY, rotation };
        if (checkCollisions([candidate, ...otherTiles]).length > 0) continue;
        best = { gridX: exactGridX, gridY: exactGridY, rotation, snappedPort: targetPort, distance };
      }
    }
  }

  return best ? {
    gridX: best.gridX,
    gridY: best.gridY,
    rotation: best.rotation,
    snappedPort: best.snappedPort,
  } : null;
}
