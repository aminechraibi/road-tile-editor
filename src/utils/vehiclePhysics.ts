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
import {
  buildLaneGraph,
  findBestLaneForVehicle,
  LaneEdge,
  LaneGraph,
  sampleLaneAtS,
} from './laneGraph';
import {
  clearTrafficControllerCache,
  computeIdmSpeedLimit,
  evaluateConflictZoneYield,
  evaluateDeadlockBreaker,
  getActiveVehicleLaneId,
  setActiveVehicleLaneId,
} from './trafficController';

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
  /** True when a vehicle is facing wrong-way inside a roundabout and should actively reverse/turn to CCW. */
  wrongWayRecover?: boolean;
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
/** Cached arc-length LaneGraphs keyed by laneSide + road layout signature. */
const laneGraphCache = new Map<string, LaneGraph>();
/** Consecutive stalled/jammed frames per vehicle for the batch car-by-car jam cluster resolver. */
const jamStuckFrames = new Map<string, number>();

function getCachedLaneGraph(
  tiles: PlacedTile[],
  ports: CalculatedPort[],
  laneSide: 'right' | 'left'
): LaneGraph {
  const sig = `${laneSide}::${tiles
    .map(
      (t) =>
        `${t.id}:${t.typeId}:${t.gridX}:${t.gridY}:${t.rotation}:${t.laneMode ?? 's'}:${t.middleLineType ?? 'd'}:${t.bezierOffset ?? 0}:${t.isNarrow ? 1 : 0}:${t.startBlocked ? 1 : 0}${t.endBlocked ? 1 : 0}${t.port3Blocked ? 1 : 0}${t.port4Blocked ? 1 : 0}`
    )
    .join('|')}`;
  const existing = laneGraphCache.get(sig);
  if (existing) return existing;
  const built = buildLaneGraph(tiles, ports, laneSide);
  if (laneGraphCache.size >= 4) {
    laneGraphCache.clear();
  }
  laneGraphCache.set(sig, built);
  return built;
}

/** Clears cached random junction/roundabout choices, overtaking state, stuck counters, unstuck state, and traffic controller state. */
export function clearVehicleNavCache(vehicleId?: string): void {
  if (vehicleId) {
    vehicleNavDecisions.delete(vehicleId);
    vehicleOvertakeStates.delete(vehicleId);
    vehicleStuckFrames.delete(vehicleId);
    vehicleUnstuckStates.delete(vehicleId);
    jamStuckFrames.delete(vehicleId);
    clearTrafficControllerCache(vehicleId);
  } else {
    vehicleNavDecisions.clear();
    vehicleOvertakeStates.clear();
    vehicleStuckFrames.clear();
    vehicleUnstuckStates.clear();
    jamStuckFrames.clear();
    laneGraphCache.clear();
    clearTrafficControllerCache();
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
  otherVehicles: PlacedVehicle[],
  localX?: number,
  localY?: number
): boolean {
  const isStraight = tile.typeId === 'straight' || tile.typeId.startsWith('straight');
  const isCurve = tile.typeId === 'curve_standard';
  const isRoundabout = tile.typeId === 'roundabout_standard';
  const hasDividedMedian = tile.hasMiddleLine !== false && tile.middleLineType === 'divided';

  const rbCenter = C * 1.5;
  const rbRx = (localX ?? rbCenter) - rbCenter;
  const rbRy = (localY ?? rbCenter) - rbCenter;
  const rbR = isRoundabout ? Math.hypot(rbRx, rbRy) || 1 : Infinity;
  const inRoundaboutRing = isRoundabout && rbR <= 185;

  // Disallow overtaking/bypassing on narrow roads, divided medians, or roundabout entry/exit legs.
  // Allow initiating on straights, curves (for stopped/stuck obstacles), and inside the wide 85px
  // roundabout ring (using the empty inner/left lane r=122..126 to bypass stopped outer-lane jams).
  // Also disallow initiating an overtake/bypass right before a roundabout entry so trailing cars
  // never drive head-on into the roundabout's outbound exit lane (like the red car in image_6d2bf5d0).
  const existing = vehicleOvertakeStates.get(vehicle.id);
  const canStayHere =
    existing?.active && !isNarrow && !hasDividedMedian && (isStraight || isCurve || inRoundaboutRing);
  if (
    vehicle.driveMode !== 'auto' ||
    !vehicle.isRunning ||
    vehicle.laneSide !== 'right' ||
    otherVehicles.length === 0 ||
    isNarrow ||
    hasDividedMedian ||
    (!isStraight && !isCurve && !inRoundaboutRing && !canStayHere)
  ) {
    vehicleOvertakeStates.delete(vehicle.id);
    return false;
  }

  // Inside the roundabout circulating ring: bypass stopped/stuck outer-lane vehicles via the left (inner) lane
  if (inRoundaboutRing) {
    const worldCx = tile.gridX * C + rbCenter;
    const worldCy = tile.gridY * C + rbCenter;
    const myTheta = Math.atan2(vehicle.y - worldCy, vehicle.x - worldCx);
    const innerLaneR = def.length >= 65 ? 126 : 122;
    const ccwLocal = { x: rbRy / rbR, y: -rbRx / rbR };
    const ccwWorld = rotateLocalVector(ccwLocal.x, ccwLocal.y, tile.rotation);
    const ccwHeading = normalizeAngle((Math.atan2(ccwWorld.x, -ccwWorld.y) * 180) / Math.PI);
    const radUnit = rotateLocalVector(rbRx / rbR, rbRy / rbR, tile.rotation);

    const getCcwArc = (o: PlacedVehicle): number => {
      const oTheta = Math.atan2(o.y - worldCy, o.x - worldCx);
      let dTheta = myTheta - oTheta; // SVG Y-down: CCW decreases angle
      while (dTheta > Math.PI) dTheta -= Math.PI * 2;
      while (dTheta < -Math.PI) dTheta += Math.PI * 2;
      return dTheta * rbR;
    };
    const getRadius = (o: PlacedVehicle): number => Math.hypot(o.x - worldCx, o.y - worldCy);

    if (existing?.active) {
      const target = otherVehicles.find((o) => o.id === existing.targetVehicleId);
      if (!target) {
        vehicleOvertakeStates.delete(vehicle.id);
        return false;
      }
      // Abort only if another vehicle directly blocks the inner lane ahead of us
      const innerBlocked = otherVehicles.some((o) => {
        if (o.id === target.id) return false;
        const oR = getRadius(o);
        if (oR >= 138) return false;
        const oDef = getVehicleDefinition(o.typeId);
        const oArc = getCcwArc(o);
        return oArc > 4 && oArc < def.length * 0.55 + oDef.length * 0.5 + 22;
      });
      if (innerBlocked) {
        vehicleOvertakeStates.delete(vehicle.id);
        return false;
      }

      const targetDef = getVehicleDefinition(target.typeId);
      const tArc = getCcwArc(target);
      if (tArc < -(def.length * 0.5 + targetDef.length * 0.5 + 14)) {
        // Stay inside inner lane if another stopped outer-lane blocker sits right ahead or outer lane is occupied
        const outerOccupiedOrJammed = otherVehicles.some((o) => {
          const oR = getRadius(o);
          if (oR <= 134 || oR > 198) return false;
          const oDef = getVehicleDefinition(o.typeId);
          const oArc = getCcwArc(o);
          const overlapSide = Math.abs(oArc) < def.length * 0.5 + oDef.length * 0.5 + 18;
          const stoppedAhead =
            (Math.abs(o.speed) < 12 || isVehicleStuck(o.id)) &&
            oArc > -8 &&
            oArc < def.length + oDef.length + 55;
          return overlapSide || stoppedAhead;
        });
        if (!outerOccupiedOrJammed) {
          vehicleOvertakeStates.delete(vehicle.id);
          return false;
        }
      }
      return true;
    }

    if (effectiveTargetSpeed < 15) return false;

    // Straighten along the CCW ring first before starting a left-lane bypass
    const curFwd = headingToForward(vehicle.heading);
    if (curFwd.x * ccwWorld.x + curFwd.y * ccwWorld.y < 0.7) return false;

    // Scan ahead along the CCW ring for a stopped, stuck, or creeping outer-lane obstacle
    let front: PlacedVehicle | null = null;
    let frontArc = Infinity;
    for (const o of otherVehicles) {
      const oR = getRadius(o);
      if (oR <= 130 || oR > 198) continue;
      const oStoppedOrStuck = Math.abs(o.speed) < 12 || isVehicleStuck(o.id);
      if (!oStoppedOrStuck) continue;
      const oDef = getVehicleDefinition(o.typeId);
      const oArc = getCcwArc(o);
      const maxDetect = def.length + oDef.length + 145;
      if (oArc >= def.length * 0.45 && oArc <= maxDetect) {
        if (oArc < frontArc) {
          front = o;
          frontArc = oArc;
        }
      }
    }
    if (!front) return false;

    const frontDef = getVehicleDefinition(front.typeId);
    const clearAheadArc = frontArc + frontDef.length * 0.6 + def.length * 0.6 + 40;
    const innerLaneOccupied = otherVehicles.some((o) => {
      if (o.id === front!.id) return false;
      const oR = getRadius(o);
      if (oR >= 140) return false;
      const oDef = getVehicleDefinition(o.typeId);
      const oArc = getCcwArc(o);
      return oArc > -(def.length * 0.6 + oDef.length * 0.5 + 12) && oArc < clearAheadArc;
    });
    if (innerLaneOccupied) return false;

    // Verify the inner ring lane spot alongside us is valid asphalt and clear of collisions
    const innerX = worldCx + radUnit.x * innerLaneR;
    const innerY = worldCy + radUnit.y * innerLaneR;
    const innerSurface = sampleSurfaceAtPoint(innerX, innerY, tiles);
    if (!innerSurface.onSurface || innerSurface.isDividedMedian) return false;
    if (!validateVehiclePlacement(innerX, innerY, ccwHeading, def, tiles, otherVehicles, vehicle.id).valid) {
      return false;
    }

    vehicleOvertakeStates.set(vehicle.id, {
      targetVehicleId: front.id,
      active: true,
      isBypass: true,
    });
    return true;
  }

  // Abort/skip overtaking when approaching a roundabout entry within 115px ahead along travel direction
  const fwdCheck = headingToForward(vehicle.heading);
  const probeAheadRb = sampleSurfaceAtPoint(
    vehicle.x + fwdCheck.x * 115,
    vehicle.y + fwdCheck.y * 115,
    tiles
  );
  const probeNearRb = sampleSurfaceAtPoint(
    vehicle.x + fwdCheck.x * 55,
    vehicle.y + fwdCheck.y * 55,
    tiles
  );
  if (probeAheadRb.kind === 'roundabout' || probeNearRb.kind === 'roundabout') {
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
    otherVehicles,
    sample.localX,
    sample.localY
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
    const clampedRadialCorr = Math.max(-0.48, Math.min(0.48, radialError * 0.055));
    const corrLocal = { x: (rx / r) * clampedRadialCorr, y: (ry / r) * clampedRadialCorr };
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
    // left lane = inner ring (126px for long rigs to clear island curb, 122px for cars)
    const rLane = overtaking || vehicle.laneSide === 'left' ? (isLongRig ? 126 : 122) : isLongRig ? 152 : 158;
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

      // Roundabout entry yielding is managed centrally by trafficController.evaluateConflictZoneYield
      // (with pre-entry lookahead, anti-starvation override, and wait-graph deadlock breaking).
      if (isEntering) {
        const noseR = r - def.length * 0.5;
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
    const ccwHeading = normalizeAngle((Math.atan2(ccwWorld.x, -ccwWorld.y) * 180) / Math.PI);
    const radialErrorCcw = rLane - r;
    const ccwRecoveryVec =
      Math.abs(radialErrorCcw) > 1
        ? rotateLocalVector((rx / r) * Math.sign(radialErrorCcw), (ry / r) * Math.sign(radialErrorCcw), tile.rotation)
        : undefined;
    const inLegMouth = r > 162 && (Math.abs(rx) <= halfWidth + 4 || Math.abs(ry) <= halfWidth + 4);
    if (!inLegMouth && fwd.x * ccwWorld.x + fwd.y * ccwWorld.y < -0.45) {
      // NEVER permanently freeze inside a roundabout when facing wrong-way (e.g. after a pinch,
      // manual rotation, or prior jam)! Signal intelligent reverse/turn recovery toward CCW flow.
      return {
        desiredHeading: ccwHeading,
        shouldStop: false,
        wrongWayRecover: true,
        recoveryVec: ccwRecoveryVec,
        speedLimit: Math.min(turnSpeedCap, 48),
      };
    }

    // Pick a random valid exit (avoiding dead ends) and peel smoothly off the ring
    // ONLY once inside the exit leg's asphalt mouth so cars never clip the circular outer curb!
    // Slow long rigs smoothly as they approach their exit so they hug the outbound lane instead of
    // overshooting into the inbound lane.
    const chosenExit = !overtaking ? getOrChooseTileDecision(vehicle, tile, tiles, portsCache, rng) : null;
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
    // Clamp radial lane-change gain so switching between outer (158) and inner (122) lanes
    // glides gently (~20° diagonal) around the ring instead of turning perpendicular into the island!
    const clampedRadialCorr = Math.max(-0.38, Math.min(0.38, radialError * 0.045));
    const corrWorld = rotateLocalVector(
      (rx / r) * clampedRadialCorr,
      (ry / r) * clampedRadialCorr,
      tile.rotation
    );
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
  const here = sampleSurfaceAtPoint(vehicle.x, vehicle.y, tiles);
  const tightCurveZone = here.kind === 'roundabout' || here.kind === 'curve';
  const headingOffsets = tightCurveZone ? [0, 10, -10, 20, -20] : [0, 22, -22, 45, -45, 70, -70];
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

  // Lane Graph + Traffic Controller (IDM car-following + Keep-Clear pre-entry yield + wait-graph deadlock check)
  let currentLaneMatch: { lane: LaneEdge; s: number; dist: number } | null = null;
  let idmSpeedLimit: number | undefined;
  let idmLeaderId: string | null = null;
  let idmShouldHold = false;
  let isYieldHolding = false;
  let conflictBlockerIds: string[] = [];
  let isCycleBreaker = false;
  let activeLaneGraph: LaneGraph | null = null;

  if (hasAuto && !guidance?.shouldStop && !guidance?.shouldReverse && !guidance?.wrongWayRecover) {
    const surfaceNow = sampleSurfaceAtPoint(vehicle.x, vehicle.y, tiles);
    if (surfaceNow.tile) {
      activeLaneGraph = getCachedLaneGraph(tiles, activePorts, vehicle.laneSide);
      const currFwd = headingToForward(vehicle.heading);
      currentLaneMatch = findBestLaneForVehicle(
        activeLaneGraph,
        surfaceNow.tile.id,
        vehicle.x,
        vehicle.y,
        currFwd.x,
        currFwd.y,
        getActiveVehicleLaneId(vehicle.id)
      );
      if (currentLaneMatch) {
        setActiveVehicleLaneId(vehicle.id, currentLaneMatch.lane.id);

        const overtakeState = vehicleOvertakeStates.get(vehicle.id);
        const ignoreOvertakeId = overtakeState?.active ? overtakeState.targetVehicleId : undefined;
        const baseDesired = Math.min(effectiveMaxSpeed, guidance?.speedLimit ?? effectiveMaxSpeed, effectiveTargetSpeed);

        // Keep-Clear conflict-zone yield (roundabout pre-entry lookahead + junction box protection)
        const yieldRes = evaluateConflictZoneYield(
          activeLaneGraph,
          vehicle,
          def,
          currentLaneMatch.lane,
          currentLaneMatch.s,
          tiles,
          otherVehicles
        );
        if (yieldRes.mustYield) {
          isYieldHolding = true;
          conflictBlockerIds = yieldRes.blockerIds;
        }

        // Smooth IDM car-following along the current lane spline + planned successor chain
        if (otherVehicles.length > 0 && !isYieldHolding) {
          const idm = computeIdmSpeedLimit(
            activeLaneGraph,
            vehicle,
            def,
            currentLaneMatch.lane,
            currentLaneMatch.s,
            baseDesired,
            clampedDt,
            otherVehicles,
            undefined,
            ignoreOvertakeId
          );
          idmSpeedLimit = idm.speedLimit;
          idmLeaderId = idm.leaderId;
          idmShouldHold = idm.shouldHold;
        }

        // Check wait-graph deadlock cycle breaker for stalled vehicles in roundabouts, junctions, or curves
        const zoneId =
          currentLaneMatch.lane.zoneId ??
          (surfaceNow.kind === 'roundabout' || surfaceNow.kind === 'intersection' || surfaceNow.kind === 'curve'
            ? surfaceNow.tile.id
            : undefined);
        const stuckCount = vehicleStuckFrames.get(vehicle.id) ?? 0;
        const waitTargets =
          conflictBlockerIds.length > 0
            ? conflictBlockerIds
            : idmLeaderId
            ? [idmLeaderId]
            : [];
        if (zoneId && waitTargets.length > 0 && stuckCount >= 6) {
          const progress =
            currentLaneMatch.lane.totalLength > 1
              ? currentLaneMatch.s / currentLaneMatch.lane.totalLength
              : 0;
          const dl = evaluateDeadlockBreaker(
            vehicle.id,
            zoneId,
            waitTargets,
            stuckCount,
            progress,
            [...otherVehicles, vehicle]
          );
          if (dl.inDeadlock && dl.isCycleBreaker) {
            isCycleBreaker = true;
            isYieldHolding = false;
            idmShouldHold = false;
            idmSpeedLimit = Math.max(idmSpeedLimit ?? 0, Math.min(baseDesired, 58));
          }
        }
      }
    }
  }

  const activeUnstuck =
    hasAuto && !guidance?.shouldStop && !isYieldHolding ? vehicleUnstuckStates.get(vehicle.id) : undefined;
  if (guidance?.shouldStop || isYieldHolding) {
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

    const hereForUnstuck = sampleSurfaceAtPoint(vehicle.x, vehicle.y, tiles);
    const inRbUnstuck = hereForUnstuck.kind === 'roundabout';

    if (activeUnstuck.phase === 'reverse_left' || activeUnstuck.phase === 'reverse_right') {
      nextSpeed = moveTowards(nextSpeed, -revSpeed, def.acceleration * 1.2 * clampedDt);
      if (inRbUnstuck) {
        // Inside a roundabout, reverse while straightening toward CCW instead of spinning sideways into the island
        const diff = shortestAngleDiff(nextHeading, preferredHeading);
        const maxTurn = Math.max(def.turnRate * 0.9, 100) * clampedDt;
        nextHeading = normalizeAngle(nextHeading + Math.max(-maxTurn, Math.min(maxTurn, diff)));
      } else {
        const steerDir = activeUnstuck.phase === 'reverse_left' ? -1 : 1;
        nextHeading = normalizeAngle(nextHeading + steerDir * Math.max(def.turnRate * 0.85, 95) * clampedDt);
      }
    } else if (activeUnstuck.phase === 'forward_right' || activeUnstuck.phase === 'forward_left') {
      const steerSign = activeUnstuck.phase === 'forward_right' ? 1 : -1;
      nextSpeed = moveTowards(Math.max(nextSpeed, 0), creepFwdSpeed, def.acceleration * 1.1 * clampedDt);
      const candidateOffsets = inRbUnstuck
        ? [0, steerSign * 10, -steerSign * 10, steerSign * 18, -steerSign * 18]
        : [steerSign * 18, steerSign * 34, 0, -steerSign * 18, -steerSign * 34];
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
    if (guidance?.wrongWayRecover) {
      // Intelligent wrong-way roundabout recovery:
      // 1) Try clean 180° flip to CCW in place if footprint fits with zero overlap
      // 2) Otherwise, reverse smoothly backward into open asphalt while steering nose toward CCW
      // 3) Or rotate smoothly in place / creep forward along valid open arc toward CCW
      const revHeading = guidance.desiredHeading;
      const ccwCheck = validateVehiclePlacement(vehicle.x, vehicle.y, revHeading, def, tiles, otherVehicles, vehicle.id);
      if (ccwCheck.valid) {
        nextHeading = revHeading;
        nextSpeed = Math.min(effectiveMaxSpeed, Math.max(36, Math.min(52, vehicle.targetSpeed * 0.55)));
        vehicleNavDecisions.delete(vehicle.id);
        vehicleStuckFrames.delete(vehicle.id);
      } else {
        const diff = shortestAngleDiff(vehicle.heading, revHeading);
        const turnSign = diff >= 0 ? 1 : -1;
        const currFwd = headingToForward(vehicle.heading);
        const maxTurn = Math.max(def.turnRate * 1.15, 115) * clampedDt;
        const revSpeed = Math.min(44, def.maxReverseSpeed * 0.9);
        const backDist = Math.max(6, revSpeed * clampedDt * 2.5);

        // Try reversing backward while swinging rear around so nose aligns with CCW flow
        const steeredRevHeading = normalizeAngle(vehicle.heading + turnSign * maxTurn);
        const revBackX = vehicle.x - currFwd.x * backDist;
        const revBackY = vehicle.y - currFwd.y * backDist;
        const canReverseSteer = validateVehiclePlacement(revBackX, revBackY, steeredRevHeading, def, tiles, otherVehicles, vehicle.id).valid;
        const canReverseStraight = validateVehiclePlacement(revBackX, revBackY, vehicle.heading, def, tiles, otherVehicles, vehicle.id).valid;

        if (canReverseSteer) {
          nextSpeed = moveTowards(nextSpeed, -revSpeed, def.acceleration * 1.2 * clampedDt);
          nextHeading = steeredRevHeading;
        } else if (canReverseStraight) {
          nextSpeed = moveTowards(nextSpeed, -revSpeed, def.acceleration * 1.2 * clampedDt);
          nextHeading = vehicle.heading;
        } else {
          // Try rotating toward CCW in small increments (preferring whichever direction fits on the ring)
          const candTurn = [turnSign * maxTurn, -turnSign * maxTurn, turnSign * maxTurn * 0.5];
          let turned = false;
          for (const dtDeg of candTurn) {
            const ch = normalizeAngle(vehicle.heading + dtDeg);
            if (validateVehiclePlacement(vehicle.x, vehicle.y, ch, def, tiles, otherVehicles, vehicle.id).valid) {
              nextHeading = ch;
              nextSpeed = 0;
              turned = true;
              break;
            }
          }
          if (!turned) {
            // Check further escape pose toward CCW (back into open ring asphalt)
            const esc = computeBestEscapePose(vehicle, def, revHeading, tiles, otherVehicles);
            if (esc) {
              const finalEscSurface = sampleSurfaceAtPoint(esc.x, esc.y, tiles);
              return {
                vehicle: { ...vehicle, x: esc.x, y: esc.y, heading: esc.heading, speed: 18 },
                feedback: {
                  onSurface: finalEscSurface.onSurface,
                  surfaceKind: finalEscSurface.kind,
                  wrongWay: isWrongWayOnSurface(finalEscSurface, esc.heading),
                  blockedBy: undefined,
                  collidingVehicleIds: [],
                  braking: false,
                },
              };
            }
            nextSpeed = moveTowards(nextSpeed, -revSpeed * 0.65, def.acceleration * clampedDt);
          }
        }
      }
    } else if (guidance?.shouldReverse) {
      // Smooth dead-end U-turn: flip heading 180° (identical footprint!) and continue in return lane
      nextHeading = normalizeAngle(vehicle.heading + 180);
      const target = Math.min(effectiveMaxSpeed, Math.max(40, vehicle.targetSpeed * 0.65));
      nextSpeed = moveTowards(Math.max(nextSpeed * 0.5, 0), target, def.acceleration * clampedDt);
      vehicleNavDecisions.delete(vehicle.id);
    } else if (guidance?.shouldStop) {
      nextSpeed = moveTowards(nextSpeed, 0, def.brakeDeceleration * clampedDt);
      blockedBy = guidance.stopReason;
    } else if (isYieldHolding) {
      // Smooth Keep-Clear yield stop outside the conflict zone (no collision error outline!)
      nextSpeed = moveTowards(nextSpeed, 0, def.brakeDeceleration * 1.15 * clampedDt);
      if (guidance) {
        const diff = shortestAngleDiff(nextHeading, guidance.desiredHeading);
        const maxTurn = Math.max(def.turnRate * 1.15, 130) * clampedDt;
        const delta = Math.max(-maxTurn, Math.min(maxTurn, diff));
        nextHeading = normalizeAngle(nextHeading + delta);
      }
    } else {
      const target = Math.min(
        effectiveMaxSpeed,
        guidance?.speedLimit ?? effectiveMaxSpeed,
        idmSpeedLimit ?? effectiveMaxSpeed,
        Math.max(0, vehicle.targetSpeed)
      );
      if (idmShouldHold && !isCycleBreaker) {
        nextSpeed = moveTowards(nextSpeed, 0, def.brakeDeceleration * 1.25 * clampedDt);
      } else if (nextSpeed < target) {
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
  if (hasAuto && nextSpeed > 0 && otherVehicles.length > 0 && !guidance?.shouldStop && !isYieldHolding) {
    const probeHeading = guidance
      ? normalizeAngle(nextHeading + shortestAngleDiff(nextHeading, guidance.desiredHeading) * 0.45)
      : nextHeading;
    const probeFwd = headingToForward(probeHeading);
    const sensorLen = Math.min(20, def.length * 0.4);
    const sensorDef: VehicleDefinition = {
      ...def,
      length: sensorLen,
      width: Math.max(14, def.width - 8),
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
      !guidance?.wrongWayRecover &&
      vehicle.respectOneWay &&
      nextSpeed > 5 &&
      isWrongWayOnSurface(candidateSurface, nextHeading);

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

  // Deadlock cycle breaker: if a conflict-zone deadlock is confirmed and this vehicle is chosen
  // as the priority breaker, advance strictly forward along its lane spline so circular knots untangle
  // cleanly without sideways jackknifing or leaving the asphalt.
  const activeBlockerIds =
    collidingVehicleIds.length > 0
      ? collidingVehicleIds
      : probeBlockerIds.length > 0
      ? probeBlockerIds
      : conflictBlockerIds.length > 0
      ? conflictBlockerIds
      : idmLeaderId
      ? [idmLeaderId]
      : [];
  const movedBeforeBreaker = Math.hypot(nextX - vehicle.x, nextY - vehicle.y);
  if (hasAuto && !guidance?.shouldStop && movedBeforeBreaker < 0.35 && activeBlockerIds.length > 0) {
    const stuckCount = vehicleStuckFrames.get(vehicle.id) ?? 0;
    const here = sampleSurfaceAtPoint(vehicle.x, vehicle.y, tiles);
    if (
      (here.kind === 'roundabout' || here.kind === 'intersection' || here.kind === 'curve') &&
      stuckCount >= 10
    ) {
      if (isCycleBreaker && currentLaneMatch) {
        // Advance strictly along the spline to break the wait cycle cleanly
        const stepForwardDist = Math.max(4, Math.min(10, 48 * clampedDt * 2.2));
        const targetSample = sampleLaneAtS(
          currentLaneMatch.lane,
          Math.min(currentLaneMatch.lane.totalLength, currentLaneMatch.s + stepForwardDist)
        );
        const splineCheck = validateVehiclePlacement(
          targetSample.x,
          targetSample.y,
          targetSample.heading,
          def,
          tiles,
          otherVehicles,
          vehicle.id
        );
        if (splineCheck.valid) {
          nextX = targetSample.x;
          nextY = targetSample.y;
          nextHeading = targetSample.heading;
          nextSpeed = Math.max(nextSpeed, 36);
          blockedBy = undefined;
        }
      } else {
        // Intelligent backward-to-free-space retreat inside roundabouts/intersections:
        // if blocked ahead (e.g. head-on exiting tanker vs inbound car, or pinched wrong-way queue),
        // smoothly reverse straight back along open asphalt without jackknifing sideways so trapped
        // vehicles can clear out and free the route!
        const myFwd = headingToForward(nextHeading);
        const blocker = otherVehicles.find((o) => activeBlockerIds.includes(o.id));
        const bSpeed = blocker ? Math.abs(blocker.speed) : 0;
        const bFwd = blocker ? headingToForward(blocker.heading) : { x: 0, y: 0 };
        const alignDot = blocker ? myFwd.x * bFwd.x + myFwd.y * bFwd.y : 0;
        const isHeadOnOrCross = !blocker || alignDot < 0.7;
        const canBackOff =
          stuckCount >= 14 &&
          bSpeed < 10 &&
          (isHeadOnOrCross || stuckCount >= 26 || here.kind === 'roundabout');
        if (canBackOff) {
          const backOpts = [
            { x: vehicle.x - myFwd.x * 5, y: vehicle.y - myFwd.y * 5, h: nextHeading },
            { x: vehicle.x - myFwd.x * 3.5, y: vehicle.y - myFwd.y * 3.5, h: nextHeading },
            { x: vehicle.x - myFwd.x * 8, y: vehicle.y - myFwd.y * 8, h: nextHeading },
          ];
          let backed = false;
          for (const opt of backOpts) {
            if (validateVehiclePlacement(opt.x, opt.y, opt.h, def, tiles, otherVehicles, vehicle.id).valid) {
              nextX = opt.x;
              nextY = opt.y;
              nextSpeed = -24;
              blockedBy = undefined;
              backed = true;
              break;
            }
          }
          // If blocked both straight ahead AND straight behind inside a roundabout/curve,
          // find the nearest valid open-asphalt pose oriented toward the guidance heading
          if (!backed && stuckCount >= 30 && guidance?.desiredHeading !== undefined) {
            const esc = computeBestEscapePose(vehicle, def, guidance.desiredHeading, tiles, otherVehicles);
            if (esc) {
              nextX = esc.x;
              nextY = esc.y;
              nextHeading = esc.heading;
              nextSpeed = 16;
              blockedBy = undefined;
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
    const isBoundaryStuck = blockedBy === 'off_road' || blockedBy === 'median';
    const isOpenStoppedStall = blockedBy === undefined && !isYieldHolding && !idmShouldHold;
    const isIdmQueueHold = idmShouldHold && blockedBy === undefined;
    const here = sampleSurfaceAtPoint(nextX, nextY, tiles);
    const inConflictZone = here.kind === 'roundabout' || here.kind === 'intersection';

    // Track stall/wait frames for deadlock detection (including clean Keep-Clear yield waits & IDM queues)
    if (isBoundaryStuck || isOpenStoppedStall || blockedByStoppedVehicle || isIdmQueueHold || isYieldHolding) {
      const count = (vehicleStuckFrames.get(vehicle.id) ?? 0) + 1;
      vehicleStuckFrames.set(vehicle.id, count);

      // CRITICAL: Never enter sideways K-turn reverse-wiggling for vehicle queues inside roundabouts or
      // intersections (causes jackknifed multi-car knots like image_bb67ede0!). Keep sideways unstuck
      // strictly for curb/median pinches or truly blocked two-way straights/curves where bypass fails.
      const allowSidewaysUnstuck =
        isBoundaryStuck ||
        (isOpenStoppedStall && !inConflictZone) ||
        (!inConflictZone && (blockedByStoppedVehicle || isIdmQueueHold));
      const triggerAt = isBoundaryStuck || isOpenStoppedStall ? 6 : 20;
      if (allowSidewaysUnstuck && count >= triggerAt) {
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

/**
 * Helper to find the cleanest lane-aligned escape step (forward along lane, lane-change
 * between inner/outer roundabout ring, flip wrong-way to CCW, demi-tour onto inverse lane,
 * or slide apart overlaps).
 */
function findSequentialEscapePose(
  vehicle: PlacedVehicle,
  def: VehicleDefinition,
  tiles: PlacedTile[],
  otherVehicles: PlacedVehicle[],
  wrongWay: boolean,
  allowDemiTour: boolean = false
): {
  x: number;
  y: number;
  heading: number;
  speed: number;
  bypassTargetId?: string;
  isDemiTour?: boolean;
} | null {
  const here = sampleSurfaceAtPoint(vehicle.x, vehicle.y, tiles);
  if (!here.tile) return null;

  const currFwd = headingToForward(vehicle.heading);
  const candidates: Array<{
    x: number;
    y: number;
    h: number;
    speed: number;
    score: number;
    bypassTargetId?: string;
    isDemiTour?: boolean;
  }> = [];

  const isRoundabout = here.tile.typeId === 'roundabout_standard';
  let inRoundaboutRing = false;

  if (isRoundabout) {
    const center = C * 1.5;
    const worldCx = here.tile.gridX * C + center;
    const worldCy = here.tile.gridY * C + center;
    const lx = here.localX ?? center;
    const ly = here.localY ?? center;
    const rx = lx - center;
    const ry = ly - center;
    const r = Math.hypot(rx, ry) || 1;
    inRoundaboutRing = r <= 188;
    const ccwLocal = { x: ry / r, y: -rx / r };
    const ccwWorld = rotateLocalVector(ccwLocal.x, ccwLocal.y, here.tile.rotation);
    const ccwHeading = normalizeAngle((Math.atan2(ccwWorld.x, -ccwWorld.y) * 180) / Math.PI);
    const radUnit = rotateLocalVector(rx / r, ry / r, here.tile.rotation);
    const innerR = def.length >= 65 ? 126 : 122;

    // 1. If facing wrong-way OR twisted sideways (>50° off CCW) inside the ring, prioritize straightening to CCW
    const isTwistedInRing = currFwd.x * ccwWorld.x + currFwd.y * ccwWorld.y < 0.65;
    if ((wrongWay || isTwistedInRing) && inRoundaboutRing) {
      const targetRadii = def.length >= 65 ? [r, 152, 128] : [r, 156, 122];
      for (const tr of targetRadii) {
        for (const tangOff of [0, 8, -8, 18, -18, 28, -28]) {
          const cx = vehicle.x + radUnit.x * (tr - r) + ccwWorld.x * tangOff;
          const cy = vehicle.y + radUnit.y * (tr - r) + ccwWorld.y * tangOff;
          if (validateVehiclePlacement(cx, cy, ccwHeading, def, tiles, otherVehicles, vehicle.id).valid) {
            candidates.push({ x: cx, y: cy, h: ccwHeading, speed: 34, score: 120 - Math.abs(tangOff) });
          }
        }
      }
    }

    // 2. Lane change inside the wide 85px ring (prefer moving outer -> inner left lane to bypass jams!)
    if (inRoundaboutRing) {
      const myTheta = Math.atan2(vehicle.y - worldCy, vehicle.x - worldCx);
      let outerBlockerId: string | undefined;
      let outerBlockerArc = Infinity;
      if (r > 134) {
        for (const o of otherVehicles) {
          const oR = Math.hypot(o.x - worldCx, o.y - worldCy);
          if (oR <= 130 || oR > 198) continue;
          const oTheta = Math.atan2(o.y - worldCy, o.x - worldCx);
          let dTheta = myTheta - oTheta;
          while (dTheta > Math.PI) dTheta -= Math.PI * 2;
          while (dTheta < -Math.PI) dTheta += Math.PI * 2;
          const oArc = dTheta * r;
          if (oArc >= -10 && oArc <= 220 && oArc < outerBlockerArc) {
            outerBlockerArc = oArc;
            outerBlockerId = o.id;
          }
        }
      }

      const targetRadii = r > 136 ? [innerR, 154] : [156, innerR];
      for (const tr of targetRadii) {
        for (const tangOff of [10, 20, -10, -20, 0]) {
          const cx = worldCx + radUnit.x * tr + ccwWorld.x * tangOff;
          const cy = worldCy + radUnit.y * tr + ccwWorld.y * tangOff;
          if (validateVehiclePlacement(cx, cy, ccwHeading, def, tiles, otherVehicles, vehicle.id).valid) {
            const forwardBonus = tangOff > 0 ? 35 : tangOff === 0 ? 18 : 5;
            const bypassToInner = r > 136 && tr <= 130 && !!outerBlockerId;
            const innerBypassBonus = bypassToInner ? 28 : 0;
            candidates.push({
              x: cx,
              y: cy,
              h: ccwHeading,
              speed: tangOff >= 0 ? 36 : -20,
              score: 70 + forwardBonus + innerBypassBonus - Math.abs(tr - r) * 0.3,
              bypassTargetId: bypassToInner ? outerBlockerId : undefined,
            });
          }
        }
      }
    }
  }

  // 3. Generic forward or backward slide strictly along the vehicle's own heading (separates red-box overlaps!)
  for (const d of [8, -8, 14, -14, 22, -22]) {
    const cx = vehicle.x + currFwd.x * d;
    const cy = vehicle.y + currFwd.y * d;
    if (validateVehiclePlacement(cx, cy, vehicle.heading, def, tiles, otherVehicles, vehicle.id).valid) {
      candidates.push({
        x: cx,
        y: cy,
        h: vehicle.heading,
        speed: d >= 0 ? 28 : -24,
        score: (d > 0 ? 50 : 40) - Math.abs(d) * 0.6,
      });
    }
  }

  // 4. Demi-tour (180° U-turn) onto the inverse road lane when persistently blocked on a two-way
  // straight, curve, or roundabout entry/exit leg (never inside the one-way circulating ring,
  // never on one-way roads, and never across divided medians).
  const isDivided = here.tile.hasMiddleLine !== false && here.tile.middleLineType === 'divided';
  if (
    allowDemiTour &&
    vehicle.driveMode === 'auto' &&
    !inRoundaboutRing &&
    here.tile.laneMode !== 'one_way' &&
    !isDivided
  ) {
    const rightVec = getRightVector(currFwd.x, currFwd.y);
    const invHeading = normalizeAngle(vehicle.heading + 180);
    const invFwd = headingToForward(invHeading);
    const shift = getLaneOffsetDistance(here.tile) * 2;
    const demiSpots = [
      { x: vehicle.x - rightVec.x * shift + invFwd.x * 10, y: vehicle.y - rightVec.y * shift + invFwd.y * 10, bonus: 6 },
      { x: vehicle.x - rightVec.x * shift, y: vehicle.y - rightVec.y * shift, bonus: 4 },
      { x: vehicle.x - rightVec.x * shift - invFwd.x * 10, y: vehicle.y - rightVec.y * shift - invFwd.y * 10, bonus: 2 },
      { x: vehicle.x, y: vehicle.y, bonus: 0 },
    ];
    for (const spot of demiSpots) {
      const surf = sampleSurfaceAtPoint(spot.x, spot.y, tiles);
      if (
        !surf.onSurface ||
        !surf.tile ||
        surf.tile.laneMode === 'one_way' ||
        surf.isDividedMedian ||
        isWrongWayOnSurface(surf, invHeading)
      ) {
        continue;
      }
      if (validateVehiclePlacement(spot.x, spot.y, invHeading, def, tiles, otherVehicles, vehicle.id).valid) {
        candidates.push({
          x: spot.x,
          y: spot.y,
          h: invHeading,
          speed: 44,
          score: 56 + spot.bonus,
          isDemiTour: true,
        });
      }
    }
  }

  if (candidates.length === 0) return null;
  candidates.sort((a, b) => b.score - a.score);
  const best = candidates[0];
  return {
    x: best.x,
    y: best.y,
    heading: best.h,
    speed: best.speed,
    bypassTargetId: best.bypassTargetId,
    isDemiTour: best.isDemiTour,
  };
}

export interface StepAllVehiclesResult {
  vehicles: PlacedVehicle[];
  feedbackById: Record<string, VehicleRuntimeFeedback>;
  changed: boolean;
}

/**
 * Advances all vehicles by `dt` seconds and then runs a global **car-by-car jam cluster resolver**:
 * whenever 2+ auto-drive vehicles stall or overlap in the same cluster, it frees one lead vehicle
 * at a time (wrong-way first, then overlapping red-box cars, then front-most cars via forward/lane-change/reverse)
 * while briefly holding the rest of the cluster steady so they stop pushing into each other.
 */
export function stepAllVehicles(
  vehicles: PlacedVehicle[],
  dt: number,
  getInputForVehicle: (vehicle: PlacedVehicle) => VehicleControlInput,
  tiles: PlacedTile[],
  portsCache?: CalculatedPort[],
  rng: () => number = Math.random
): StepAllVehiclesResult {
  const activePorts = portsCache ?? analyzePortConnections(tiles);
  const working = vehicles.map((v) => ({ ...v }));
  const feedbackById: Record<string, VehicleRuntimeFeedback> = {};
  let changed = false;

  for (let i = 0; i < working.length; i++) {
    const v = working[i];
    const others = working.filter((_, idx) => idx !== i);
    const result = stepVehicle(v, dt, getInputForVehicle(v), tiles, others, activePorts, rng);
    if (
      Math.abs(result.vehicle.x - v.x) > 0.001 ||
      Math.abs(result.vehicle.y - v.y) > 0.001 ||
      Math.abs(result.vehicle.heading - v.heading) > 0.01 ||
      Math.abs(result.vehicle.speed - v.speed) > 0.01
    ) {
      changed = true;
    }
    working[i] = result.vehicle;
    feedbackById[v.id] = result.feedback;
  }

  // Update per-vehicle jam stall counters
  const jammedIds = new Set<string>();
  for (let i = 0; i < working.length; i++) {
    const prev = vehicles[i];
    const curr = working[i];
    const fb = feedbackById[curr.id];
    const isAutoRunning = curr.driveMode === 'auto' && curr.isRunning && curr.targetSpeed > 5;
    if (!isAutoRunning) {
      jamStuckFrames.delete(curr.id);
      continue;
    }
    const moved = Math.hypot(curr.x - prev.x, curr.y - prev.y);
    const isTrouble =
      moved < 0.25 || fb.wrongWay || fb.collidingVehicleIds.length > 0 || fb.blockedBy === 'vehicle_collision';
    if (isTrouble) {
      const nextCount = (jamStuckFrames.get(curr.id) ?? 0) + 1;
      jamStuckFrames.set(curr.id, nextCount);
      if (nextCount >= 14 || fb.collidingVehicleIds.length > 0 || fb.wrongWay) {
        jammedIds.add(curr.id);
      }
    } else {
      jamStuckFrames.delete(curr.id);
    }
  }

  // Build connected jam clusters (vehicles within 140px or directly colliding)
  const visited = new Set<string>();
  for (const seedId of jammedIds) {
    if (visited.has(seedId)) continue;
    const clusterIds: string[] = [];
    const queue = [seedId];
    visited.add(seedId);

    while (queue.length > 0) {
      const id = queue.shift()!;
      clusterIds.push(id);
      const vA = working.find((v) => v.id === id)!;
      const fbA = feedbackById[id];
      for (const otherId of jammedIds) {
        if (visited.has(otherId)) continue;
        const vB = working.find((v) => v.id === otherId)!;
        const dist = Math.hypot(vA.x - vB.x, vA.y - vB.y);
        if (dist <= 145 || fbA.collidingVehicleIds.includes(otherId)) {
          visited.add(otherId);
          queue.push(otherId);
        }
      }
    }

    // Only activate sequential car-by-car freeing when a cluster actually has a persistent jam or overlap
    const maxStuck = Math.max(...clusterIds.map((id) => jamStuckFrames.get(id) ?? 0));
    const hasOverlap = clusterIds.some((id) => feedbackById[id].collidingVehicleIds.length > 0);
    const hasWrongWay = clusterIds.some((id) => feedbackById[id].wrongWay);
    if (!hasOverlap && !hasWrongWay && maxStuck < 24) continue;
    if (clusterIds.length < 2 && !hasOverlap && !hasWrongWay && maxStuck < 34) continue;

    // Prioritize freeing ONE vehicle at a time:
    // 1) Wrong-way vehicle inside a roundabout (must flip/clear first!)
    // 2) Overlapping red-box vehicle (separate cleanly along lane!)
    // 3) Longest-stalled vehicle in the cluster
    const ordered = [...clusterIds].sort((a, b) => {
      const fbA = feedbackById[a];
      const fbB = feedbackById[b];
      if (fbA.wrongWay !== fbB.wrongWay) return fbA.wrongWay ? -1 : 1;
      const ovA = fbA.collidingVehicleIds.length > 0;
      const ovB = fbB.collidingVehicleIds.length > 0;
      if (ovA !== ovB) return ovA ? -1 : 1;
      return (jamStuckFrames.get(b) ?? 0) - (jamStuckFrames.get(a) ?? 0);
    });

    // Try to free the highest-priority car that actually has a valid escape move
    let freedId: string | null = null;
    for (const candidateId of ordered) {
      const idx = working.findIndex((v) => v.id === candidateId);
      if (idx === -1) continue;
      const cand = working[idx];
      const def = getVehicleDefinition(cand.typeId);
      const others = working.filter((_, i) => i !== idx);
      const allowDemiTour = (jamStuckFrames.get(candidateId) ?? 0) >= 24;
      const esc = findSequentialEscapePose(
        cand,
        def,
        tiles,
        others,
        feedbackById[candidateId].wrongWay,
        allowDemiTour
      );
      if (esc) {
        working[idx] = { ...cand, x: esc.x, y: esc.y, heading: esc.heading, speed: esc.speed };
        if (esc.bypassTargetId) {
          vehicleOvertakeStates.set(candidateId, {
            targetVehicleId: esc.bypassTargetId,
            active: true,
            isBypass: true,
          });
        } else if (esc.isDemiTour) {
          vehicleNavDecisions.delete(candidateId);
          vehicleOvertakeStates.delete(candidateId);
          vehicleStuckFrames.delete(candidateId);
        }
        const surf = sampleSurfaceAtPoint(esc.x, esc.y, tiles);
        feedbackById[candidateId] = {
          onSurface: surf.onSurface,
          surfaceKind: surf.kind,
          wrongWay: isWrongWayOnSurface(surf, esc.heading),
          blockedBy: undefined,
          collidingVehicleIds: [],
          braking: false,
        };
        jamStuckFrames.set(candidateId, 0);
        freedId = candidateId;
        changed = true;
        break;
      }
    }

    // Hold the other jammed vehicles in this cluster steady while the freed car clears out
    if (freedId && clusterIds.length >= 2) {
      for (const otherId of clusterIds) {
        if (otherId === freedId) continue;
        const idx = working.findIndex((v) => v.id === otherId);
        if (idx !== -1 && Math.abs(working[idx].speed) < 35) {
          working[idx] = { ...working[idx], speed: 0 };
        }
      }
    }
  }

  return { vehicles: working, feedbackById, changed };
}
