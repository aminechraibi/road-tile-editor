import { PlacedTile, PortDirection } from '../types/road';
import {
  PlacedVehicle,
  VehicleControlInput,
  VehicleDefinition,
  VehicleRuntimeFeedback,
} from '../types/vehicle';
import { CELL_SIZE } from './constants';
import { analyzePortConnections, CalculatedPort } from './geometry';
import {
  chooseNextPortDirection,
  evaluateStraightBezierAtY,
  getLaneOffsetDistance,
  getRightVector,
  getSuggestedHeading,
  isConnectionAllowedOneWay,
  isWrongWayOnSurface,
  PORT_DIR_VECTORS,
  rotateLocalVector,
  sampleSurfaceAtPoint,
  validateVehiclePlacement,
} from './roadNavigation';
import { getVehicleDefinition } from './vehicleDefinitions';
import { headingToForward, normalizeAngle } from './vehicleCollision';

export interface StepVehicleResult {
  vehicle: PlacedVehicle;
  feedback: VehicleRuntimeFeedback;
}

const C = CELL_SIZE;
const HALF = C / 2;

function shortestAngleDiff(fromDeg: number, toDeg: number): number {
  let diff = normalizeAngle(toDeg) - normalizeAngle(fromDeg);
  if (diff > 180) diff -= 360;
  if (diff < -180) diff += 360;
  return diff;
}

function moveTowards(current: number, target: number, maxDelta: number): number {
  if (current < target) return Math.min(target, current + maxDelta);
  if (current > target) return Math.max(target, current - maxDelta);
  return target;
}

interface AutoDriveGuidance {
  desiredHeading: number;
  shouldStop: boolean;
  shouldReverse?: boolean;
  stopReason?: 'dead_end' | 'barricade' | 'one_way';
  recoveryVec?: { x: number; y: number };
  speedLimit?: number;
}

interface VehicleNavDecision {
  tileId: string;
  dir: PortDirection;
}

export type UnstuckPhase =
  | 'reverse_left'
  | 'forward_right'
  | 'reverse_right'
  | 'forward_left'
  | 'escape_nudge'
  | 'turn_around';

interface OvertakeState {
  targetVehicleId: string;
  active: boolean;
  isBypass?: boolean;
}

interface UnstuckState {
  phase: UnstuckPhase;
  framesInPhase: number;
  blockedInPhase: number;
  clearForwardFrames: number;
  cycles: number;
  anchorX: number;
  anchorY: number;
}

/** Transient per-vehicle navigation decisions so vehicles commit smoothly at junctions/roundabouts. */
const vehicleNavDecisions = new Map<string, VehicleNavDecision>();
/** Transient per-vehicle overtaking / obstacle-bypass state. */
const vehicleOvertakeStates = new Map<string, OvertakeState>();
/** Transient counter for consecutive stalled frames so pinched vehicles automatically unstick themselves. */
const vehicleStuckFrames = new Map<string, number>();
/** Transient intelligent multi-phase unstuck state (reverse/forward wiggle, arc steer, escape nudge, U-turn). */
const vehicleUnstuckStates = new Map<string, UnstuckState>();

/** Clears cached random junction/roundabout choices, overtaking state, stuck counters, and unstuck state. */
export function clearVehicleNavCache(vehicleId?: string): void {
  if (vehicleId) {
    vehicleNavDecisions.delete(vehicleId);
    vehicleOvertakeStates.delete(vehicleId);
    vehicleStuckFrames.delete(vehicleId);
    vehicleUnstuckStates.delete(vehicleId);
  } else {
    vehicleNavDecisions.clear();
    vehicleOvertakeStates.clear();
    vehicleStuckFrames.clear();
    vehicleUnstuckStates.clear();
  }
}

/** Returns whether a vehicle is currently executing a left-lane overtake or stopped-car bypass maneuver. */
export function isVehicleOvertaking(vehicleId: string): boolean {
  return !!vehicleOvertakeStates.get(vehicleId)?.active;
}

/** Returns whether a vehicle is actively bypassing a stopped or stuck obstacle ahead. */
export function isVehicleBypassing(vehicleId: string): boolean {
  return !!vehicleOvertakeStates.get(vehicleId)?.isBypass;
}

/** Returns whether a vehicle is currently detected as stuck. */
export function isVehicleStuck(vehicleId: string): boolean {
  return (vehicleStuckFrames.get(vehicleId) ?? 0) >= 6 || vehicleUnstuckStates.has(vehicleId);
}

/** Returns the active intelligent unstuck maneuver phase for a vehicle, if any. */
export function getVehicleUnstuckPhase(vehicleId: string): UnstuckPhase | null {
  return vehicleUnstuckStates.get(vehicleId)?.phase ?? null;
}

function nextUnstuckPhase(current: UnstuckPhase): { phase: UnstuckPhase; nextCycle: boolean } {
  switch (current) {
    case 'reverse_left':
      return { phase: 'forward_right', nextCycle: false };
    case 'forward_right':
      return { phase: 'reverse_right', nextCycle: false };
    case 'reverse_right':
      return { phase: 'forward_left', nextCycle: false };
    case 'forward_left':
      return { phase: 'escape_nudge', nextCycle: false };
    case 'escape_nudge':
      return { phase: 'turn_around', nextCycle: false };
    case 'turn_around':
      return { phase: 'reverse_left', nextCycle: true };
  }
}

/**
 * Evaluates whether `vehicle` should initiate, continue, or abort a left-lane overtake
 * of a slower vehicle OR proactively bypass a stopped/stuck vehicle before reaching it.
 */
function evaluateOvertaking(
  vehicle: PlacedVehicle,
  def: VehicleDefinition,
  effectiveTargetSpeed: number,
  tile: PlacedTile,
  isNarrow: boolean,
  tiles: PlacedTile[],
  otherVehicles: PlacedVehicle[]
): boolean {
  const isStraight = tile.typeId === 'straight' || tile.typeId.startsWith('straight');
  const isCurve = tile.typeId === 'curve_standard';
  const hasDividedMedian = tile.hasMiddleLine !== false && tile.middleLineType === 'divided';

  // Disallow overtaking/bypassing on narrow roads, divided medians, or tight roundabout rings.
  // Allow initiating on straights and curves (for stopped/stuck obstacles), and keep an active
  // bypass alive across straight/curve seams so vehicles never swerve back into a stopped car!
  const existing = vehicleOvertakeStates.get(vehicle.id);
  const canStayHere = existing?.active && !isNarrow && !hasDividedMedian && (isStraight || isCurve);
  if (
    vehicle.driveMode !== 'auto' ||
    !vehicle.isRunning ||
    vehicle.laneSide !== 'right' ||
    otherVehicles.length === 0 ||
    isNarrow ||
    hasDividedMedian ||
    (!isStraight && !isCurve && !canStayHere)
  ) {
    vehicleOvertakeStates.delete(vehicle.id);
    return false;
  }

  const fwd = headingToForward(vehicle.heading);
  const right = getRightVector(fwd.x, fwd.y);
  const laneDist = getLaneOffsetDistance(tile);
  const passShift = laneDist * 2; // Shift left by one full lane width

  if (existing?.active) {
    const target = otherVehicles.find((o) => o.id === existing.targetVehicleId);
    // Abort immediately if an oncoming vehicle approaches dangerously close in the left passing lane
    const oncomingInLeft = otherVehicles.some((o) => {
      if (o.id === existing.targetVehicleId) return false;
      const oFwd = headingToForward(o.heading);
      if (fwd.x * oFwd.x + fwd.y * oFwd.y > -0.3) return false;
      const dx = o.x - vehicle.x;
      const dy = o.y - vehicle.y;
      const along = dx * fwd.x + dy * fwd.y;
      const lat = dx * right.x + dy * right.y;
      return along > -10 && along < 165 && lat < 10 && lat > -passShift - 24;
    });
    if (oncomingInLeft) {
      vehicleOvertakeStates.delete(vehicle.id);
      return false;
    }

    // Complete overtake/bypass and merge back into the right lane once safely clear ahead of target
    if (!target) {
      vehicleOvertakeStates.delete(vehicle.id);
      return false;
    }
    const targetDef = getVehicleDefinition(target.typeId);
    const tAlong = (target.x - vehicle.x) * fwd.x + (target.y - vehicle.y) * fwd.y;
    if (tAlong < -(def.length * 0.5 + targetDef.length * 0.5 + 16)) {
      const rightOccupied = otherVehicles.some((o) => {
        const oDef = getVehicleDefinition(o.typeId);
        const dx = o.x - vehicle.x;
        const dy = o.y - vehicle.y;
        const along = dx * fwd.x + dy * fwd.y;
        const lat = dx * right.x + dy * right.y;
        return Math.abs(along) < def.length * 0.5 + oDef.length * 0.5 + 14 && lat > 12 && lat < passShift + 24;
      });
      if (!rightOccupied) {
        vehicleOvertakeStates.delete(vehicle.id);
        return false;
      }
    }
    return true;
  }

  // Scan ahead early for either a stopped/stuck obstacle (even if angled!) or a slower same-direction vehicle
  let front: PlacedVehicle | null = null;
  let frontAlong = Infinity;
  let frontIsStoppedOrStuck = false;
  for (const o of otherVehicles) {
    const oFwd = headingToForward(o.heading);
    const align = fwd.x * oFwd.x + fwd.y * oFwd.y;
    const oIsStoppedOrStuck = Math.abs(o.speed) < 10 || isVehicleStuck(o.id);
    // Allow detecting stopped/stuck obstacles even if turned sideways; moving cars must match direction
    if (!oIsStoppedOrStuck && align < 0.7) continue;
    if (oIsStoppedOrStuck && align < -0.35) continue;

    const dx = o.x - vehicle.x;
    const dy = o.y - vehicle.y;
    const along = dx * fwd.x + dy * fwd.y;
    const lat = dx * right.x + dy * right.y;
    const oDef = getVehicleDefinition(o.typeId);
    const extraLook = oIsStoppedOrStuck ? 150 : 105;
    const maxDetect = def.length + oDef.length + extraLook;
    const latBand = oIsStoppedOrStuck ? 32 : 26;
    if (along >= def.length * 0.25 && along <= maxDetect && Math.abs(lat) < latBand) {
      if (along < frontAlong) {
        front = o;
        frontAlong = along;
        frontIsStoppedOrStuck = oIsStoppedOrStuck;
      }
    }
  }
  if (!front) return false;

  // Normal moving overtake requires a straight road and speed advantage.
  // Stopped/stuck bypass works proactively for any moving vehicle on straights or curves!
  if (!frontIsStoppedOrStuck) {
    if (!isStraight) return false;
    const frontSpeed = Math.max(0, front.speed);
    if (effectiveTargetSpeed <= frontSpeed + 8) return false;
  } else if (effectiveTargetSpeed < 15) {
    return false;
  }

  const frontDef = getVehicleDefinition(front.typeId);
  const passClearAhead = frontAlong + frontDef.length + def.length + 50;

  // Verify the passing lane itself has valid non-median asphalt alongside us, at the obstacle, and ahead
  const leftHere = { x: vehicle.x - right.x * passShift, y: vehicle.y - right.y * passShift };
  const leftObstacle = { x: front.x - right.x * passShift, y: front.y - right.y * passShift };
  const leftAhead = {
    x: leftHere.x + fwd.x * Math.min(passClearAhead, 120),
    y: leftHere.y + fwd.y * Math.min(passClearAhead, 120),
  };
  const sHere = sampleSurfaceAtPoint(leftHere.x, leftHere.y, tiles);
  const sObs = sampleSurfaceAtPoint(leftObstacle.x, leftObstacle.y, tiles);
  const sAhead = sampleSurfaceAtPoint(leftAhead.x, leftAhead.y, tiles);
  if (
    !sHere.onSurface ||
    sHere.isDividedMedian ||
    (frontIsStoppedOrStuck && (!sObs.onSurface || sObs.isDividedMedian)) ||
    !sAhead.onSurface ||
    sAhead.isDividedMedian
  ) {
    return false;
  }

  // Verify the left lane is empty and has enough space to pass (both oncoming and same-direction)
  const leftLaneBlocked = otherVehicles.some((o) => {
    if (o.id === front!.id) return false;
    const oDef = getVehicleDefinition(o.typeId);
    const oFwd = headingToForward(o.heading);
    const isOncoming = fwd.x * oFwd.x + fwd.y * oFwd.y < -0.3;
    const dx = o.x - vehicle.x;
    const dy = o.y - vehicle.y;
    const along = dx * fwd.x + dy * fwd.y;
    const lat = dx * right.x + dy * right.y;

    const inPassingBand = Math.abs(lat - -passShift) < 30 || (lat < -14 && lat > -passShift - 26);
    if (!inPassingBand) return false;

    const minBack = -(def.length * 0.65 + oDef.length * 0.5 + 16);
    const maxFront = isOncoming ? passClearAhead + 110 : passClearAhead;
    return along > minBack && along < maxFront;
  });
  if (leftLaneBlocked) return false;

  vehicleOvertakeStates.set(vehicle.id, {
    targetVehicleId: front.id,
    active: true,
    isBypass: frontIsStoppedOrStuck,
  });
  return true;
}

function getOrChooseTileDecision(
  vehicle: PlacedVehicle,
  tile: PlacedTile,
  tiles: PlacedTile[],
  portsCache: CalculatedPort[],
  rng: () => number
): { dir: PortDirection; port: CalculatedPort } | null {
  const existing = vehicleNavDecisions.get(vehicle.id);
  if (existing && existing.tileId === tile.id) {
    const existingPort = portsCache.find(
      (p) => p.tileId === tile.id && p.dir === existing.dir && p.isConnected && !p.isBlocked
    );
    if (existingPort && (!vehicle.respectOneWay || isConnectionAllowedOneWay(existingPort, tiles))) {
      return { dir: existing.dir, port: existingPort };
    }
  }

  const chosen = chooseNextPortDirection(
    tile,
    vehicle.heading,
    tiles,
    portsCache,
    vehicle.respectOneWay,
    rng
  );
  if (chosen) {
    vehicleNavDecisions.set(vehicle.id, { tileId: tile.id, dir: chosen.dir });
  } else {
    vehicleNavDecisions.delete(vehicle.id);
  }
  return chosen;
}

function checkAheadPortStop(
  tile: PlacedTile,
  portId: string,
  vehicle: PlacedVehicle,
  tiles: PlacedTile[],
  portsCache: CalculatedPort[],
  stopDistance: number = 46
): { shouldStop: boolean; shouldReverse?: boolean; stopReason?: 'dead_end' | 'barricade' | 'one_way' } | null {
  const aheadPort = portsCache.find((p) => p.tileId === tile.id && p.portId === portId);
  if (!aheadPort) return null;
  const distToPort = Math.hypot(aheadPort.x - vehicle.x, aheadPort.y - vehicle.y);
  if (distToPort >= stopDistance) return null;

  const canReverseHere = tile.laneMode !== 'one_way' || !vehicle.respectOneWay;
  if (aheadPort.isBlocked) {
    return canReverseHere
      ? { shouldStop: false, shouldReverse: true, stopReason: 'barricade' }
      : { shouldStop: true, stopReason: 'barricade' };
  }
  if (!aheadPort.isConnected) {
    return canReverseHere
      ? { shouldStop: false, shouldReverse: true, stopReason: 'dead_end' }
      : { shouldStop: true, stopReason: 'dead_end' };
  }
  if (vehicle.respectOneWay && !isConnectionAllowedOneWay(aheadPort, tiles)) {
    return { shouldStop: true, stopReason: 'one_way' };
  }
  return null;
}

function computeAutoDriveGuidance(
  vehicle: PlacedVehicle,
  tiles: PlacedTile[],
  portsCache: CalculatedPort[],
  rng: () => number,
  otherVehicles: PlacedVehicle[],
  effectiveTargetSpeed: number
): AutoDriveGuidance | null {
  const sample = sampleSurfaceAtPoint(vehicle.x, vehicle.y, tiles);
  if (!sample.tile) return null;
  const tile = sample.tile;

  // Clear old tile decision once vehicle moves onto a different tile
  const cached = vehicleNavDecisions.get(vehicle.id);
  if (cached && cached.tileId !== tile.id) {
    vehicleNavDecisions.delete(vehicle.id);
  }
  const def = getVehicleDefinition(vehicle.typeId);
  const overtaking = evaluateOvertaking(
    vehicle,
    def,
    effectiveTargetSpeed,
    tile,
    !!sample.isNarrow,
    tiles,
    otherVehicles
  );
  const fwd = headingToForward(vehicle.heading);
  const laneSign = overtaking ? -1 : vehicle.laneSide === 'left' ? -1 : 1;
  const laneDist = getLaneOffsetDistance(tile);
  const halfWidth = sample.halfWidth ?? 50;

  if (tile.typeId === 'straight' || tile.typeId.startsWith('straight')) {
    const def = getVehicleDefinition(vehicle.typeId);
    const localY = sample.localY ?? HALF;
    const bezierOffset = tile.bezierOffset ?? 0;
    const { centerX, dxDy } = evaluateStraightBezierAtY(localY, bezierOffset);
    const localNorthWorld = rotateLocalVector(-dxDy, -1, tile.rotation);
    const localNorthLen = Math.hypot(localNorthWorld.x, localNorthWorld.y) || 1;
    const nw = { x: localNorthWorld.x / localNorthLen, y: localNorthWorld.y / localNorthLen };

    let goNorth: boolean;
    if (tile.laneMode === 'one_way') {
      if (vehicle.respectOneWay && fwd.x * nw.x + fwd.y * nw.y < -0.35) {
        return { desiredHeading: vehicle.heading, shouldStop: true, stopReason: 'one_way' };
      }
      goNorth = true;
    } else {
      goNorth = fwd.x * nw.x + fwd.y * nw.y >= 0;
    }

    // Look ahead along curved chicanes so vehicles (especially long trucks) turn smoothly before the apex
    let dirVec = goNorth ? nw : { x: -nw.x, y: -nw.y };
    let targetCenterX = centerX;
    let targetDxDy = dxDy;
    if (bezierOffset !== 0) {
      const lookY = Math.max(0, Math.min(C, localY + (goNorth ? -28 : 28)));
      const ahead = evaluateStraightBezierAtY(lookY, bezierOffset);
      targetCenterX = centerX * 0.4 + ahead.centerX * 0.6;
      targetDxDy = dxDy * 0.45 + ahead.dxDy * 0.55;
      const aheadWorld = rotateLocalVector(-targetDxDy, -1, tile.rotation);
      const aheadLen = Math.hypot(aheadWorld.x, aheadWorld.y) || 1;
      const anw = { x: aheadWorld.x / aheadLen, y: aheadWorld.y / aheadLen };
      dirVec = goNorth ? anw : { x: -anw.x, y: -anw.y };
    }

    // Look ahead across tile seams when entering a curved chicane so vehicles never clip the curb with their nose
    const aheadPort = portsCache.find((p) => p.tileId === tile.id && p.portId === (goNorth ? 'N' : 'S'));
    const nextTile = aheadPort?.connectedTo
      ? tiles.find((t) => t.id === aheadPort.connectedTo!.tileId)
      : undefined;
    const distToSeam = aheadPort ? Math.hypot(aheadPort.x - vehicle.x, aheadPort.y - vehicle.y) : Infinity;
    const nextBezier = nextTile?.bezierOffset ?? 0;
    const enteringBezier =
      nextTile &&
      (nextTile.typeId === 'straight' || nextTile.typeId.startsWith('straight')) &&
      nextBezier !== 0 &&
      distToSeam < 70;

    // Real right-hand / left-hand lane offset perpendicular to travel direction:
    // Northbound right = +X (viewer's right), Southbound right = -X (viewer's left).
    // On tight curved chicanes, heavy/long rigs apex closer to the centerline to clear both curbs.
    const isDivided = tile.hasMiddleLine !== false && tile.middleLineType === 'divided';
    let effectiveLaneDist = laneDist;
    const activeBezier = bezierOffset !== 0 ? bezierOffset : enteringBezier ? nextBezier : 0;
    if (activeBezier !== 0 && !isDivided && def.length > 62) {
      const chicaneFactor = Math.max(0.28, 1 - (def.length - 60) / 55);
      const blend = bezierOffset !== 0 ? 1 : Math.min(1, Math.max(0, (70 - distToSeam) / 45));
      effectiveLaneDist = laneDist * (1 - blend * (1 - chicaneFactor));
    }

    const normalScale = 1 / Math.hypot(1, targetDxDy);
    const targetLocalX = targetCenterX + (goNorth ? laneSign : -laneSign) * effectiveLaneDist * normalScale;
    const lateralError = targetLocalX - (sample.localX ?? HALF);
    const clampedLateral = Math.max(-0.6, Math.min(0.6, lateralError * 0.055));
    const lateralWorld = rotateLocalVector(clampedLateral, 0, tile.rotation);
    const recoveryLen = Math.abs(lateralError);
    const recoveryVec =
      recoveryLen > 1
        ? rotateLocalVector(Math.sign(lateralError), 0, tile.rotation)
        : undefined;

    const steerVec = { x: dirVec.x + lateralWorld.x, y: dirVec.y + lateralWorld.y };
    const desiredHeading = normalizeAngle((Math.atan2(steerVec.x, -steerVec.y) * 180) / Math.PI);

    const aheadStop = checkAheadPortStop(tile, goNorth ? 'N' : 'S', vehicle, tiles, portsCache, 46);
    if (aheadStop) {
      return {
        desiredHeading,
        shouldStop: aheadStop.shouldStop,
        shouldReverse: aheadStop.shouldReverse,
        stopReason: aheadStop.stopReason,
        recoveryVec,
      };
    }

    return { desiredHeading, shouldStop: false, recoveryVec };
  }

  if (tile.typeId === 'curve_standard') {
    const def = getVehicleDefinition(vehicle.typeId);
    const lx = sample.localX ?? HALF;
    const ly = sample.localY ?? HALF;
    const rx = lx - C;
    const ry = ly;
    const r = Math.hypot(rx, ry) || 1;
    // In SVG Y-down coords, N->E tangent is (ry/r, -rx/r) with RIGHT normal pointing OUTWARD (+radial).
    // E->N tangent is (-ry/r, rx/r) with RIGHT normal pointing INWARD (-radial).
    const enLocal = { x: ry / r, y: -rx / r };
    const enWorld = rotateLocalVector(enLocal.x, enLocal.y, tile.rotation);

    let goEN: boolean;
    if (tile.laneMode === 'one_way') {
      if (vehicle.respectOneWay && fwd.x * enWorld.x + fwd.y * enWorld.y < -0.35) {
        return { desiredHeading: vehicle.heading, shouldStop: true, stopReason: 'one_way' };
      }
      goEN = true;
    } else {
      goEN = fwd.x * enWorld.x + fwd.y * enWorld.y >= 0;
    }
    const dirVec = goEN ? enWorld : { x: -enWorld.x, y: -enWorld.y };

    const isDivided = tile.hasMiddleLine !== false && tile.middleLineType === 'divided';
    const isLongRig = def.length >= 65;
    const rawTarget = goEN ? HALF + laneSign * laneDist : HALF - laneSign * laneDist;
    // On tight 80px curves, long rigs stay fully in their own lane (outer ~105px, inner ~52px)
    // so opposing trucks can pass cleanly without clipping across the centerline!
    const safeMargin = !isDivided && isLongRig ? Math.min(halfWidth - 4, 29) : Math.min(halfWidth - 4, 26);
    const targetRadius =
      !isDivided && isLongRig
        ? rawTarget < HALF
          ? HALF - Math.min(safeMargin, 28)
          : HALF + Math.min(safeMargin, 25)
        : Math.max(HALF - safeMargin, Math.min(HALF + safeMargin, rawTarget));
    const curveSpeedLimit = isLongRig ? (def.length >= 90 ? 72 : 84) : undefined;
    const radialError = targetRadius - r;
    const corrLocal = { x: (rx / r) * radialError * 0.065, y: (ry / r) * radialError * 0.065 };
    const corrWorld = rotateLocalVector(corrLocal.x, corrLocal.y, tile.rotation);
    const recoveryVec =
      Math.abs(radialError) > 1
        ? rotateLocalVector((rx / r) * Math.sign(radialError), (ry / r) * Math.sign(radialError), tile.rotation)
        : undefined;

    const steerVec = { x: dirVec.x + corrWorld.x, y: dirVec.y + corrWorld.y };
    const desiredHeading = normalizeAngle((Math.atan2(steerVec.x, -steerVec.y) * 180) / Math.PI);

    const aheadStop = checkAheadPortStop(tile, goEN ? 'E' : 'N', vehicle, tiles, portsCache, 44);
    if (aheadStop) {
      return {
        desiredHeading,
        shouldStop: aheadStop.shouldStop,
        shouldReverse: aheadStop.shouldReverse,
        stopReason: aheadStop.stopReason,
        recoveryVec,
        speedLimit: curveSpeedLimit,
      };
    }

    return { desiredHeading, shouldStop: false, recoveryVec, speedLimit: curveSpeedLimit };
  }

  if (tile.typeId === 'roundabout_standard') {
    const center = C * 1.5;
    const worldCenterX = tile.gridX * C + C * 1.5;
    const worldCenterY = tile.gridY * C + C * 1.5;
    const lx = sample.localX ?? center;
    const ly = sample.localY ?? center;
    const rx = lx - center;
    const ry = ly - center;
    const r = Math.hypot(rx, ry) || 1;
    const isLongRig = def.length >= 65;
    // Right lane = outer ring (152px for long rigs so corners stay well inside the ring, 158px for cars);
    // left lane = inner ring (122px)
    const rLane = overtaking || vehicle.laneSide === 'left' ? 122 : isLongRig ? 152 : 158;
    const turnSpeedCap = isLongRig ? (def.length >= 90 ? 54 : 62) : 92;

    // On straight entry/exit legs: use the true axial leg direction (NOT radial toward center!)
    // and preserve a connected divided-median road's lane offset (31px) across the seam so long rigs
    // never yaw into outer shoulder curbs or median tips.
    if (r > 188) {
      const isHorizLeg = Math.abs(rx) > Math.abs(ry);
      const localPortId = isHorizLeg ? (rx > 0 ? 'E' : 'W') : ry > 0 ? 'S' : 'N';
      const inwardLocal = isHorizLeg
        ? { x: rx > 0 ? -1 : 1, y: 0 }
        : { x: 0, y: ry > 0 ? -1 : 1 };
      const inwardWorld = rotateLocalVector(inwardLocal.x, inwardLocal.y, tile.rotation);
      const isEntering = fwd.x * inwardWorld.x + fwd.y * inwardWorld.y >= 0;
      const dirLocal = isEntering ? inwardLocal : { x: -inwardLocal.x, y: -inwardLocal.y };
      const rightLocal = getRightVector(dirLocal.x, dirLocal.y);
      const legPort = portsCache.find((p) => p.tileId === tile.id && p.portId === localPortId);
      const neighborTile = legPort?.connectedTo
        ? tiles.find((t) => t.id === legPort.connectedTo!.tileId)
        : undefined;
      const neighborIsDivided =
        !!neighborTile && neighborTile.hasMiddleLine !== false && neighborTile.middleLineType === 'divided';
      const legLaneOffset = neighborIsDivided
        ? getLaneOffsetDistance(neighborTile!)
        : Math.min(laneDist, halfWidth - 22);
      const lateralErr = isHorizLeg
        ? center + rightLocal.y * laneSign * legLaneOffset - ly
        : center + rightLocal.x * laneSign * legLaneOffset - lx;
      const legSteer = Math.max(-0.35, Math.min(0.35, lateralErr * 0.045));
      const steerLocal = isHorizLeg
        ? { x: dirLocal.x, y: dirLocal.y + legSteer }
        : { x: dirLocal.x + legSteer, y: dirLocal.y };
      const steerWorld = rotateLocalVector(steerLocal.x, steerLocal.y, tile.rotation);
      const desiredHeading = normalizeAngle((Math.atan2(steerWorld.x, -steerWorld.y) * 180) / Math.PI);
      const recoveryVec =
        Math.abs(lateralErr) > 1
          ? rotateLocalVector(
              isHorizLeg ? 0 : Math.sign(lateralErr),
              isHorizLeg ? Math.sign(lateralErr) : 0,
              tile.rotation
            )
          : undefined;

      // Yield before the roundabout ring edge whenever circulating traffic approaches from the left (CCW)
      // or occupies the swept path across this entry leg — gives long trucks full clearance to exit/pass!
      if (isEntering && otherVehicles.length > 0) {
        const noseR = r - def.length * 0.5;
        if (noseR > 188 && noseR < 246) {
          const wRelX = vehicle.x - worldCenterX;
          const wRelY = vehicle.y - worldCenterY;
          const entryAng = Math.atan2(wRelY, wRelX);
          const mustYield = otherVehicles.some((o) => {
            const oRelX = o.x - worldCenterX;
            const oRelY = o.y - worldCenterY;
            const oR = Math.hypot(oRelX, oRelY);
            if (oR < 90 || oR > 202) return false;
            const oDef = getVehicleDefinition(o.typeId);
            const oAng = Math.atan2(oRelY, oRelX);
            // In SVG Y-down coords, CCW circulation DECREASES angle, so upstream approaching traffic has diff > 0
            let diff = oAng - entryAng;
            while (diff > Math.PI) diff -= Math.PI * 2;
            while (diff < -Math.PI) diff += Math.PI * 2;
            const isLongOther = oDef.length >= 65;
            const minDiff = isLongOther ? -0.48 : -0.32;
            const maxDiff = isLongOther ? 1.5 : 1.08;
            if (diff < minDiff || diff > maxDiff) return false;
            return Math.abs(o.speed) > 4 || Math.abs(diff) < 0.78;
          });
          if (mustYield) {
            return { desiredHeading, shouldStop: true, recoveryVec };
          }
        }
        return { desiredHeading, shouldStop: false, recoveryVec, speedLimit: noseR < 225 ? turnSpeedCap : undefined };
      }

      if (!isEntering) {
        const localPortId = isHorizLeg ? (rx > 0 ? 'E' : 'W') : ry > 0 ? 'S' : 'N';
        const aheadStop = checkAheadPortStop(tile, localPortId, vehicle, tiles, portsCache, 46);
        if (aheadStop) {
          return {
            desiredHeading,
            shouldStop: aheadStop.shouldStop,
            shouldReverse: aheadStop.shouldReverse,
            stopReason: aheadStop.stopReason,
            recoveryVec,
          };
        }
      }

      return { desiredHeading, shouldStop: false, recoveryVec };
    }

    // Circulate counter-clockwise around center (matching rendered roundabout flow arrows)
    const ccwLocal = { x: ry / r, y: -rx / r };
    const ccwWorld = rotateLocalVector(ccwLocal.x, ccwLocal.y, tile.rotation);
    if (vehicle.respectOneWay && fwd.x * ccwWorld.x + fwd.y * ccwWorld.y < -0.35) {
      return { desiredHeading: vehicle.heading, shouldStop: true, stopReason: 'one_way' };
    }

    // Pick a random valid exit (avoiding dead ends) and peel smoothly off the ring
    // ONLY once inside the exit leg's asphalt mouth so cars never clip the circular outer curb!
    // Slow long rigs smoothly as they approach their exit so they hug the outbound lane instead of
    // overshooting into the inbound lane.
    const chosenExit = getOrChooseTileDecision(vehicle, tile, tiles, portsCache, rng);
    let approachSpeedLimit: number | undefined = isLongRig ? 72 : undefined;
    if (chosenExit) {
      const outVec = PORT_DIR_VECTORS[chosenExit.dir];
      const rightOfOut = getRightVector(outVec.x, outVec.y);
      const relX = vehicle.x - worldCenterX;
      const relY = vehicle.y - worldCenterY;
      const alongOut = relX * outVec.x + relY * outVec.y;
      const latOut = relX * rightOfOut.x + relY * rightOfOut.y;
      const targetExitLat = isLongRig ? Math.min(laneDist + 4, halfWidth - 18) : Math.min(laneDist, halfWidth - 22);

      // Slow down slightly before peeling into the exit mouth so turn radius stays inside the outbound lane
      if (alongOut > 75 && latOut >= -15 && latOut <= halfWidth + (isLongRig ? 75 : 35)) {
        approachSpeedLimit = turnSpeedCap;
      }

      // Strictly inside the exit leg mouth (never before the corner flare at latOut > halfWidth - 8)
      if (alongOut > 108 && latOut >= -15 && latOut <= halfWidth - (isLongRig ? 4 : 8)) {
        const aimDist = C * 1.5 + (isLongRig ? 48 : 32);
        const aimX = worldCenterX + outVec.x * aimDist + rightOfOut.x * laneSign * targetExitLat;
        const aimY = worldCenterY + outVec.y * aimDist + rightOfOut.y * laneSign * targetExitLat;
        const dx = aimX - vehicle.x;
        const dy = aimY - vehicle.y;
        const len = Math.hypot(dx, dy) || 1;
        const desiredHeading = normalizeAngle((Math.atan2(dx / len, -dy / len) * 180) / Math.PI);
        // Pull laterally toward the exit leg centerline if a corner grazes a flare curb
        const legErr = targetExitLat - latOut;
        const recoveryVec =
          Math.abs(legErr) > 1
            ? { x: rightOfOut.x * Math.sign(legErr), y: rightOfOut.y * Math.sign(legErr) }
            : outVec;
        return { desiredHeading, shouldStop: false, recoveryVec, speedLimit: turnSpeedCap };
      }
    }

    const radialError = rLane - r;
    const corrWorld = rotateLocalVector((rx / r) * radialError * 0.065, (ry / r) * radialError * 0.065, tile.rotation);
    const recoveryVec =
      Math.abs(radialError) > 1
        ? rotateLocalVector((rx / r) * Math.sign(radialError), (ry / r) * Math.sign(radialError), tile.rotation)
        : undefined;
    const steerVec = { x: ccwWorld.x + corrWorld.x, y: ccwWorld.y + corrWorld.y };
    const desiredHeading = normalizeAngle((Math.atan2(steerVec.x, -steerVec.y) * 180) / Math.PI);
    return { desiredHeading, shouldStop: false, recoveryVec, speedLimit: approachSpeedLimit };
  }

  if (tile.typeId === 'junction_t' || tile.typeId === 'junction_four_way') {
    const next = getOrChooseTileDecision(vehicle, tile, tiles, portsCache, rng);
    if (!next) {
      // Distinguish between true dead-end and all connected exits being wrong-way one-way
      const anyExit = chooseNextPortDirection(tile, vehicle.heading, tiles, portsCache, false, rng);
      const canReverseHere = !anyExit && (tile.laneMode !== 'one_way' || !vehicle.respectOneWay);
      return {
        desiredHeading: vehicle.heading,
        shouldStop: !canReverseHere,
        shouldReverse: canReverseHere,
        stopReason: anyExit ? 'one_way' : 'dead_end',
      };
    }
    const targetVec = PORT_DIR_VECTORS[next.dir];
    const rightVec = getRightVector(targetVec.x, targetVec.y);
    const tileCenterX = tile.gridX * C + HALF;
    const tileCenterY = tile.gridY * C + HALF;
    const safeLaneOffset = Math.min(laneDist, halfWidth - 24);
    const exitLaneX = tileCenterX + rightVec.x * laneSign * safeLaneOffset;
    const exitLaneY = tileCenterY + rightVec.y * laneSign * safeLaneOffset;
    const alongExit = (vehicle.x - tileCenterX) * targetVec.x + (vehicle.y - tileCenterY) * targetVec.y;
    const perpFromExit = (vehicle.x - exitLaneX) * rightVec.x + (vehicle.y - exitLaneY) * rightVec.y;
    const dotToTarget = fwd.x * targetVec.x + fwd.y * targetVec.y;

    // For sharp turns (especially tight inside right turns), follow a wide arc through the
    // intersection box before aligning with the outgoing lane so rear corners never clip the corner fillet!
    let aimX = exitLaneX + targetVec.x * (HALF + 36);
    let aimY = exitLaneY + targetVec.y * (HALF + 36);
    if (dotToTarget < 0.72 && alongExit < 34) {
      const isRightTurn = fwd.x * rightVec.x + fwd.y * rightVec.y < -0.15;
      if (isRightTurn && Math.abs(perpFromExit) > 10) {
        // Swing past the inside corner apex toward the middle of the intersection first
        const midX = tileCenterX + targetVec.x * 18 - rightVec.x * 6;
        const midY = tileCenterY + targetVec.y * 18 - rightVec.y * 6;
        const blend = Math.max(0, Math.min(1, (Math.abs(perpFromExit) - 8) / 36));
        aimX = aimX * (1 - blend) + midX * blend;
        aimY = aimY * (1 - blend) + midY * blend;
      } else if (!isRightTurn && Math.abs(perpFromExit) > 14 && alongExit < 16) {
        // Wide left turn through the open intersection center
        aimX = tileCenterX + targetVec.x * 46 + rightVec.x * laneSign * (safeLaneOffset * 0.65);
        aimY = tileCenterY + targetVec.y * 46 + rightVec.y * laneSign * (safeLaneOffset * 0.65);
      }
    }

    const dx = aimX - vehicle.x;
    const dy = aimY - vehicle.y;
    const aimLen = Math.hypot(dx, dy);
    const steerVec = aimLen > 8 ? { x: dx / aimLen, y: dy / aimLen } : targetVec;
    const desiredHeading = normalizeAngle((Math.atan2(steerVec.x, -steerVec.y) * 180) / Math.PI);

    // Pull pinched vehicles gently toward the wide open intersection center rather than into the corner curb
    const toCx = tileCenterX - vehicle.x;
    const toCy = tileCenterY - vehicle.y;
    const toCLen = Math.hypot(toCx, toCy);
    const recoveryVec =
      toCLen > 6 ? { x: toCx / toCLen, y: toCy / toCLen } : { x: targetVec.x, y: targetVec.y };
    return { desiredHeading, shouldStop: false, recoveryVec };
  }

  if (tile.typeId === 'parking_bay') {
    const exitPort = portsCache.find((p) => p.tileId === tile.id && p.isConnected && !p.isBlocked);
    if (exitPort && (!vehicle.respectOneWay || isConnectionAllowedOneWay(exitPort, tiles))) {
      const outVec = PORT_DIR_VECTORS[exitPort.dir];
      const desiredHeading = normalizeAngle((Math.atan2(outVec.x, -outVec.y) * 180) / Math.PI);
      return { desiredHeading, shouldStop: false, recoveryVec: outVec };
    }
    return { desiredHeading: vehicle.heading, shouldStop: false, shouldReverse: true, stopReason: 'dead_end' };
  }

  return null;
}

/**
 * Searches expanding concentric offsets and open-road headings around a trapped vehicle
 * to find a valid, non-overlapping escape pose with maximum forward clearance.
 */
function computeBestEscapePose(
  vehicle: PlacedVehicle,
  def: VehicleDefinition,
  preferredHeading: number,
  tiles: PlacedTile[],
  otherVehicles: PlacedVehicle[]
): { x: number; y: number; heading: number } | null {
  const headingOffsets = [0, 22, -22, 45, -45, 70, -70];
  let best: { x: number; y: number; heading: number; score: number } | null = null;

  for (const mag of [6, 12, 18, 24]) {
    for (let ang = 0; ang < 8; ang++) {
      const rad = (ang * Math.PI) / 4;
      const cx = vehicle.x + Math.cos(rad) * mag;
      const cy = vehicle.y + Math.sin(rad) * mag;
      for (const hOff of headingOffsets) {
        const ch = normalizeAngle(preferredHeading + hOff);
        const check = validateVehiclePlacement(cx, cy, ch, def, tiles, otherVehicles, vehicle.id);
        if (!check.valid) continue;
        // Prefer poses with clear forward asphalt and no immediate obstacle straight ahead
        const fwd = headingToForward(ch);
        const lookDist = def.length * 0.5 + 22;
        const lookCheck = validateVehiclePlacement(
          cx + fwd.x * lookDist,
          cy + fwd.y * lookDist,
          ch,
          { ...def, length: 18, width: Math.max(16, def.width - 4) },
          tiles,
          otherVehicles,
          vehicle.id
        );
        const alignScore = Math.cos((hOff * Math.PI) / 180) * 12;
        const clearScore = lookCheck.valid ? 40 : 0;
        const score = clearScore + alignScore - mag * 0.5;
        if (!best || score > best.score) {
          best = { x: cx, y: cy, heading: ch, score };
        }
      }
    }
    if (best && best.score >= 40) return { x: best.x, y: best.y, heading: best.heading };
  }

  return best ? { x: best.x, y: best.y, heading: best.heading } : null;
}

/**
 * Advance a single vehicle by `dt` seconds with smooth acceleration/deceleration,
 * road boundary enforcement, one-way rule enforcement, stuck-recovery sliding,
 * and OBB collision prevention.
 */
export function stepVehicle(
  vehicle: PlacedVehicle,
  dt: number,
  input: VehicleControlInput,
  tiles: PlacedTile[],
  otherVehicles: PlacedVehicle[],
  portsCache?: CalculatedPort[],
  rng: () => number = Math.random
): StepVehicleResult {
  const def: VehicleDefinition = getVehicleDefinition(vehicle.typeId);
  const effectiveMaxSpeed = Math.min(def.maxSpeed, vehicle.maxSpeedOverride ?? def.maxSpeed);
  const clampedDt = Math.min(Math.max(dt, 0), 0.05);

  const manualActive =
    Math.abs(input.throttle) > 0.01 ||
    Math.abs(input.brake) > 0.01 ||
    Math.abs(input.steer) > 0.01 ||
    !!input.handbrake;

  let nextSpeed = vehicle.speed;
  let nextHeading = vehicle.heading;
  let blockedBy: VehicleRuntimeFeedback['blockedBy'];
  const activePorts = portsCache ?? analyzePortConnections(tiles);

  const effectiveTargetSpeed = Math.min(effectiveMaxSpeed, Math.max(0, vehicle.targetSpeed));
  const hasAuto = vehicle.driveMode === 'auto' && vehicle.isRunning && !manualActive;
  const guidance = hasAuto
    ? computeAutoDriveGuidance(vehicle, tiles, activePorts, rng, otherVehicles, effectiveTargetSpeed)
    : null;
  const activeUnstuck = hasAuto && !guidance?.shouldStop ? vehicleUnstuckStates.get(vehicle.id) : undefined;
  if (guidance?.shouldStop) {
    vehicleUnstuckStates.delete(vehicle.id);
  }
  let unstuckEscapeApplied = false;

  if (input.handbrake) {
    nextSpeed = moveTowards(nextSpeed, 0, def.brakeDeceleration * 1.4 * clampedDt);
  } else if (manualActive) {
    if (input.throttle > 0) {
      const target = effectiveMaxSpeed * input.throttle;
      nextSpeed = moveTowards(nextSpeed, target, def.acceleration * clampedDt);
    } else if (input.brake > 0) {
      if (nextSpeed > 4) {
        nextSpeed = moveTowards(nextSpeed, 0, def.brakeDeceleration * input.brake * clampedDt);
      } else {
        const revTarget = -def.maxReverseSpeed * input.brake;
        nextSpeed = moveTowards(nextSpeed, revTarget, def.acceleration * 0.7 * clampedDt);
      }
    } else {
      nextSpeed = moveTowards(nextSpeed, 0, def.deceleration * clampedDt);
    }

    // Speed-sensitive steering (reversing flips steering direction like a real vehicle)
    if (Math.abs(input.steer) > 0.01 && Math.abs(nextSpeed) > 2) {
      const speedFactor = Math.min(1, Math.abs(nextSpeed) / 70);
      const reverseSign = nextSpeed >= 0 ? 1 : -1;
      nextHeading = normalizeAngle(nextHeading + input.steer * def.turnRate * speedFactor * reverseSign * clampedDt);
    }
  } else if (hasAuto && activeUnstuck) {
    // Execute the current intelligent unstuck maneuver (forward/backward 3-point wiggle, arc steer, escape nudge, U-turn)
    const revSpeed = Math.min(40, def.maxReverseSpeed * 0.85);
    const creepFwdSpeed = Math.min(effectiveMaxSpeed, Math.max(36, Math.min(54, effectiveTargetSpeed * 0.65)));
    const preferredHeading = guidance?.desiredHeading ?? vehicle.heading;

    if (activeUnstuck.phase === 'reverse_left' || activeUnstuck.phase === 'reverse_right') {
      const steerDir = activeUnstuck.phase === 'reverse_left' ? -1 : 1;
      nextSpeed = moveTowards(nextSpeed, -revSpeed, def.acceleration * 1.2 * clampedDt);
      nextHeading = normalizeAngle(nextHeading + steerDir * Math.max(def.turnRate * 0.85, 95) * clampedDt);
    } else if (activeUnstuck.phase === 'forward_right' || activeUnstuck.phase === 'forward_left') {
      const steerSign = activeUnstuck.phase === 'forward_right' ? 1 : -1;
      nextSpeed = moveTowards(Math.max(nextSpeed, 0), creepFwdSpeed, def.acceleration * 1.1 * clampedDt);
      const candidateOffsets = [steerSign * 18, steerSign * 34, 0, -steerSign * 18, -steerSign * 34];
      let chosenHeading = preferredHeading;
      for (const off of candidateOffsets) {
        const ch = normalizeAngle(preferredHeading + off);
        const cf = headingToForward(ch);
        const testCheck = validateVehiclePlacement(
          vehicle.x + cf.x * 16,
          vehicle.y + cf.y * 16,
          ch,
          def,
          tiles,
          otherVehicles,
          vehicle.id
        );
        if (testCheck.valid) {
          chosenHeading = ch;
          break;
        }
      }
      const diff = shortestAngleDiff(nextHeading, chosenHeading);
      const maxTurn = Math.max(def.turnRate * 1.4, 150) * clampedDt;
      nextHeading = normalizeAngle(nextHeading + Math.max(-maxTurn, Math.min(maxTurn, diff)));
    } else if (activeUnstuck.phase === 'escape_nudge') {
      const escape = computeBestEscapePose(vehicle, def, preferredHeading, tiles, otherVehicles);
      if (escape) {
        const updatedVehicle = {
          ...vehicle,
          x: escape.x,
          y: escape.y,
          heading: escape.heading,
          speed: 24,
        };
        const finalEscSurface = sampleSurfaceAtPoint(escape.x, escape.y, tiles);
        activeUnstuck.phase = 'turn_around';
        activeUnstuck.framesInPhase = 0;
        activeUnstuck.blockedInPhase = 0;
        return {
          vehicle: updatedVehicle,
          feedback: {
            onSurface: finalEscSurface.onSurface,
            surfaceKind: finalEscSurface.kind,
            wrongWay: isWrongWayOnSurface(finalEscSurface, escape.heading),
            blockedBy: undefined,
            collidingVehicleIds: [],
            braking: false,
          },
        };
      }
      unstuckEscapeApplied = true;
    } else if (activeUnstuck.phase === 'turn_around') {
      const here = sampleSurfaceAtPoint(vehicle.x, vehicle.y, tiles);
      const canTurnHere = here.tile && (here.tile.laneMode !== 'one_way' || !vehicle.respectOneWay);
      const revHeading = normalizeAngle(vehicle.heading + 180);
      if (canTurnHere && validateVehiclePlacement(vehicle.x, vehicle.y, revHeading, def, tiles, otherVehicles, vehicle.id).valid) {
        const updatedVehicle = {
          ...vehicle,
          heading: revHeading,
          speed: Math.min(effectiveMaxSpeed, Math.max(40, effectiveTargetSpeed * 0.65)),
        };
        vehicleNavDecisions.delete(vehicle.id);
        vehicleUnstuckStates.delete(vehicle.id);
        vehicleStuckFrames.delete(vehicle.id);
        const finalTurnSurface = sampleSurfaceAtPoint(vehicle.x, vehicle.y, tiles);
        return {
          vehicle: updatedVehicle,
          feedback: {
            onSurface: finalTurnSurface.onSurface,
            surfaceKind: finalTurnSurface.kind,
            wrongWay: isWrongWayOnSurface(finalTurnSurface, revHeading),
            blockedBy: undefined,
            collidingVehicleIds: [],
            braking: false,
          },
        };
      } else {
        unstuckEscapeApplied = true;
      }
    }
  } else if (hasAuto) {
    if (guidance?.shouldReverse) {
      // Smooth dead-end U-turn: flip heading 180° (identical footprint!) and continue in return lane
      nextHeading = normalizeAngle(vehicle.heading + 180);
      const target = Math.min(effectiveMaxSpeed, Math.max(40, vehicle.targetSpeed * 0.65));
      nextSpeed = moveTowards(Math.max(nextSpeed * 0.5, 0), target, def.acceleration * clampedDt);
      vehicleNavDecisions.delete(vehicle.id);
    } else if (guidance?.shouldStop) {
      nextSpeed = moveTowards(nextSpeed, 0, def.brakeDeceleration * clampedDt);
      blockedBy = guidance.stopReason;
    } else {
      const target = Math.min(
        effectiveMaxSpeed,
        guidance?.speedLimit ?? effectiveMaxSpeed,
        Math.max(0, vehicle.targetSpeed)
      );
      if (nextSpeed < target) {
        nextSpeed = moveTowards(nextSpeed, target, def.acceleration * clampedDt);
      } else {
        nextSpeed = moveTowards(nextSpeed, target, def.brakeDeceleration * 0.7 * clampedDt);
      }
      if (guidance) {
        const diff = shortestAngleDiff(nextHeading, guidance.desiredHeading);
        const maxTurn = Math.max(def.turnRate * 1.35, 160) * clampedDt;
        const delta = Math.max(-maxTurn, Math.min(maxTurn, diff));
        nextHeading = normalizeAngle(nextHeading + delta);
      }
    }
  } else {
    // Engine stopped or idle manual mode: smoothly coast/brake to halt
    const decel = vehicle.isRunning ? def.deceleration : def.brakeDeceleration * 0.85;
    nextSpeed = moveTowards(nextSpeed, 0, decel * clampedDt);
  }

  // Forward vehicle-to-vehicle slowdown for auto-drive using a compact front-bumper sensor box
  // following the steered direction so long rigs (semi/tanker) never project a full-length ghost box
  // straight off a roundabout curve into yielding vehicles waiting outside the ring.
  let probeBlockerIds: string[] = [];
  if (hasAuto && nextSpeed > 0 && otherVehicles.length > 0 && !guidance?.shouldStop) {
    const probeHeading = guidance
      ? normalizeAngle(nextHeading + shortestAngleDiff(nextHeading, guidance.desiredHeading) * 0.65)
      : nextHeading;
    const probeFwd = headingToForward(probeHeading);
    const sensorLen = Math.min(20, def.length * 0.4);
    const sensorDef: VehicleDefinition = {
      ...def,
      length: sensorLen,
      width: Math.max(16, def.width - 4),
    };
    const probeCenterDist = def.length * 0.5 + sensorLen * 0.5 + 3;
    const probe = validateVehiclePlacement(
      vehicle.x + probeFwd.x * probeCenterDist,
      vehicle.y + probeFwd.y * probeCenterDist,
      probeHeading,
      sensorDef,
      tiles,
      otherVehicles,
      vehicle.id
    );
    if (!probe.valid && probe.reason === 'vehicle_collision') {
      const overtakeState = vehicleOvertakeStates.get(vehicle.id);
      const onlyOvertakeTarget =
        overtakeState?.active &&
        probe.collidingVehicleIds.length === 1 &&
        probe.collidingVehicleIds[0] === overtakeState.targetVehicleId;
      if (!onlyOvertakeTarget) {
        nextSpeed = moveTowards(nextSpeed, 0, def.brakeDeceleration * 1.4 * clampedDt);
        blockedBy = 'vehicle_collision';
        probeBlockerIds = probe.collidingVehicleIds;
      }
    }
  }

  // Attempt motion along forward heading vector with smooth partial-step & lane recovery
  let nextX = vehicle.x;
  let nextY = vehicle.y;
  let collidingVehicleIds: string[] = [];

  if (Math.abs(nextSpeed) > 0.1 || Math.abs(shortestAngleDiff(vehicle.heading, nextHeading)) > 0.01) {
    const fwd = headingToForward(nextHeading);
    const stepX = fwd.x * nextSpeed * clampedDt;
    const stepY = fwd.y * nextSpeed * clampedDt;
    const candidateX = vehicle.x + stepX;
    const candidateY = vehicle.y + stepY;

    const candidateSurface = sampleSurfaceAtPoint(candidateX, candidateY, tiles);
    const movingWrongWay =
      vehicle.respectOneWay && nextSpeed > 5 && isWrongWayOnSurface(candidateSurface, nextHeading);

    if (movingWrongWay) {
      nextSpeed = 0;
      blockedBy = 'one_way';
    } else {
      const check = validateVehiclePlacement(
        candidateX,
        candidateY,
        nextHeading,
        def,
        tiles,
        otherVehicles,
        vehicle.id
      );

      if (check.valid) {
        nextX = candidateX;
        nextY = candidateY;
      } else {
        let recovered = false;

        // Curb / median recovery (prevents permanent lockups on tight curves or slight overhangs)
        if (check.reason === 'off_road' || check.reason === 'median') {
          const candidates: Array<{ x: number; y: number; h: number; speedScale: number }> = [];

          if (hasAuto) {
            const stuckCount = vehicleStuckFrames.get(vehicle.id) ?? 0;
            candidates.push(
              { x: vehicle.x + stepX * 0.55, y: vehicle.y + stepY * 0.55, h: nextHeading, speedScale: 0.7 },
              { x: vehicle.x + stepX * 0.25, y: vehicle.y + stepY * 0.25, h: nextHeading, speedScale: 0.5 }
            );
            const steeredH = guidance
              ? normalizeAngle(
                  nextHeading + Math.max(-16, Math.min(16, shortestAngleDiff(nextHeading, guidance.desiredHeading)))
                )
              : nextHeading;
            if (guidance?.recoveryVec) {
              const rx = guidance.recoveryVec.x;
              const ry = guidance.recoveryVec.y;
              candidates.push(
                { x: vehicle.x + stepX * 0.5 + rx * 2, y: vehicle.y + stepY * 0.5 + ry * 2, h: steeredH, speedScale: 0.65 },
                { x: vehicle.x + rx * 2.5, y: vehicle.y + ry * 2.5, h: steeredH, speedScale: 0.45 },
                { x: vehicle.x + rx * 4, y: vehicle.y + ry * 4, h: steeredH, speedScale: 0.4 }
              );
            }
            // Perpendicular slide left/right off a pinched corner curb
            const rightFwd = getRightVector(fwd.x, fwd.y);
            for (const side of [1, -1]) {
              candidates.push({
                x: vehicle.x + stepX * 0.45 + rightFwd.x * side * 2.5,
                y: vehicle.y + stepY * 0.45 + rightFwd.y * side * 2.5,
                h: steeredH,
                speedScale: 0.55,
              });
            }
            // If stuck for several frames on a tight corner, briefly back out while straightening
            if (stuckCount >= 3) {
              const backScale = Math.min(1, stuckCount * 0.15);
              const backStep = Math.max(2.5, 6 * backScale);
              const backX = vehicle.x - fwd.x * backStep + (guidance?.recoveryVec?.x ?? 0) * 1.5;
              const backY = vehicle.y - fwd.y * backStep + (guidance?.recoveryVec?.y ?? 0) * 1.5;
              candidates.push(
                { x: backX, y: backY, h: steeredH, speedScale: 0.45 },
                { x: vehicle.x - fwd.x * backStep, y: vehicle.y - fwd.y * backStep, h: vehicle.heading, speedScale: 0.45 }
              );
              // Last-resort 8-direction micro-nudge into nearest open asphalt
              for (const mag of [3, 6]) {
                for (let ang = 0; ang < 8; ang++) {
                  const rad = (ang * Math.PI) / 4;
                  candidates.push({
                    x: vehicle.x + Math.cos(rad) * mag,
                    y: vehicle.y + Math.sin(rad) * mag,
                    h: steeredH,
                    speedScale: 0.4,
                  });
                }
              }
            }
          } else if (manualActive) {
            // Allow smooth curb sliding strictly perpendicular to a wall when angled
            if (Math.abs(stepX) > 0.2 && Math.abs(stepY) > 0.2) {
              candidates.push(
                { x: vehicle.x + stepX * 0.85, y: vehicle.y, h: nextHeading, speedScale: 0.75 },
                { x: vehicle.x, y: vehicle.y + stepY * 0.85, h: nextHeading, speedScale: 0.75 }
              );
            }
          }

          for (const alt of candidates) {
            const altCheck = validateVehiclePlacement(
              alt.x,
              alt.y,
              alt.h,
              def,
              tiles,
              otherVehicles,
              vehicle.id
            );
            if (altCheck.valid) {
              nextX = alt.x;
              nextY = alt.y;
              nextHeading = alt.h;
              nextSpeed *= alt.speedScale;
              recovered = true;
              break;
            }
          }
        }

        if (!recovered) {
          // Allow full or half-angle rotation in place when already on surface (if no collision)
          const rotCheck = validateVehiclePlacement(
            vehicle.x,
            vehicle.y,
            nextHeading,
            def,
            tiles,
            otherVehicles,
            vehicle.id
          );
          if (!rotCheck.valid) {
            const halfHeading = normalizeAngle(vehicle.heading + shortestAngleDiff(vehicle.heading, nextHeading) * 0.5);
            const halfRotCheck = validateVehiclePlacement(
              vehicle.x,
              vehicle.y,
              halfHeading,
              def,
              tiles,
              otherVehicles,
              vehicle.id
            );
            nextHeading = halfRotCheck.valid ? halfHeading : vehicle.heading;
          }
          nextSpeed = 0;
          blockedBy = check.reason;
          collidingVehicleIds = check.collidingVehicleIds;
        }
      }
    }
  }

  // Cross-path / side-swipe anti-deadlock recovery inside roundabouts and intersections:
  // if two stopped vehicles are pinned at an angle (not a straight same-lane queue), the lower-priority
  // vehicle gently backs up / nudges clear so traffic never permanently freezes.
  const activeBlockerIds = collidingVehicleIds.length > 0 ? collidingVehicleIds : probeBlockerIds;
  if (
    hasAuto &&
    !guidance?.shouldStop &&
    blockedBy === 'vehicle_collision' &&
    activeBlockerIds.length > 0
  ) {
    const stuckCount = vehicleStuckFrames.get(vehicle.id) ?? 0;
    const here = sampleSurfaceAtPoint(vehicle.x, vehicle.y, tiles);
    if (
      (here.kind === 'roundabout' || here.kind === 'intersection' || here.kind === 'curve') &&
      stuckCount >= 10
    ) {
      const blocker = otherVehicles.find((o) => activeBlockerIds.includes(o.id));
      if (blocker && Math.abs(blocker.speed) < 6) {
        const myFwd = headingToForward(nextHeading);
        const bFwd = headingToForward(blocker.heading);
        const alignDot = myFwd.x * bFwd.x + myFwd.y * bFwd.y;
        const crossAngle = alignDot < 0.7;
        // Deterministic tie-breaker: shorter or higher-ID vehicle yields/backs slightly so both don't oscillate
        const bDef = getVehicleDefinition(blocker.typeId);
        const shouldYield =
          crossAngle &&
          (def.length < bDef.length || (def.length === bDef.length && vehicle.id > blocker.id));
        if (shouldYield) {
          const backOpts = [
            { x: vehicle.x - myFwd.x * 3.5, y: vehicle.y - myFwd.y * 3.5, h: nextHeading },
            { x: vehicle.x - myFwd.x * 6, y: vehicle.y - myFwd.y * 6, h: nextHeading },
          ];
          for (const opt of backOpts) {
            if (validateVehiclePlacement(opt.x, opt.y, opt.h, def, tiles, otherVehicles, vehicle.id).valid) {
              nextX = opt.x;
              nextY = opt.y;
              nextSpeed = 0;
              break;
            }
          }
        }
      }
    }
  }

  // Update consecutive stalled frame counter and drive intelligent multi-phase unstuck state machine
  const movedDist = Math.hypot(nextX - vehicle.x, nextY - vehicle.y);
  const blockedByStoppedVehicle =
    blockedBy === 'vehicle_collision' &&
    activeBlockerIds.some((id) => {
      const other = otherVehicles.find((o) => o.id === id);
      return other && Math.abs(other.speed) < 8;
    });

  if (activeUnstuck && hasAuto) {
    activeUnstuck.framesInPhase++;
    const escapedDist = Math.hypot(nextX - activeUnstuck.anchorX, nextY - activeUnstuck.anchorY);
    const isForwardPhase =
      activeUnstuck.phase === 'forward_right' || activeUnstuck.phase === 'forward_left';
    const isBlockedNow = blockedBy !== undefined || movedDist < 0.25 || unstuckEscapeApplied;

    if (isForwardPhase && !isBlockedNow && nextSpeed > 10) {
      activeUnstuck.clearForwardFrames++;
      if (escapedDist > 28 && activeUnstuck.clearForwardFrames >= 4) {
        // Successfully escaped past the trap and moving forward cleanly!
        vehicleUnstuckStates.delete(vehicle.id);
        vehicleStuckFrames.delete(vehicle.id);
      }
    } else {
      activeUnstuck.clearForwardFrames = 0;
    }

    if (vehicleUnstuckStates.has(vehicle.id)) {
      activeUnstuck.blockedInPhase = isBlockedNow ? activeUnstuck.blockedInPhase + 1 : 0;
      const maxFrames = isForwardPhase ? 16 : 13;
      if (
        unstuckEscapeApplied ||
        activeUnstuck.blockedInPhase >= 4 ||
        activeUnstuck.framesInPhase >= maxFrames
      ) {
        const next = nextUnstuckPhase(activeUnstuck.phase);
        activeUnstuck.phase = next.phase;
        activeUnstuck.framesInPhase = 0;
        activeUnstuck.blockedInPhase = 0;
        activeUnstuck.clearForwardFrames = 0;
        if (next.nextCycle) activeUnstuck.cycles++;
      }
    }
  } else if (hasAuto && !guidance?.shouldStop && effectiveTargetSpeed > 5 && movedDist < 0.35) {
    const isBoundaryStuck = blockedBy === 'off_road' || blockedBy === 'median' || blockedBy === undefined;
    if (isBoundaryStuck || blockedByStoppedVehicle) {
      const count = (vehicleStuckFrames.get(vehicle.id) ?? 0) + 1;
      vehicleStuckFrames.set(vehicle.id, count);
      const here = sampleSurfaceAtPoint(nextX, nextY, tiles);
      const inComplexZone = here.kind === 'roundabout' || here.kind === 'intersection' || here.kind === 'curve';
      const triggerAt = isBoundaryStuck ? 6 : inComplexZone ? 14 : 22;
      if (count >= triggerAt) {
        vehicleUnstuckStates.set(vehicle.id, {
          phase: 'reverse_left',
          framesInPhase: 0,
          blockedInPhase: 0,
          clearForwardFrames: 0,
          cycles: 0,
          anchorX: nextX,
          anchorY: nextY,
        });
      }
    }
  } else {
    vehicleStuckFrames.delete(vehicle.id);
  }

  const finalSurface = sampleSurfaceAtPoint(nextX, nextY, tiles);
  const wrongWay = isWrongWayOnSurface(finalSurface, nextHeading);

  return {
    vehicle: {
      ...vehicle,
      x: nextX,
      y: nextY,
      heading: nextHeading,
      speed: nextSpeed,
    },
    feedback: {
      onSurface: finalSurface.onSurface,
      surfaceKind: finalSurface.kind,
      wrongWay,
      blockedBy,
      collidingVehicleIds,
      braking:
        !!input.handbrake ||
        (input.brake > 0 && vehicle.speed > 4) ||
        (blockedBy !== undefined && Math.abs(vehicle.speed) > 1),
    },
  };
}

/**
 * Find the best valid, non-overlapping spawn position on road or parking tiles.
 * Prioritizes the requested position (if supplied) and otherwise searches placed tiles.
 */
export function findBestSpawnPose(
  tiles: PlacedTile[],
  def: VehicleDefinition,
  existingVehicles: PlacedVehicle[],
  preferred?: { x: number; y: number }
): { x: number; y: number; heading: number } | null {
  if (tiles.length === 0) return null;

  if (preferred) {
    const heading = getSuggestedHeading(preferred.x, preferred.y, tiles);
    const check = validateVehiclePlacement(preferred.x, preferred.y, heading, def, tiles, existingVehicles);
    if (check.valid) {
      return { x: preferred.x, y: preferred.y, heading };
    }
  }

  // Try parking bays first, then straights, curves, intersections, roundabouts
  const priorityOrder = (typeId: string) => {
    if (typeId === 'parking_bay') return 0;
    if (typeId === 'straight' || typeId.startsWith('straight')) return 1;
    if (typeId === 'curve_standard') return 2;
    if (typeId.startsWith('junction')) return 3;
    return 4;
  };

  const sorted = [...tiles].sort((a, b) => priorityOrder(a.typeId) - priorityOrder(b.typeId));
  for (const tile of sorted) {
    const candidatePoints: Array<{ x: number; y: number }> = [];
    const baseX = tile.gridX * C;
    const baseY = tile.gridY * C;
    const laneDist = getLaneOffsetDistance(tile);

    const toWorld = (lx: number, ly: number) => {
      const rot = ((tile.rotation % 360) + 360) % 360;
      if (rot === 90) return { x: baseX + (C - ly), y: baseY + lx };
      if (rot === 180) return { x: baseX + (C - lx), y: baseY + (C - ly) };
      if (rot === 270) return { x: baseX + ly, y: baseY + (C - lx) };
      return { x: baseX + lx, y: baseY + ly };
    };

    if (tile.typeId === 'roundabout_standard') {
      const center = C * 1.5;
      // Outer right-hand lane first (r=162), then inner lane (r=122)
      for (const r of [162, 122]) {
        candidatePoints.push(
          { x: baseX + center + r, y: baseY + center },
          { x: baseX + center, y: baseY + center - r },
          { x: baseX + center - r, y: baseY + center },
          { x: baseX + center, y: baseY + center + r }
        );
      }
    } else if (tile.typeId === 'parking_bay') {
      candidatePoints.push(
        { x: baseX + 40, y: baseY + 52 },
        { x: baseX + 80, y: baseY + 52 },
        { x: baseX + 120, y: baseY + 52 },
        { x: baseX + 80, y: baseY + 110 }
      );
    } else if (tile.typeId === 'straight' || tile.typeId.startsWith('straight')) {
      const { centerX } = evaluateStraightBezierAtY(HALF, tile.bezierOffset ?? 0);
      // Right lane forward first, then left lane (never dead-center on dashed line)
      candidatePoints.push(toWorld(centerX + laneDist, HALF), toWorld(centerX - laneDist, HALF));
    } else if (tile.typeId === 'curve_standard') {
      const rOuter = HALF + laneDist;
      const rInner = HALF - laneDist;
      candidatePoints.push(
        toWorld(C - rOuter * Math.SQRT1_2, rOuter * Math.SQRT1_2),
        toWorld(C - rInner * Math.SQRT1_2, rInner * Math.SQRT1_2)
      );
    } else {
      candidatePoints.push({ x: baseX + HALF + laneDist, y: baseY + HALF });
    }

    for (const pt of candidatePoints) {
      const heading = getSuggestedHeading(pt.x, pt.y, tiles);
      const check = validateVehiclePlacement(pt.x, pt.y, heading, def, tiles, existingVehicles);
      if (check.valid) {
        return { x: pt.x, y: pt.y, heading };
      }
    }
  }

  return null;
}
