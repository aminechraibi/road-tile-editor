import { LaneMode, PlacedTile, PortDirection } from '../types/road';
import { PlacedVehicle, RoadSurfaceKind, VehicleDefinition } from '../types/vehicle';
import { CELL_SIZE, NARROW_ROAD_WIDTH, ROAD_WIDTH } from './constants';
import {
  analyzePortConnections,
  CalculatedPort,
  findTileDef,
  getEffectiveGridSize,
  OPPOSITE_DIR,
} from './geometry';
import {
  findCollidingVehicles,
  getVehicleCorners,
  headingToForward,
  normalizeAngle,
  Point2D,
} from './vehicleCollision';

const C = CELL_SIZE; // 160
const HALF = C / 2; // 80
const MEDIAN_HALF_WIDTH = 12;

export interface SurfaceSample {
  onSurface: boolean;
  isDividedMedian: boolean;
  isBarricaded: boolean;
  kind?: RoadSurfaceKind;
  tile?: PlacedTile;
  localX?: number;
  localY?: number;
  laneMode?: LaneMode;
  isNarrow?: boolean;
  halfWidth?: number;
}

export interface PlacementValidation {
  valid: boolean;
  reason?: 'off_road' | 'median' | 'barricade' | 'vehicle_collision';
  surface?: SurfaceSample;
  collidingVehicleIds: string[];
}

/**
 * Inverse of `getTileRotationTransform`: maps a world-space point into the unrotated
 * local tile coordinate system (0..def.gridCols*C, 0..def.gridRows*C).
 */
export function worldToTileLocal(
  wx: number,
  wy: number,
  tile: PlacedTile
): { lx: number; ly: number; width: number; height: number } | null {
  const def = findTileDef(tile.typeId);
  if (!def) return null;

  const width = def.gridCols * C;
  const height = def.gridRows * C;
  const rx = wx - tile.gridX * C;
  const ry = wy - tile.gridY * C;
  const rot = ((tile.rotation % 360) + 360) % 360;

  if (rot === 90) return { lx: ry, ly: height - rx, width, height };
  if (rot === 180) return { lx: width - rx, ly: height - ry, width, height };
  if (rot === 270) return { lx: width - ry, ly: rx, width, height };
  return { lx: rx, ly: ry, width, height };
}

/** Maps a local vector direction into world space according to tile rotation. */
export function rotateLocalVector(vx: number, vy: number, rotation: number): Point2D {
  const rot = ((rotation % 360) + 360) % 360;
  if (rot === 90) return { x: -vy, y: vx };
  if (rot === 180) return { x: -vx, y: -vy };
  if (rot === 270) return { x: vy, y: -vx };
  return { x: vx, y: vy };
}

/**
 * Evaluate the C1 two-half Bezier straight road centerline X and tangent vector
 * at a given local Y coordinate (0..CELL_SIZE).
 * Matches RoadTileRenderer.tsx exactly so vehicles hug curved chicanes cleanly.
 */
export function evaluateStraightBezierAtY(
  localY: number,
  bezierOffset: number
): { centerX: number; dxDy: number } {
  if (!bezierOffset) {
    return { centerX: HALF, dxDy: 0 };
  }
  const yClamped = Math.max(0, Math.min(C, localY));
  const midX = HALF + bezierOffset;
  const isFirstHalf = yClamped <= HALF;

  const p0 = isFirstHalf ? { x: HALF, y: 0 } : { x: midX, y: HALF };
  const p1 = isFirstHalf ? { x: HALF, y: C * 0.25 } : { x: midX, y: C * 0.75 };
  const p2 = isFirstHalf ? { x: midX, y: C * 0.25 } : { x: HALF, y: C * 0.75 };
  const p3 = isFirstHalf ? { x: midX, y: HALF } : { x: HALF, y: C };

  // Binary search t in [0,1] matching yClamped (y(t) is strictly monotonic)
  let lo = 0;
  let hi = 1;
  for (let i = 0; i < 16; i++) {
    const mid = (lo + hi) * 0.5;
    const u = 1 - mid;
    const y = u * u * u * p0.y + 3 * u * u * mid * p1.y + 3 * u * mid * mid * p2.y + mid * mid * mid * p3.y;
    if (y < yClamped) lo = mid;
    else hi = mid;
  }
  const t = (lo + hi) * 0.5;
  const u = 1 - t;
  const centerX = u * u * u * p0.x + 3 * u * u * t * p1.x + 3 * u * t * t * p2.x + t * t * t * p3.x;
  const dx = 3 * u * u * (p1.x - p0.x) + 6 * u * t * (p2.x - p1.x) + 3 * t * t * (p3.x - p2.x);
  const dy = 3 * u * u * (p1.y - p0.y) + 6 * u * t * (p2.y - p1.y) + 3 * t * t * (p3.y - p2.y);

  return { centerX, dxDy: Math.abs(dy) > 1e-4 ? dx / dy : 0 };
}

function isInBarricadeZone(lx: number, ly: number, tile: PlacedTile, halfWidth: number): boolean {
  const barThick = 15;
  const barMin = HALF - halfWidth - 4;
  const barMax = HALF + halfWidth + 4;

  const isStraight = tile.typeId === 'straight' || tile.typeId.startsWith('straight');
  if (isStraight) {
    if (tile.startBlocked && ly >= 0 && ly <= barThick && lx >= barMin && lx <= barMax) return true;
    if (tile.endBlocked && ly >= C - barThick && ly <= C && lx >= barMin && lx <= barMax) return true;
    return false;
  }

  if (tile.typeId === 'curve_standard') {
    if (tile.startBlocked && ly >= 0 && ly <= barThick && lx >= barMin && lx <= barMax) return true;
    if (tile.endBlocked && lx >= C - barThick && lx <= C && ly >= barMin && ly <= barMax) return true;
    return false;
  }

  if (tile.typeId === 'junction_t') {
    if (tile.startBlocked && ly >= 0 && ly <= barThick && lx >= barMin && lx <= barMax) return true;
    if (tile.endBlocked && lx >= C - barThick && lx <= C && ly >= barMin && ly <= barMax) return true;
    if (tile.port3Blocked && ly >= C - barThick && ly <= C && lx >= barMin && lx <= barMax) return true;
    return false;
  }

  if (tile.typeId === 'junction_four_way') {
    if (tile.startBlocked && ly >= 0 && ly <= barThick && lx >= barMin && lx <= barMax) return true;
    if (tile.endBlocked && lx >= C - barThick && lx <= C && ly >= barMin && ly <= barMax) return true;
    if (tile.port3Blocked && ly >= C - barThick && ly <= C && lx >= barMin && lx <= barMax) return true;
    if (tile.port4Blocked && lx >= 0 && lx <= barThick && ly >= barMin && ly <= barMax) return true;
    return false;
  }

  if (tile.typeId === 'roundabout_standard') {
    const center = C * 1.5;
    const rMin = center - halfWidth - 4;
    const rMax = center + halfWidth + 4;
    const C3 = C * 3;
    if (tile.startBlocked && ly >= 0 && ly <= barThick && lx >= rMin && lx <= rMax) return true;
    if (tile.endBlocked && lx >= C3 - barThick && lx <= C3 && ly >= rMin && ly <= rMax) return true;
    if (tile.port3Blocked && ly >= C3 - barThick && ly <= C3 && lx >= rMin && lx <= rMax) return true;
    if (tile.port4Blocked && lx >= 0 && lx <= barThick && ly >= rMin && ly <= rMax) return true;
    return false;
  }

  if (tile.typeId === 'parking_bay') {
    if (tile.startBlocked && ly >= C - barThick && ly <= C && lx >= barMin && lx <= barMax) return true;
    return false;
  }

  return false;
}

/**
 * Sample whether a world point lies on valid drivable road/parking asphalt,
 * or on a divided median / hazard barricade.
 */
export function sampleSurfaceAtPoint(wx: number, wy: number, tiles: PlacedTile[]): SurfaceSample {
  const gx = Math.floor(wx / C);
  const gy = Math.floor(wy / C);

  // Sort top-most zIndex first in case tiles overlap
  const candidates = tiles
    .filter((tile) => {
      const def = findTileDef(tile.typeId);
      if (!def) return false;
      const { cols, rows } = getEffectiveGridSize(def, tile.rotation);
      return gx >= tile.gridX && gx < tile.gridX + cols && gy >= tile.gridY && gy < tile.gridY + rows;
    })
    .sort((a, b) => b.zIndex - a.zIndex);

  for (const tile of candidates) {
    const local = worldToTileLocal(wx, wy, tile);
    if (!local) continue;
    const { lx, ly, width, height } = local;
    if (lx < -0.5 || ly < -0.5 || lx > width + 0.5 || ly > height + 0.5) continue;

    const roadWidth = tile.isNarrow ? NARROW_ROAD_WIDTH : ROAD_WIDTH;
    const halfWidth = roadWidth / 2;
    const laneMode: LaneMode = tile.laneMode ?? 'standard';
    const hasDividedMedian = tile.hasMiddleLine !== false && tile.middleLineType === 'divided';

    const barricaded = isInBarricadeZone(lx, ly, tile, halfWidth);

    // Straight (including C1 Bezier curves)
    if (tile.typeId === 'straight' || tile.typeId.startsWith('straight')) {
      const { centerX } = evaluateStraightBezierAtY(ly, tile.bezierOffset ?? 0);
      const dist = Math.abs(lx - centerX);
      if (dist <= halfWidth + 1) {
        const onMedian = hasDividedMedian && dist < MEDIAN_HALF_WIDTH - 1;
        return {
          onSurface: !onMedian && !barricaded,
          isDividedMedian: onMedian,
          isBarricaded: barricaded,
          kind: 'road',
          tile,
          localX: lx,
          localY: ly,
          laneMode,
          isNarrow: !!tile.isNarrow,
          halfWidth,
        };
      }
      continue;
    }

    // Standard 90-degree curve (centered at local (C, 0), radius HALF = 80)
    if (tile.typeId === 'curve_standard') {
      const r = Math.hypot(lx - C, ly);
      const dist = Math.abs(r - HALF);
      if (dist <= halfWidth + 1) {
        const onMedian = hasDividedMedian && dist < MEDIAN_HALF_WIDTH - 1;
        return {
          onSurface: !onMedian && !barricaded,
          isDividedMedian: onMedian,
          isBarricaded: barricaded,
          kind: 'curve',
          tile,
          localX: lx,
          localY: ly,
          laneMode,
          isNarrow: !!tile.isNarrow,
          halfWidth,
        };
      }
      continue;
    }

    // T-Junction (N, S, E arms + corner fillets)
    if (tile.typeId === 'junction_t') {
      const left = HALF - halfWidth;
      const right = HALF + halfWidth;
      const top = HALF - halfWidth;
      const bottom = HALF + halfWidth;
      const cornerR = 20;

      const inVertical = lx >= left - 1 && lx <= right + 1;
      const inEastArm = lx >= HALF && ly >= top - 1 && ly <= bottom + 1;
      const inCornerNE =
        lx > right &&
        lx < right + cornerR &&
        ly > top - cornerR &&
        ly < top &&
        Math.hypot(lx - (right + cornerR), ly - (top - cornerR)) >= cornerR - 1;
      const inCornerSE =
        lx > right &&
        lx < right + cornerR &&
        ly > bottom &&
        ly < bottom + cornerR &&
        Math.hypot(lx - (right + cornerR), ly - (bottom + cornerR)) >= cornerR - 1;

      if (inVertical || inEastArm || inCornerNE || inCornerSE) {
        return {
          onSurface: !barricaded,
          isDividedMedian: false,
          isBarricaded: barricaded,
          kind: 'intersection',
          tile,
          localX: lx,
          localY: ly,
          laneMode,
          isNarrow: !!tile.isNarrow,
          halfWidth,
        };
      }
      continue;
    }

    // Four-way Intersection (N, S, E, W arms + 4 corner fillets)
    if (tile.typeId === 'junction_four_way') {
      const left = HALF - halfWidth;
      const right = HALF + halfWidth;
      const top = HALF - halfWidth;
      const bottom = HALF + halfWidth;
      const cornerR = 20;

      const inVert = lx >= left - 1 && lx <= right + 1;
      const inHoriz = ly >= top - 1 && ly <= bottom + 1;
      const inNE =
        lx > right && lx < right + cornerR && ly > top - cornerR && ly < top &&
        Math.hypot(lx - (right + cornerR), ly - (top - cornerR)) >= cornerR - 1;
      const inSE =
        lx > right && lx < right + cornerR && ly > bottom && ly < bottom + cornerR &&
        Math.hypot(lx - (right + cornerR), ly - (bottom + cornerR)) >= cornerR - 1;
      const inNW =
        lx < left && lx > left - cornerR && ly > top - cornerR && ly < top &&
        Math.hypot(lx - (left - cornerR), ly - (top - cornerR)) >= cornerR - 1;
      const inSW =
        lx < left && lx > left - cornerR && ly > bottom && ly < bottom + cornerR &&
        Math.hypot(lx - (left - cornerR), ly - (bottom + cornerR)) >= cornerR - 1;

      if (inVert || inHoriz || inNE || inSE || inNW || inSW) {
        return {
          onSurface: !barricaded,
          isDividedMedian: false,
          isBarricaded: barricaded,
          kind: 'intersection',
          tile,
          localX: lx,
          localY: ly,
          laneMode,
          isNarrow: !!tile.isNarrow,
          halfWidth,
        };
      }
      continue;
    }

    // 3x3 Roundabout
    if (tile.typeId === 'roundabout_standard') {
      const center = C * 1.5; // 240
      const rOuter = 185;
      const rIsland = 100;
      const d = Math.hypot(lx - center, ly - center);

      const inRing = d >= rIsland - 1 && d <= rOuter + 1;
      const inVertLeg = Math.abs(lx - center) <= halfWidth + 1 && d >= rOuter - 10;
      const inHorizLeg = Math.abs(ly - center) <= halfWidth + 1 && d >= rOuter - 10;
      // Match the 8 flared corner wedges drawn where the 4 straight legs merge into the ring
      const dx = Math.abs(lx - center);
      const dy = Math.abs(ly - center);
      const inVertFlare = dx >= halfWidth && dx <= halfWidth + 20 && dy >= rOuter - 10 && dy <= rOuter + 12;
      const inHorizFlare = dy >= halfWidth && dy <= halfWidth + 20 && dx >= rOuter - 10 && dx <= rOuter + 12;

      if (inRing || inVertLeg || inHorizLeg || inVertFlare || inHorizFlare) {
        return {
          onSurface: !barricaded,
          isDividedMedian: false,
          isBarricaded: barricaded,
          kind: 'roundabout',
          tile,
          localX: lx,
          localY: ly,
          laneMode,
          isNarrow: !!tile.isNarrow,
          halfWidth,
        };
      }
      continue;
    }

    // Parking Lot (open asphalt lot + South entry apron)
    if (tile.typeId === 'parking_bay') {
      const inLot = lx >= 10 && lx <= C - 10 && ly >= 10 && ly <= C - 14;
      const inApron = lx >= HALF - halfWidth && lx <= HALF + halfWidth && ly >= C - 26 && ly <= C + 1;
      if (inLot || inApron) {
        return {
          onSurface: !barricaded,
          isDividedMedian: false,
          isBarricaded: barricaded,
          kind: 'parking',
          tile,
          localX: lx,
          localY: ly,
          laneMode: 'standard',
          isNarrow: !!tile.isNarrow,
          halfWidth,
        };
      }
      continue;
    }
  }

  return { onSurface: false, isDividedMedian: false, isBarricaded: false };
}

/**
 * Lateral distance (px) from the road centerline to the center of the right/left lane.
 */
export function getLaneOffsetDistance(tile: PlacedTile): number {
  const isDivided = tile.hasMiddleLine !== false && tile.middleLineType === 'divided';
  if (isDivided) return 31; // Midpoint between 12px median curb and 50px outer shoulder
  if (tile.isNarrow) return 14; // Narrow road (half-width 32px)
  return 25; // Standard 2-lane road (half-width 50px -> lane centers at ±25px)
}

/** Right-hand perpendicular vector (90° clockwise in SVG Y-down coords). */
export function getRightVector(vx: number, vy: number): Point2D {
  return { x: -vy, y: vx };
}

/**
 * Returns whether a vehicle obeying painted `one_way` arrows is allowed to ENTER
 * the given tile through `localPortId`.
 */
export function isPortAllowedForEntry(tile: PlacedTile, localPortId: string): boolean {
  if (tile.laneMode !== 'one_way') return true;
  if (tile.typeId === 'straight' || tile.typeId.startsWith('straight')) {
    return localPortId === 'S'; // Arrows run S -> N
  }
  if (tile.typeId === 'curve_standard') {
    return localPortId === 'N'; // Arrows run N -> E
  }
  if (tile.typeId === 'junction_t') {
    // Painted arrows point South (from N) and East (toward E)
    return localPortId !== 'E';
  }
  if (tile.typeId === 'junction_four_way') {
    // Painted arrows point South (from N) and East (toward E)
    return localPortId !== 'E' && localPortId !== 'S';
  }
  return true;
}

/**
 * Returns whether a vehicle obeying painted `one_way` arrows is allowed to EXIT
 * the given tile through `localPortId`.
 */
export function isPortAllowedForExit(tile: PlacedTile, localPortId: string): boolean {
  if (tile.laneMode !== 'one_way') return true;
  if (tile.typeId === 'straight' || tile.typeId.startsWith('straight')) {
    return localPortId === 'N'; // Arrows run S -> N
  }
  if (tile.typeId === 'curve_standard') {
    return localPortId === 'E'; // Arrows run N -> E
  }
  if (tile.typeId === 'junction_t') {
    return localPortId !== 'N';
  }
  if (tile.typeId === 'junction_four_way') {
    return localPortId !== 'N' && localPortId !== 'W';
  }
  return true;
}

/**
 * Checks whether leaving `fromTile` through `port` and entering the connected neighbor
 * tile respects painted `one_way` arrows on both sides of the seam.
 */
export function isConnectionAllowedOneWay(port: CalculatedPort, tiles: PlacedTile[]): boolean {
  const fromTile = tiles.find((t) => t.id === port.tileId);
  if (fromTile && !isPortAllowedForExit(fromTile, port.portId)) {
    return false;
  }
  if (port.connectedTo) {
    const toTile = tiles.find((t) => t.id === port.connectedTo!.tileId);
    if (toTile && !isPortAllowedForEntry(toTile, port.connectedTo.portId)) {
      return false;
    }
  }
  return true;
}

/**
 * Returns whether the given heading moves against a painted `one_way` road arrow
 * (or clockwise against the circulating roundabout arrows).
 */
export function isWrongWayOnSurface(sample: SurfaceSample, heading: number): boolean {
  if (!sample.tile) return false;
  const tile = sample.tile;
  const fwd = headingToForward(heading);

  if (tile.typeId === 'roundabout_standard') {
    const center = C * 1.5;
    const rx = (sample.localX ?? center) - center;
    const ry = (sample.localY ?? center) - center;
    const r = Math.hypot(rx, ry);
    // Straight entry/exit leg mouths carry two-way crossing traffic transitioning into/out of the ring
    const inLegMouth = r > 162 && (Math.abs(rx) <= (sample.halfWidth ?? 50) + 4 || Math.abs(ry) <= (sample.halfWidth ?? 50) + 4);
    // Inside the circulating ring, painted arrows always flow counter-clockwise: (ry/r, -rx/r)
    if (r >= 95 && r <= 185 && !inLegMouth) {
      const localArrow = { x: ry / r, y: -rx / r };
      const worldArrow = rotateLocalVector(localArrow.x, localArrow.y, tile.rotation);
      return fwd.x * worldArrow.x + fwd.y * worldArrow.y < -0.5;
    }
    return false;
  }

  if (sample.laneMode !== 'one_way') return false;

  if (tile.typeId === 'straight' || tile.typeId.startsWith('straight')) {
    const { dxDy } = evaluateStraightBezierAtY(sample.localY ?? HALF, tile.bezierOffset ?? 0);
    // Arrow points North (0 -> -Y) along the Bezier curve
    const len = Math.hypot(-dxDy, -1);
    const localArrow = { x: -dxDy / len, y: -1 / len };
    const worldArrow = rotateLocalVector(localArrow.x, localArrow.y, tile.rotation);
    return fwd.x * worldArrow.x + fwd.y * worldArrow.y < -0.25;
  }

  if (tile.typeId === 'curve_standard') {
    const lx = sample.localX ?? HALF;
    const ly = sample.localY ?? HALF;
    // Rendered one-way arrows travel N -> E around center (160, 0).
    // In SVG Y-down coordinates, tangent N -> E is (ry, -rx).
    const rx = lx - C;
    const ry = ly;
    const r = Math.hypot(rx, ry) || 1;
    const localArrow = { x: ry / r, y: -rx / r };
    const worldArrow = rotateLocalVector(localArrow.x, localArrow.y, tile.rotation);
    return fwd.x * worldArrow.x + fwd.y * worldArrow.y < -0.25;
  }

  if (tile.typeId === 'junction_t' || tile.typeId === 'junction_four_way') {
    const worldSouth = rotateLocalVector(0, 1, tile.rotation);
    const worldEast = rotateLocalVector(1, 0, tile.rotation);
    const lx = sample.localX ?? HALF;
    const ly = sample.localY ?? HALF;
    // Painted arrows indicate South on the vertical arm and East on the horizontal arm
    if (lx >= HALF + 18 && fwd.x * worldEast.x + fwd.y * worldEast.y < -0.35) return true;
    if (ly <= HALF - 18 && fwd.x * worldSouth.x + fwd.y * worldSouth.y < -0.35) return true;
    if (tile.typeId === 'junction_four_way' && lx <= HALF - 18 && fwd.x * worldEast.x + fwd.y * worldEast.y < -0.35) {
      return true;
    }
    return false;
  }

  return false;
}

/**
 * Returns a natural initial heading (degrees) aligned with the road lane at (wx, wy).
 * On two-way roads, follows real right-hand traffic: right lane points forward,
 * left lane points the opposite direction.
 */
export function getSuggestedHeading(wx: number, wy: number, tiles: PlacedTile[]): number {
  const sample = sampleSurfaceAtPoint(wx, wy, tiles);
  if (!sample.tile) return 0;
  const tile = sample.tile;
  const isOneWay = tile.laneMode === 'one_way';

  if (tile.typeId === 'straight' || tile.typeId.startsWith('straight')) {
    const { centerX, dxDy } = evaluateStraightBezierAtY(sample.localY ?? HALF, tile.bezierOffset ?? 0);
    const onLeftSide = !isOneWay && (sample.localX ?? HALF) < centerX - 1;
    const localVec = onLeftSide ? { x: dxDy, y: 1 } : { x: -dxDy, y: -1 };
    const worldVec = rotateLocalVector(localVec.x, localVec.y, tile.rotation);
    return normalizeAngle((Math.atan2(worldVec.x, -worldVec.y) * 180) / Math.PI);
  }

  if (tile.typeId === 'curve_standard') {
    const rx = (sample.localX ?? HALF) - C;
    const ry = sample.localY ?? HALF;
    const r = Math.hypot(rx, ry);
    // For N->E travel tangent (ry, -rx), right-hand lane is OUTER (r > HALF).
    // For E->N travel tangent (-ry, rx), right-hand lane is INNER (r < HALF).
    const onInnerLane = !isOneWay && r < HALF - 1;
    const localVec = onInnerLane ? { x: -ry, y: rx } : { x: ry, y: -rx };
    const worldVec = rotateLocalVector(localVec.x, localVec.y, tile.rotation);
    return normalizeAngle((Math.atan2(worldVec.x, -worldVec.y) * 180) / Math.PI);
  }

  if (tile.typeId === 'roundabout_standard') {
    const center = C * 1.5;
    const rx = (sample.localX ?? center) - center;
    const ry = (sample.localY ?? center) - center;
    const r = Math.hypot(rx, ry) || 1;
    if (r > 188) {
      // Straight entry/exit leg: right-hand side approaches the ring, left-hand exits
      const inwardLocal = { x: -rx / r, y: -ry / r };
      const rightOfInward = getRightVector(inwardLocal.x, inwardLocal.y);
      const offsetFromCenter = rx * rightOfInward.x + ry * rightOfInward.y;
      const localVec = offsetFromCenter >= -1 ? inwardLocal : { x: -inwardLocal.x, y: -inwardLocal.y };
      const worldVec = rotateLocalVector(localVec.x, localVec.y, tile.rotation);
      return normalizeAngle((Math.atan2(worldVec.x, -worldVec.y) * 180) / Math.PI);
    }
    // Counter-clockwise flow matching rendered roundabout arrows
    const worldVec = rotateLocalVector(ry, -rx, tile.rotation);
    return normalizeAngle((Math.atan2(worldVec.x, -worldVec.y) * 180) / Math.PI);
  }

  if (isOneWay && (tile.typeId === 'junction_t' || tile.typeId === 'junction_four_way')) {
    const lx = sample.localX ?? HALF;
    const localVec = lx >= HALF + 15 ? { x: 1, y: 0 } : { x: 0, y: 1 };
    const worldVec = rotateLocalVector(localVec.x, localVec.y, tile.rotation);
    return normalizeAngle((Math.atan2(worldVec.x, -worldVec.y) * 180) / Math.PI);
  }

  if (tile.typeId === 'parking_bay') {
    return normalizeAngle(tile.rotation); // Facing into the stalls
  }

  return normalizeAngle(tile.rotation);
}

/**
 * Strictly validate whether a vehicle's entire footprint fits on valid road/parking
 * asphalt, avoids divided medians and barricades, and does not overlap another vehicle.
 */
export function validateVehiclePlacement(
  x: number,
  y: number,
  heading: number,
  def: VehicleDefinition,
  tiles: PlacedTile[],
  otherVehicles: PlacedVehicle[],
  ignoreVehicleId?: string
): PlacementValidation {
  const centerSample = sampleSurfaceAtPoint(x, y, tiles);
  if (!centerSample.onSurface) {
    return {
      valid: false,
      reason: centerSample.isBarricaded ? 'barricade' : centerSample.isDividedMedian ? 'median' : 'off_road',
      surface: centerSample,
      collidingVehicleIds: [],
    };
  }

  // Slightly inset corners so large rigs can smoothly navigate 90° curves without false edge locks
  const corners = getVehicleCorners(x, y, heading, def, 1.5);
  for (const pt of corners) {
    const s = sampleSurfaceAtPoint(pt.x, pt.y, tiles);
    if (!s.onSurface) {
      return {
        valid: false,
        reason: s.isBarricaded ? 'barricade' : s.isDividedMedian ? 'median' : 'off_road',
        surface: centerSample,
        collidingVehicleIds: [],
      };
    }
  }

  const hits = findCollidingVehicles(x, y, heading, def, otherVehicles, ignoreVehicleId);
  if (hits.ids.length > 0) {
    return {
      valid: false,
      reason: 'vehicle_collision',
      surface: centerSample,
      collidingVehicleIds: hits.ids,
    };
  }

  return {
    valid: true,
    surface: centerSample,
    collidingVehicleIds: [],
  };
}

/** Direction vector for a cardinal port direction. */
export const PORT_DIR_VECTORS: Record<PortDirection, Point2D> = {
  N: { x: 0, y: -1 },
  E: { x: 1, y: 0 },
  S: { x: 0, y: 1 },
  W: { x: -1, y: 0 },
};

/**
 * Look up connected outgoing ports on the given tile for graph-based navigation.
 */
export function getConnectedOutgoingPorts(tileId: string, tiles: PlacedTile[], portsCache?: CalculatedPort[]): CalculatedPort[] {
  const allPorts = portsCache ?? analyzePortConnections(tiles);
  return allPorts.filter((p) => p.tileId === tileId && p.isConnected && !p.isBlocked);
}

/**
 * Look ahead along the road graph from `startPort` to determine whether following
 * that branch leads strictly to a dead end, barricade, parking stub, or wrong-way
 * one-way block (within `maxDepth` tiles).
 */
export function isDeadEndBranch(
  startPort: CalculatedPort,
  tiles: PlacedTile[],
  portsCache?: CalculatedPort[],
  respectOneWay: boolean = true,
  maxDepth: number = 10
): boolean {
  if (!startPort.isConnected || startPort.isBlocked || !startPort.connectedTo) return true;
  if (respectOneWay && !isConnectionAllowedOneWay(startPort, tiles)) return true;

  const allPorts = portsCache ?? analyzePortConnections(tiles);
  const visited = new Set<string>([startPort.tileId]);

  interface QueueNode {
    tileId: string;
    entryPortId: string;
    depth: number;
  }

  const queue: QueueNode[] = [
    {
      tileId: startPort.connectedTo.tileId,
      entryPortId: startPort.connectedTo.portId,
      depth: 1,
    },
  ];

  while (queue.length > 0) {
    const curr = queue.shift()!;
    const tile = tiles.find((t) => t.id === curr.tileId);
    if (!tile) continue;

    // Reaching a parking bay dead-ends inside the lot
    if (tile.typeId === 'parking_bay') continue;

    // If we reached deep enough without hitting a dead end, treat as open
    if (curr.depth >= maxDepth) return false;

    const outgoing = allPorts.filter(
      (p) =>
        p.tileId === curr.tileId &&
        p.portId !== curr.entryPortId &&
        p.isConnected &&
        !p.isBlocked &&
        (!respectOneWay || isConnectionAllowedOneWay(p, tiles))
    );

    if (outgoing.length === 0) continue;

    for (const nextPort of outgoing) {
      if (!nextPort.connectedTo) continue;
      const nextTileId = nextPort.connectedTo.tileId;
      // Completing a cycle / reaching a previously visited road means it's a loop (not a dead end!)
      if (visited.has(nextTileId) && nextTileId !== startPort.tileId) {
        return false;
      }
      if (nextTileId === startPort.tileId) {
        return false;
      }
      if (curr.depth + 1 >= maxDepth) return false;
      visited.add(curr.tileId);
      queue.push({
        tileId: nextTileId,
        entryPortId: nextPort.connectedTo.portId,
        depth: curr.depth + 1,
      });
    }
  }

  return true;
}

/**
 * Helper used by auto-drive to pick a valid exit direction when traversing
 * intersections and roundabouts. Avoids wrong-way one-way roads and dead-end branches,
 * then randomly chooses among the remaining valid directions (left, right, forward).
 */
export function chooseNextPortDirection(
  tile: PlacedTile,
  currentHeading: number,
  tiles: PlacedTile[],
  portsCache?: CalculatedPort[],
  respectOneWay: boolean = true,
  rng: () => number = Math.random
): { dir: PortDirection; port: CalculatedPort } | null {
  const allPorts = portsCache ?? analyzePortConnections(tiles);
  const rawConnected = getConnectedOutgoingPorts(tile.id, tiles, allPorts);
  if (rawConnected.length === 0) return null;

  const connected = respectOneWay
    ? rawConnected.filter((p) => isConnectionAllowedOneWay(p, tiles))
    : rawConnected;
  if (connected.length === 0) return null;

  const fwd = headingToForward(currentHeading);
  // Avoid immediate U-turns unless no other exit exists
  const forwardOptions = connected.filter((p) => {
    const v = PORT_DIR_VECTORS[p.dir];
    return v.x * fwd.x + v.y * fwd.y > -0.6;
  });
  const basePool = forwardOptions.length > 0 ? forwardOptions : connected;

  // Strongly prefer branches that do NOT terminate in a dead end, barricade, or wrong-way road
  const openOptions = basePool.filter((p) => !isDeadEndBranch(p, tiles, allPorts, respectOneWay));
  const pool = openOptions.length > 0 ? openOptions : basePool;

  // Randomly decide among valid left / right / forward options
  const idx = Math.min(pool.length - 1, Math.max(0, Math.floor(rng() * pool.length)));
  const chosen = pool[idx];
  return { dir: chosen.dir, port: chosen };
}

export { OPPOSITE_DIR };
