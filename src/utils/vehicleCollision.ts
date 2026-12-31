import { PlacedVehicle, VehicleDefinition } from '../types/vehicle';
import { getVehicleDefinition } from './vehicleDefinitions';

export interface Point2D {
  x: number;
  y: number;
}

export interface OBBCollisionResult {
  colliding: boolean;
  overlap: number;
  mtvX: number;
  mtvY: number;
}

export function normalizeAngle(deg: number): number {
  return ((deg % 360) + 360) % 360;
}

/** Unit forward vector for heading in degrees (0° = North/-Y, 90° = East/+X). */
export function headingToForward(headingDeg: number): Point2D {
  const rad = (headingDeg * Math.PI) / 180;
  return { x: Math.sin(rad), y: -Math.cos(rad) };
}

/** Unit right vector perpendicular to heading. */
export function headingToRight(headingDeg: number): Point2D {
  const rad = (headingDeg * Math.PI) / 180;
  return { x: Math.cos(rad), y: Math.sin(rad) };
}

/**
 * Compute the 4 oriented bounding-box corners of a vehicle in world SVG coordinates.
 * Applies `def.collisionInset` (plus optional extra inset) so minor mirror overhangs
 * don't cause unrealistic collisions.
 */
export function getVehicleCorners(
  x: number,
  y: number,
  heading: number,
  def: VehicleDefinition,
  extraInset: number = 0
): Point2D[] {
  const inset = Math.max(0, def.collisionInset + extraInset);
  const halfW = Math.max(3, def.width / 2 - inset);
  const halfL = Math.max(4, def.length / 2 - inset);

  const fwd = headingToForward(heading);
  const right = headingToRight(heading);

  return [
    { x: x + fwd.x * halfL - right.x * halfW, y: y + fwd.y * halfL - right.y * halfW }, // front-left
    { x: x + fwd.x * halfL + right.x * halfW, y: y + fwd.y * halfL + right.y * halfW }, // front-right
    { x: x - fwd.x * halfL + right.x * halfW, y: y - fwd.y * halfL + right.y * halfW }, // rear-right
    { x: x - fwd.x * halfL - right.x * halfW, y: y - fwd.y * halfL - right.y * halfW }, // rear-left
  ];
}

function projectOntoAxis(corners: Point2D[], axis: Point2D): { min: number; max: number } {
  let min = Infinity;
  let max = -Infinity;
  for (const pt of corners) {
    const p = pt.x * axis.x + pt.y * axis.y;
    if (p < min) min = p;
    if (p > max) max = p;
  }
  return { min, max };
}

/**
 * Separating Axis Theorem (SAT) collision test for two oriented rectangles (OBBs).
 * Returns minimum translation vector (MTV) that pushes box A out of box B.
 */
export function checkOBBCollision(cornersA: Point2D[], cornersB: Point2D[]): OBBCollisionResult {
  const axes: Point2D[] = [];
  for (const corners of [cornersA, cornersB]) {
    for (let i = 0; i < 2; i++) {
      const p1 = corners[i];
      const p2 = corners[i + 1];
      const edgeX = p2.x - p1.x;
      const edgeY = p2.y - p1.y;
      const len = Math.hypot(edgeX, edgeY);
      if (len < 1e-6) continue;
      axes.push({ x: -edgeY / len, y: edgeX / len });
    }
  }

  let minOverlap = Infinity;
  let bestAxis: Point2D = { x: 0, y: 0 };

  for (const axis of axes) {
    const projA = projectOntoAxis(cornersA, axis);
    const projB = projectOntoAxis(cornersB, axis);
    const overlap = Math.min(projA.max, projB.max) - Math.max(projA.min, projB.min);
    if (overlap <= 0) {
      return { colliding: false, overlap: 0, mtvX: 0, mtvY: 0 };
    }
    if (overlap < minOverlap) {
      minOverlap = overlap;
      bestAxis = axis;
    }
  }

  // Orient MTV from B toward A
  const centerA = cornersA.reduce((acc, p) => ({ x: acc.x + p.x / 4, y: acc.y + p.y / 4 }), { x: 0, y: 0 });
  const centerB = cornersB.reduce((acc, p) => ({ x: acc.x + p.x / 4, y: acc.y + p.y / 4 }), { x: 0, y: 0 });
  const dirDot = (centerA.x - centerB.x) * bestAxis.x + (centerA.y - centerB.y) * bestAxis.y;
  const sign = dirDot < 0 ? -1 : 1;

  return {
    colliding: true,
    overlap: minOverlap,
    mtvX: bestAxis.x * minOverlap * sign,
    mtvY: bestAxis.y * minOverlap * sign,
  };
}

export function testVehiclePairCollision(
  ax: number,
  ay: number,
  aHeading: number,
  aDef: VehicleDefinition,
  other: PlacedVehicle
): OBBCollisionResult {
  const bDef = getVehicleDefinition(other.typeId);
  // Broadphase bounding-circle reject
  const maxDist = Math.hypot(aDef.width, aDef.length) / 2 + Math.hypot(bDef.width, bDef.length) / 2;
  if (Math.hypot(ax - other.x, ay - other.y) > maxDist) {
    return { colliding: false, overlap: 0, mtvX: 0, mtvY: 0 };
  }
  const cornersA = getVehicleCorners(ax, ay, aHeading, aDef);
  const cornersB = getVehicleCorners(other.x, other.y, other.heading, bDef);
  return checkOBBCollision(cornersA, cornersB);
}

export function findCollidingVehicles(
  x: number,
  y: number,
  heading: number,
  def: VehicleDefinition,
  vehicles: PlacedVehicle[],
  ignoreId?: string
): { ids: string[]; mtvX: number; mtvY: number } {
  const ids: string[] = [];
  let mtvX = 0;
  let mtvY = 0;

  for (const other of vehicles) {
    if (other.id === ignoreId) continue;
    const hit = testVehiclePairCollision(x, y, heading, def, other);
    if (hit.colliding) {
      ids.push(other.id);
      mtvX += hit.mtvX;
      mtvY += hit.mtvY;
    }
  }

  return { ids, mtvX, mtvY };
}

export function detectAllVehicleCollisions(vehicles: PlacedVehicle[]): {
  pairs: Array<[string, string]>;
  byVehicleId: Record<string, string[]>;
} {
  const pairs: Array<[string, string]> = [];
  const byVehicleId: Record<string, string[]> = {};

  for (let i = 0; i < vehicles.length; i++) {
    const a = vehicles[i];
    const aDef = getVehicleDefinition(a.typeId);
    for (let j = i + 1; j < vehicles.length; j++) {
      const b = vehicles[j];
      const hit = testVehiclePairCollision(a.x, a.y, a.heading, aDef, b);
      if (hit.colliding) {
        pairs.push([a.id, b.id]);
        (byVehicleId[a.id] ??= []).push(b.id);
        (byVehicleId[b.id] ??= []).push(a.id);
      }
    }
  }

  return { pairs, byVehicleId };
}
