import { PlacedTile } from '../types/road';
import { PlacedVehicle, VehicleDefinition } from '../types/vehicle';
import { CELL_SIZE } from './constants';
import { LaneEdge, LaneGraph, projectPointOntoLane } from './laneGraph';
import { getVehicleDefinition } from './vehicleDefinitions';
import { headingToForward } from './vehicleCollision';

export interface IdmParams {
  /** Desired comfortable time headway (seconds). */
  timeHeadway: number;
  /** Minimum bumper-to-bumper standstill gap (px). */
  minGap: number;
  /** Maximum comfortable acceleration (px/s^2). */
  maxAccel: number;
  /** Comfortable deceleration (px/s^2). */
  comfortDecel: number;
  /** Acceleration exponent (standard IDM uses 4). */
  delta: number;
}

export const DEFAULT_IDM_PARAMS: IdmParams = {
  timeHeadway: 0.55,
  minGap: 18,
  maxAccel: 140,
  comfortDecel: 180,
  delta: 4,
};

export interface IdmEvaluation {
  /** Recommended longitudinal speed cap (px/s) for this step. */
  speedLimit: number;
  /** Closest leader vehicle ID ahead along our lane spline, if any. */
  leaderId: string | null;
  /** Bumper-to-bumper arc-length gap to the leader (px), Infinity if clear. */
  gap: number;
  /** True when IDM recommends braking hard / coming to a stop behind the leader. */
  shouldHold: boolean;
}

export interface ConflictYieldResult {
  /** True when the vehicle must yield/stop before entering the conflict zone. */
  mustYield: boolean;
  /** Vehicle(s) currently blocking the conflict zone or entry mouth. */
  blockerIds: string[];
  /** True when the vehicle waited past the anti-starvation threshold and gained override priority. */
  antiStarvationOverride: boolean;
  /** True when yielding at a roundabout entry from the preceding tile (long-rig lookahead). */
  isPreEntryYield: boolean;
}

export interface DeadlockResolution {
  /** True when this vehicle is part of a circular wait or prolonged stall inside a conflict zone. */
  inDeadlock: boolean;
  /** True when this specific vehicle is deterministically chosen as the cycle breaker. */
  isCycleBreaker: boolean;
  /** Vehicle IDs participating in the detected wait cycle. */
  cycleIds: string[];
}

interface WaitEdge {
  targetIds: string[];
  zoneId: string;
  waitFrames: number;
  progress: number;
}

/** Per-vehicle committed successor lane choice: `${vehicleId}` -> `{ fromLaneId, nextLaneId }`. */
const committedNextLanes = new Map<string, { fromLaneId: string; nextLaneId: string }>();
/** Per-vehicle current lane tracking. */
const activeVehicleLanes = new Map<string, string>();
/** Per-vehicle consecutive yield-wait frames (for anti-starvation override). */
const yieldWaitFrames = new Map<string, number>();
/** Directed wait-for graph for deadlock cycle detection. */
const waitGraph = new Map<string, WaitEdge>();

/**
 * Clears all transient traffic controller caches (committed lane choices, wait graph,
 * and yield starvation timers). Call alongside `clearVehicleNavCache`.
 */
export function clearTrafficControllerCache(vehicleId?: string): void {
  if (vehicleId) {
    committedNextLanes.delete(vehicleId);
    activeVehicleLanes.delete(vehicleId);
    yieldWaitFrames.delete(vehicleId);
    waitGraph.delete(vehicleId);
    for (const [vid, edge] of waitGraph.entries()) {
      if (edge.targetIds.includes(vehicleId)) {
        edge.targetIds = edge.targetIds.filter((id) => id !== vehicleId);
        if (edge.targetIds.length === 0) waitGraph.delete(vid);
      }
    }
  } else {
    committedNextLanes.clear();
    activeVehicleLanes.clear();
    yieldWaitFrames.clear();
    waitGraph.clear();
  }
}

export function getActiveVehicleLaneId(vehicleId: string): string | undefined {
  return activeVehicleLanes.get(vehicleId);
}

export function setActiveVehicleLaneId(vehicleId: string, laneId: string): void {
  activeVehicleLanes.set(vehicleId, laneId);
}

export function getCommittedNextLane(vehicleId: string, fromLaneId: string): string | undefined {
  const entry = committedNextLanes.get(vehicleId);
  return entry && entry.fromLaneId === fromLaneId ? entry.nextLaneId : undefined;
}

export function setCommittedNextLane(vehicleId: string, fromLaneId: string, nextLaneId: string): void {
  committedNextLanes.set(vehicleId, { fromLaneId, nextLaneId });
}

export function clearCommittedNextLane(vehicleId: string): void {
  committedNextLanes.delete(vehicleId);
}

export function getYieldWaitFrames(vehicleId: string): number {
  return yieldWaitFrames.get(vehicleId) ?? 0;
}

export function resetYieldWait(vehicleId: string): void {
  yieldWaitFrames.delete(vehicleId);
}

/**
 * Classic Intelligent Driver Model (IDM) longitudinal acceleration (px/s^2).
 */
export function computeIdmAcceleration(
  speed: number,
  desiredSpeed: number,
  leaderSpeed: number | null,
  bumperGap: number,
  params: IdmParams = DEFAULT_IDM_PARAMS
): number {
  const v = Math.max(0, speed);
  const v0 = Math.max(1, desiredSpeed);
  const freeTerm = 1 - Math.pow(v / v0, params.delta);

  if (leaderSpeed === null || !Number.isFinite(bumperGap)) {
    return params.maxAccel * freeTerm;
  }

  const deltaV = v - Math.max(0, leaderSpeed);
  const sStar =
    params.minGap +
    Math.max(
      0,
      v * params.timeHeadway + (v * deltaV) / (2 * Math.sqrt(params.maxAccel * params.comfortDecel))
    );
  const safeGap = Math.max(0.5, bumperGap);
  const interactTerm = Math.pow(sStar / safeGap, 2);
  const accel = params.maxAccel * (freeTerm - interactTerm);
  return Math.max(-params.comfortDecel * 2.2, Math.min(params.maxAccel, accel));
}

/**
 * Collects the ordered chain of lane edges starting from `startLane`, following
 * committed successor choices up to `maxLookAheadDist`.
 */
function collectForwardLaneChain(
  graph: LaneGraph,
  vehicleId: string,
  startLane: LaneEdge,
  maxLookAheadDist: number,
  currentS: number
): Array<{ lane: LaneEdge; baseS: number }> {
  const chain: Array<{ lane: LaneEdge; baseS: number }> = [{ lane: startLane, baseS: -currentS }];
  let accumS = startLane.totalLength - currentS;
  let curr = startLane;
  const visited = new Set<string>([startLane.id]);

  while (accumS < maxLookAheadDist && chain.length < 4) {
    const committed = getCommittedNextLane(vehicleId, curr.id);
    let nextId: string | undefined;
    if (committed && curr.successorIds.includes(committed)) {
      nextId = committed;
    } else if (curr.openSuccessorIds.length === 1) {
      nextId = curr.openSuccessorIds[0];
    } else if (curr.successorIds.length === 1) {
      nextId = curr.successorIds[0];
    } else {
      break;
    }
    if (!nextId || visited.has(nextId)) break;
    const nextLane = graph.lanes.get(nextId);
    if (!nextLane) break;
    visited.add(nextId);
    chain.push({ lane: nextLane, baseS: accumS });
    accumS += nextLane.totalLength;
    curr = nextLane;
  }
  return chain;
}

/**
 * Computes IDM car-following speed limit along the current lane spline + planned
 * successor chain so vehicles smoothly queue without bumping or jackknifing.
 */
export function computeIdmSpeedLimit(
  graph: LaneGraph,
  vehicle: PlacedVehicle,
  def: VehicleDefinition,
  currentLane: LaneEdge,
  currentS: number,
  desiredSpeed: number,
  dt: number,
  otherVehicles: PlacedVehicle[],
  params: IdmParams = DEFAULT_IDM_PARAMS,
  ignoreVehicleId?: string
): IdmEvaluation {
  if (otherVehicles.length === 0 || desiredSpeed <= 1) {
    return { speedLimit: desiredSpeed, leaderId: null, gap: Infinity, shouldHold: false };
  }

  const maxLook = Math.max(130, def.length + desiredSpeed * params.timeHeadway + 80);
  const chain = collectForwardLaneChain(graph, vehicle.id, currentLane, maxLook, currentS);
  const myFwd = headingToForward(vehicle.heading);

  let bestGap = Infinity;
  let leaderId: string | null = null;
  let leaderSpeed: number | null = null;

  for (const other of otherVehicles) {
    if (other.id === ignoreVehicleId) continue;
    const oDef = getVehicleDefinition(other.typeId);
    // Quick bounding distance reject before spline projection
    const rawDist = Math.hypot(other.x - vehicle.x, other.y - vehicle.y);
    if (rawDist > maxLook + oDef.length * 0.6 + def.length * 0.6) continue;

    // Project onto the closest segment of our planned lane chain
    for (const seg of chain) {
      const proj = projectPointOntoLane(seg.lane, other.x, other.y);
      const lateralLimit = Math.max(24, (def.width + oDef.width) * 0.5 + 8);
      if (proj.dist > lateralLimit) continue;

      const sAlong = seg.baseS + proj.s;
      if (sAlong <= 4) continue; // Behind or beside us

      // Ensure the other vehicle is actually traveling roughly along our lane (or stopped blocking it)
      const oFwd = headingToForward(other.heading);
      const laneAlign = proj.tx * oFwd.x + proj.ty * oFwd.y;
      const isStopped = Math.abs(other.speed) < 8;
      if (!isStopped && laneAlign < 0.25) continue;
      // Ignore opposing cars on a two-way straight or curve unless directly straddling our centerline
      if ((seg.lane.kind === 'straight' || seg.lane.kind === 'curve') && laneAlign < -0.3 && proj.dist > def.width * 0.55) continue;

      const centerToCenter = sAlong;
      const bumperGap = centerToCenter - (def.length * 0.5 + oDef.length * 0.5);
      // Guard against side-by-side overlap in an adjacent ring/curve lane
      const myAlongCheck = (other.x - vehicle.x) * myFwd.x + (other.y - vehicle.y) * myFwd.y;
      if (myAlongCheck < -def.length * 0.2 && seg.lane.kind === currentLane.kind) continue;

      if (bumperGap < bestGap) {
        bestGap = bumperGap;
        leaderId = other.id;
        leaderSpeed = isStopped ? 0 : Math.max(0, other.speed * Math.max(0, laneAlign));
      }
      break;
    }
  }

  if (leaderId === null) {
    return { speedLimit: desiredSpeed, leaderId: null, gap: Infinity, shouldHold: false };
  }

  const effectiveParams: IdmParams = {
    ...params,
    minGap: def.length >= 65 ? 20 : 14,
  };
  const accel = computeIdmAcceleration(vehicle.speed, desiredSpeed, leaderSpeed, bestGap, effectiveParams);
  const nextTarget = Math.max(0, Math.min(desiredSpeed, Math.max(0, vehicle.speed) + accel * Math.max(dt, 0.016) * 2.2));
  const shouldHold = bestGap < effectiveParams.minGap * 0.65 && (leaderSpeed ?? 0) < 6;
  return {
    speedLimit: shouldHold ? 0 : nextTarget,
    leaderId,
    gap: bestGap,
    shouldHold,
  };
}

/**
 * Checks whether a roundabout tile has approaching CCW circulating traffic or a blocked
 * entry mouth near `entryPortWorld` / `entryAngle`.
 */
function findRoundaboutConflictBlockers(
  rbTile: PlacedTile,
  entryAngle: number,
  otherVehicles: PlacedVehicle[],
  excludeVehicleId: string,
  longRigEntry: boolean
): string[] {
  const rbCx = rbTile.gridX * CELL_SIZE + CELL_SIZE * 1.5;
  const rbCy = rbTile.gridY * CELL_SIZE + CELL_SIZE * 1.5;
  const blockers: string[] = [];

  for (const o of otherVehicles) {
    if (o.id === excludeVehicleId) continue;
    const oRelX = o.x - rbCx;
    const oRelY = o.y - rbCy;
    const oR = Math.hypot(oRelX, oRelY);
    if (oR < 92 || oR > 206) continue;

    const oDef = getVehicleDefinition(o.typeId);
    const oAng = Math.atan2(oRelY, oRelX);
    // In SVG Y-down coordinates, CCW decreases angle -> upstream approaching vehicles have diff > 0
    let diff = oAng - entryAngle;
    while (diff > Math.PI) diff -= Math.PI * 2;
    while (diff < -Math.PI) diff += Math.PI * 2;

    const isLongOther = oDef.length >= 65;
    const minDiff = isLongOther ? -0.52 : -0.34;
    const maxDiff = longRigEntry ? (isLongOther ? 1.58 : 1.22) : isLongOther ? 1.45 : 1.08;
    if (diff < minDiff || diff > maxDiff) continue;

    // Moving circulating traffic anywhere in the window OR any vehicle stopped near the entry mouth
    const oSpeed = Math.abs(o.speed);
    if (oSpeed > 4 || Math.abs(diff) < 0.85) {
      blockers.push(o.id);
    }
  }
  return blockers;
}

/**
 * Keep-Clear conflict-zone yield evaluation for roundabouts and intersections.
 * Crucially includes **pre-entry lookahead** from the lane preceding a `roundabout_entry`,
 * solving the tight `dr_sw -> dr_w` seam where long rigs only have ~5px inside the roundabout tile
 * before their nose crosses the yield line!
 */
export function evaluateConflictZoneYield(
  graph: LaneGraph,
  vehicle: PlacedVehicle,
  def: VehicleDefinition,
  currentLane: LaneEdge,
  currentS: number,
  tiles: PlacedTile[],
  otherVehicles: PlacedVehicle[],
  maxWaitFrames: number = 85
): ConflictYieldResult {
  if (otherVehicles.length === 0) {
    resetYieldWait(vehicle.id);
    return { mustYield: false, blockerIds: [], antiStarvationOverride: false, isPreEntryYield: false };
  }

  const isLongRig = def.length >= 65;
  let blockerIds: string[] = [];
  let isPreEntryYield = false;
  let shouldCheckZone = false;

  // Case A: Directly on a roundabout entry leg approaching the yield line
  if (currentLane.kind === 'roundabout_entry' && currentLane.zoneId) {
    const distToYield = currentLane.totalLength - currentS;
    const noseDistToYield = distToYield - def.length * 0.5;
    if (noseDistToYield > -10 && noseDistToYield < 56) {
      const rbTile = tiles.find((t) => t.id === currentLane.zoneId);
      if (rbTile) {
        const rbCx = rbTile.gridX * CELL_SIZE + CELL_SIZE * 1.5;
        const rbCy = rbTile.gridY * CELL_SIZE + CELL_SIZE * 1.5;
        const entryAng = Math.atan2(vehicle.y - rbCy, vehicle.x - rbCx);
        shouldCheckZone = true;
        blockerIds = findRoundaboutConflictBlockers(rbTile, entryAng, otherVehicles, vehicle.id, isLongRig);
      }
    }
  }

  // Case B: Approaching a roundabout entry from the previous tile (e.g., curve `dr_sw` -> `dr_w`)
  if (!shouldCheckZone && currentLane.kind !== 'roundabout_ring' && currentLane.kind !== 'roundabout_merge' && currentLane.kind !== 'roundabout_exit') {
    const distToSeam = currentLane.totalLength - currentS;
    const lookThreshold = def.length * 0.5 + (isLongRig ? 58 : 34);
    if (distToSeam >= -6 && distToSeam <= lookThreshold) {
      const nextRbEntry = currentLane.successorIds
        .map((sid) => graph.lanes.get(sid))
        .find((l): l is LaneEdge => !!l && l.kind === 'roundabout_entry' && !!l.zoneId);
      if (nextRbEntry && nextRbEntry.zoneId) {
        const rbTile = tiles.find((t) => t.id === nextRbEntry.zoneId);
        if (rbTile && nextRbEntry.samples.length > 0) {
          const rbCx = rbTile.gridX * CELL_SIZE + CELL_SIZE * 1.5;
          const rbCy = rbTile.gridY * CELL_SIZE + CELL_SIZE * 1.5;
          const yieldPt = nextRbEntry.samples[nextRbEntry.samples.length - 1];
          const entryAng = Math.atan2(yieldPt.y - rbCy, yieldPt.x - rbCx);
          const distNoseToYield = distToSeam + nextRbEntry.totalLength - def.length * 0.5;
          if (distNoseToYield > -8 && distNoseToYield < 72) {
            shouldCheckZone = true;
            isPreEntryYield = true;
            blockerIds = findRoundaboutConflictBlockers(rbTile, entryAng, otherVehicles, vehicle.id, isLongRig);
          }
        }
      }
    }
  }

  // Case C: Keep-Clear before entering a 4-way or T-junction with cross-traffic occupying the box
  if (!shouldCheckZone && currentLane.kind !== 'junction_turn' && currentLane.kind !== 'roundabout_ring') {
    const distToSeam = currentLane.totalLength - currentS;
    const noseDist = distToSeam - def.length * 0.5;
    if (noseDist > -4 && noseDist < 36) {
      const nextJct = currentLane.successorIds
        .map((sid) => graph.lanes.get(sid))
        .find((l): l is LaneEdge => !!l && l.kind === 'junction_turn' && !!l.zoneId);
      if (nextJct && nextJct.zoneId) {
        const jTile = tiles.find((t) => t.id === nextJct.zoneId);
        if (jTile) {
          const jCx = jTile.gridX * CELL_SIZE + CELL_SIZE * 0.5;
          const jCy = jTile.gridY * CELL_SIZE + CELL_SIZE * 0.5;
          const myFwd = headingToForward(vehicle.heading);
          const cross = otherVehicles.filter((o) => {
            if (o.id === vehicle.id) return false;
            const d = Math.hypot(o.x - jCx, o.y - jCy);
            if (d > 62) return false;
            const oFwd = headingToForward(o.heading);
            // Yield to crossing or stopped vehicles already inside the intersection box
            const align = myFwd.x * oFwd.x + myFwd.y * oFwd.y;
            return align < 0.55;
          });
          if (cross.length > 0) {
            shouldCheckZone = true;
            isPreEntryYield = true;
            blockerIds = cross.map((o) => o.id);
          }
        }
      }
    }
  }

  if (!shouldCheckZone || blockerIds.length === 0) {
    resetYieldWait(vehicle.id);
    return { mustYield: false, blockerIds: [], antiStarvationOverride: false, isPreEntryYield: false };
  }

  const waited = (yieldWaitFrames.get(vehicle.id) ?? 0) + 1;
  yieldWaitFrames.set(vehicle.id, waited);

  // Anti-starvation: after waiting ~3.4s, only yield if a blocker is immediately overlapping the entry mouth
  if (waited >= maxWaitFrames) {
    return {
      mustYield: false,
      blockerIds,
      antiStarvationOverride: true,
      isPreEntryYield,
    };
  }

  return {
    mustYield: true,
    blockerIds,
    antiStarvationOverride: false,
    isPreEntryYield,
  };
}

/**
 * Updates the wait-for graph for `vehicleId` and checks for circular deadlocks
 * (`A -> B -> ... -> A`) or prolonged mutual stalls in a conflict zone.
 * Deterministically picks ONE vehicle per cycle to break the deadlock along its lane spline.
 */
export function evaluateDeadlockBreaker(
  vehicleId: string,
  zoneId: string,
  blockerIds: string[],
  waitFrames: number,
  progressScore: number,
  allVehicles: PlacedVehicle[]
): DeadlockResolution {
  if (blockerIds.length === 0 || waitFrames < 6) {
    waitGraph.delete(vehicleId);
    return { inDeadlock: false, isCycleBreaker: false, cycleIds: [] };
  }

  waitGraph.set(vehicleId, {
    targetIds: blockerIds,
    zoneId,
    waitFrames,
    progress: progressScore,
  });

  // 1. Cycle detection via DFS starting from `vehicleId`
  const visited = new Set<string>();
  const path: string[] = [];
  let foundCycle: string[] | null = null;

  const dfs = (curr: string) => {
    if (foundCycle) return;
    if (path.includes(curr)) {
      const idx = path.indexOf(curr);
      foundCycle = path.slice(idx);
      return;
    }
    if (visited.has(curr)) return;
    visited.add(curr);
    path.push(curr);
    const edge = waitGraph.get(curr);
    if (edge) {
      for (const nextId of edge.targetIds) {
        if (nextId === vehicleId || waitGraph.has(nextId)) {
          dfs(nextId);
        }
      }
    }
    path.pop();
  };
  dfs(vehicleId);

  const pickWinner = (ids: string[]): string => {
    return [...ids].sort((a, b) => {
      const wa = waitGraph.get(a);
      const wb = waitGraph.get(b);
      const va = allVehicles.find((v) => v.id === a);
      const vb = allVehicles.find((v) => v.id === b);
      // Prefer vehicle closest to exiting / furthest along its lane, then longest wait, then longest rig, then ID
      const progDiff = (wb?.progress ?? 0) - (wa?.progress ?? 0);
      if (Math.abs(progDiff) > 0.08) return progDiff;
      const waitDiff = (wb?.waitFrames ?? 0) - (wa?.waitFrames ?? 0);
      if (Math.abs(waitDiff) > 8) return waitDiff;
      const lenA = va ? getVehicleDefinition(va.typeId).length : 0;
      const lenB = vb ? getVehicleDefinition(vb.typeId).length : 0;
      if (lenA !== lenB) return lenB - lenA;
      return a.localeCompare(b);
    })[0];
  };

  if (foundCycle && (foundCycle as string[]).length >= 2) {
    const cycle = foundCycle as string[];
    const minWait = Math.min(...cycle.map((id) => waitGraph.get(id)?.waitFrames ?? 0));
    if (minWait >= 12) {
      const winner = pickWinner(cycle);
      return {
        inDeadlock: true,
        isCycleBreaker: winner === vehicleId,
        cycleIds: cycle,
      };
    }
  }

  // 2. Fallback: prolonged stall in the same zone even without a closed 2-cycle (e.g., 3+ cars wedged on a curve/ring)
  if (waitFrames >= 42) {
    const zoneWaiters: string[] = [];
    for (const [id, edge] of waitGraph.entries()) {
      if (edge.zoneId === zoneId && edge.waitFrames >= 24) {
        zoneWaiters.push(id);
      }
    }
    if (zoneWaiters.length >= 2) {
      const winner = pickWinner(zoneWaiters);
      return {
        inDeadlock: true,
        isCycleBreaker: winner === vehicleId,
        cycleIds: zoneWaiters,
      };
    }
  }

  return { inDeadlock: false, isCycleBreaker: false, cycleIds: [] };
}

/**
 * Pure helper exposed for unit tests and inspection: returns the number of active wait edges.
 */
export function getWaitGraphSize(): number {
  return waitGraph.size;
}
