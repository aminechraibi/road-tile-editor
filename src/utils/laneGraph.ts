import { PlacedTile, PortDirection } from '../types/road';
import { CELL_SIZE, ROAD_WIDTH } from './constants';
import { analyzePortConnections, CalculatedPort } from './geometry';
import {
  evaluateStraightBezierAtY,
  getLaneOffsetDistance,
  getRightVector,
  isConnectionAllowedOneWay,
  isDeadEndBranch,
  isPortAllowedForEntry,
  isPortAllowedForExit,
  PORT_DIR_VECTORS,
  rotateLocalVector,
} from './roadNavigation';
import { Point2D } from './vehicleCollision';

const C = CELL_SIZE; // 160
const HALF = C / 2; // 80
const RB_CENTER = C * 1.5; // 240
const RB_RING_RADIUS = 156;
const RB_YIELD_OFFSET = 194;

export interface LaneSample {
  x: number;
  y: number;
  tx: number;
  ty: number;
  s: number;
}

export type LaneKind =
  | 'straight'
  | 'curve'
  | 'junction_turn'
  | 'roundabout_entry'
  | 'roundabout_merge'
  | 'roundabout_ring'
  | 'roundabout_exit'
  | 'parking';

export interface LaneEdge {
  id: string;
  tileId: string;
  kind: LaneKind;
  samples: LaneSample[];
  totalLength: number;
  entryPortId?: string;
  exitPortId?: string;
  entryDir?: PortDirection;
  exitDir?: PortDirection;
  /** Conflict zone grouping (e.g., roundabout or intersection tileId). */
  zoneId?: string;
  /** True when the end of this lane is a roundabout yield line. */
  isYieldEntry?: boolean;
  /** True when this lane leads into a dead end or barricade (two-way U-turn permitted). */
  isDeadEnd?: boolean;
  /** Recommended max speed factor (0..1) on tight turns/roundabouts. */
  speedFactor: number;
  /** Whether passing/overtaking is allowed along this lane. */
  allowOvertake: boolean;
  /** Connected next lane IDs (filtered for one-way compliance and barricades). */
  successorIds: string[];
  /** Connected next lane IDs that do NOT lead to a dead end (preferred by routing). */
  openSuccessorIds: string[];
}

export interface LaneGraph {
  signature: string;
  lanes: Map<string, LaneEdge>;
  byTile: Map<string, LaneEdge[]>;
  ports: CalculatedPort[];
}

function localToWorld(tile: PlacedTile, lx: number, ly: number, width: number, height: number): Point2D {
  const bx = tile.gridX * C;
  const by = tile.gridY * C;
  const rot = ((tile.rotation % 360) + 360) % 360;
  if (rot === 90) return { x: bx + (height - ly), y: by + lx };
  if (rot === 180) return { x: bx + (width - lx), y: by + (height - ly) };
  if (rot === 270) return { x: bx + ly, y: by + (width - lx) };
  return { x: bx + lx, y: by + ly };
}

function rotateDir(dir: PortDirection, rotation: number): PortDirection {
  const order: PortDirection[] = ['N', 'E', 'S', 'W'];
  const idx = order.indexOf(dir);
  const steps = ((((rotation % 360) + 360) % 360) / 90) | 0;
  return order[(idx + steps) % 4];
}

function buildSamplesFromPoints(points: Point2D[]): { samples: LaneSample[]; totalLength: number } {
  const samples: LaneSample[] = [];
  let s = 0;
  for (let i = 0; i < points.length; i++) {
    const p = points[i];
    if (i > 0) {
      s += Math.hypot(p.x - points[i - 1].x, p.y - points[i - 1].y);
    }
    const prev = points[Math.max(0, i - 1)];
    const next = points[Math.min(points.length - 1, i + 1)];
    const dx = next.x - prev.x;
    const dy = next.y - prev.y;
    const len = Math.hypot(dx, dy) || 1;
    samples.push({ x: p.x, y: p.y, tx: dx / len, ty: dy / len, s });
  }
  return { samples, totalLength: s };
}

function sampleCubicBezier(p0: Point2D, p1: Point2D, p2: Point2D, p3: Point2D, steps = 16): Point2D[] {
  const out: Point2D[] = [];
  for (let i = 0; i <= steps; i++) {
    const t = i / steps;
    const u = 1 - t;
    out.push({
      x: u * u * u * p0.x + 3 * u * u * t * p1.x + 3 * u * t * t * p2.x + t * t * t * p3.x,
      y: u * u * u * p0.y + 3 * u * u * t * p1.y + 3 * u * t * t * p2.y + t * t * t * p3.y,
    });
  }
  return out;
}

function computeTileGraphSignature(tiles: PlacedTile[]): string {
  return tiles
    .map(
      (t) =>
        `${t.id}:${t.typeId}:${t.gridX}:${t.gridY}:${t.rotation}:${t.laneMode ?? 's'}:${t.middleLineType ?? 'd'}:${t.bezierOffset ?? 0}:${t.isNarrow ? 1 : 0}:${t.startBlocked ? 1 : 0}${t.endBlocked ? 1 : 0}${t.port3Blocked ? 1 : 0}${t.port4Blocked ? 1 : 0}`
    )
    .join('|');
}

function isDividedTile(tile: PlacedTile | undefined): boolean {
  return !!tile && tile.hasMiddleLine !== false && tile.middleLineType === 'divided';
}

function addLane(graph: LaneGraph, lane: LaneEdge): void {
  graph.lanes.set(lane.id, lane);
  let list = graph.byTile.get(lane.tileId);
  if (!list) {
    list = [];
    graph.byTile.set(lane.tileId, list);
  }
  list.push(lane);
}

/**
 * Builds a directed, arc-length-parameterized Lane Graph for the current road network.
 * Matches exact rendered road geometry, one-way rules, divided medians, and roundabout flares.
 */
export function buildLaneGraph(tiles: PlacedTile[], portsCache?: CalculatedPort[], laneSide: 'right' | 'left' = 'right'): LaneGraph {
  const ports = portsCache ?? analyzePortConnections(tiles);
  const signature = `${laneSide}::${computeTileGraphSignature(tiles)}`;
  const graph: LaneGraph = {
    signature,
    lanes: new Map(),
    byTile: new Map(),
    ports,
  };

  const laneSign = laneSide === 'left' ? -1 : 1;
  const tileMap = new Map<string, PlacedTile>(tiles.map((t) => [t.id, t]));
  const tileEntries = new Map<string, string[]>(); // `${tileId}:${portId}` -> laneIds
  const tileExits: Array<{ lane: LaneEdge; port?: CalculatedPort }> = [];

  const registerEntry = (tileId: string, portId: string, laneId: string) => {
    const key = `${tileId}:${portId}`;
    let arr = tileEntries.get(key);
    if (!arr) {
      arr = [];
      tileEntries.set(key, arr);
    }
    arr.push(laneId);
  };

  const getPort = (tileId: string, portId: string) =>
    ports.find((p) => p.tileId === tileId && p.portId === portId);

  for (const tile of tiles) {
    const laneDist = getLaneOffsetDistance(tile);
    const hasDividedMedian = isDividedTile(tile);

    // 1. STRAIGHT (including C1 Bezier chicanes)
    if (tile.typeId === 'straight' || tile.typeId.startsWith('straight')) {
      const bezier = tile.bezierOffset ?? 0;
      const steps = bezier !== 0 ? 18 : 6;
      const buildStraightLane = (goNorth: boolean) => {
        const pts: Point2D[] = [];
        for (let i = 0; i <= steps; i++) {
          const ly = goNorth ? C * (1 - i / steps) : C * (i / steps);
          const { centerX, dxDy } = evaluateStraightBezierAtY(ly, bezier);
          const normalScale = 1 / Math.hypot(1, dxDy);
          const lx = centerX + (goNorth ? laneSign : -laneSign) * laneDist * normalScale;
          pts.push(localToWorld(tile, lx, ly, C, C));
        }
        const { samples, totalLength } = buildSamplesFromPoints(pts);
        const entryPortId = goNorth ? 'S' : 'N';
        const exitPortId = goNorth ? 'N' : 'S';
        const exitPort = getPort(tile.id, exitPortId);
        const lane: LaneEdge = {
          id: `${tile.id}:${goNorth ? 'S2N' : 'N2S'}`,
          tileId: tile.id,
          kind: 'straight',
          samples,
          totalLength,
          entryPortId,
          exitPortId,
          entryDir: rotateDir(entryPortId, tile.rotation),
          exitDir: rotateDir(exitPortId, tile.rotation),
          speedFactor: bezier !== 0 ? 0.78 : 1,
          allowOvertake: !tile.isNarrow && !hasDividedMedian,
          successorIds: [],
          openSuccessorIds: [],
        };
        addLane(graph, lane);
        registerEntry(tile.id, entryPortId, lane.id);
        tileExits.push({ lane, port: exitPort });
      };

      buildStraightLane(true);
      if (tile.laneMode !== 'one_way') {
        buildStraightLane(false);
      }
      continue;
    }

    // 2. CURVE_STANDARD (center at local (C, 0), radius HALF = 80)
    if (tile.typeId === 'curve_standard') {
      const steps = 16;
      const buildCurveLane = (goEN: boolean) => {
        const radius = goEN ? HALF + laneSign * laneDist : HALF - laneSign * laneDist;
        const rClamped = Math.max(HALF - 26, Math.min(HALF + 26, radius));
        const pts: Point2D[] = [];
        for (let i = 0; i <= steps; i++) {
          const t = i / steps;
          const ang = goEN ? Math.PI - t * (Math.PI / 2) : Math.PI / 2 + t * (Math.PI / 2);
          const lx = C + Math.cos(ang) * rClamped;
          const ly = Math.sin(ang) * rClamped;
          pts.push(localToWorld(tile, lx, ly, C, C));
        }
        const { samples, totalLength } = buildSamplesFromPoints(pts);
        const entryPortId = goEN ? 'N' : 'E';
        const exitPortId = goEN ? 'E' : 'N';
        const exitPort = getPort(tile.id, exitPortId);
        const lane: LaneEdge = {
          id: `${tile.id}:${goEN ? 'N2E' : 'E2N'}`,
          tileId: tile.id,
          kind: 'curve',
          samples,
          totalLength,
          entryPortId,
          exitPortId,
          entryDir: rotateDir(entryPortId, tile.rotation),
          exitDir: rotateDir(exitPortId, tile.rotation),
          speedFactor: 0.72,
          allowOvertake: !tile.isNarrow && !hasDividedMedian,
          successorIds: [],
          openSuccessorIds: [],
        };
        addLane(graph, lane);
        registerEntry(tile.id, entryPortId, lane.id);
        tileExits.push({ lane, port: exitPort });
      };

      buildCurveLane(true);
      if (tile.laneMode !== 'one_way') {
        buildCurveLane(false);
      }
      continue;
    }

    // 3. JUNCTION_T / JUNCTION_FOUR_WAY
    if (tile.typeId === 'junction_t' || tile.typeId === 'junction_four_way') {
      const tilePorts = ports.filter((p) => p.tileId === tile.id);
      for (const inP of tilePorts) {
        if (!isPortAllowedForEntry(tile, inP.portId)) continue;
        if (inP.isBlocked) continue;
        const inTravel = { x: -PORT_DIR_VECTORS[inP.dir].x, y: -PORT_DIR_VECTORS[inP.dir].y };
        const inRight = getRightVector(inTravel.x, inTravel.y);
        const safeOff = Math.min(laneDist, ROAD_WIDTH / 2 - 24);
        const p0: Point2D = {
          x: inP.x + inRight.x * laneSign * safeOff,
          y: inP.y + inRight.y * laneSign * safeOff,
        };

        for (const outP of tilePorts) {
          if (outP.portId === inP.portId) continue;
          if (!isPortAllowedForExit(tile, outP.portId)) continue;
          if (outP.isBlocked) continue;
          const outTravel = PORT_DIR_VECTORS[outP.dir];
          const outRight = getRightVector(outTravel.x, outTravel.y);
          const p3: Point2D = {
            x: outP.x + outRight.x * laneSign * safeOff,
            y: outP.y + outRight.y * laneSign * safeOff,
          };
          const isStraightAcross = inTravel.x * outTravel.x + inTravel.y * outTravel.y > 0.7;
          const handleLen = isStraightAcross ? 45 : 54;
          const p1: Point2D = { x: p0.x + inTravel.x * handleLen, y: p0.y + inTravel.y * handleLen };
          const p2: Point2D = { x: p3.x - outTravel.x * handleLen, y: p3.y - outTravel.y * handleLen };
          const pts = sampleCubicBezier(p0, p1, p2, p3, 14);
          const { samples, totalLength } = buildSamplesFromPoints(pts);

          const lane: LaneEdge = {
            id: `${tile.id}:${inP.portId}2${outP.portId}`,
            tileId: tile.id,
            kind: 'junction_turn',
            samples,
            totalLength,
            entryPortId: inP.portId,
            exitPortId: outP.portId,
            entryDir: inP.dir,
            exitDir: outP.dir,
            zoneId: tile.id,
            speedFactor: isStraightAcross ? 0.9 : 0.65,
            allowOvertake: false,
            successorIds: [],
            openSuccessorIds: [],
          };
          addLane(graph, lane);
          registerEntry(tile.id, inP.portId, lane.id);
          tileExits.push({ lane, port: outP });
        }
      }
      continue;
    }

    // 4. ROUNDABOUT_STANDARD (3x3, CCW circulation)
    if (tile.typeId === 'roundabout_standard') {
      const localPorts: Array<{ id: PortDirection; ang: number }> = [
        { id: 'E', ang: 0 },
        { id: 'N', ang: -Math.PI / 2 },
        { id: 'W', ang: Math.PI },
        { id: 'S', ang: Math.PI / 2 },
      ];
      // CCW ring arc angle in SVG Y-down coords decreases around center (E=0 -> N=-PI/2 -> W=-PI -> S=-3PI/2)
      const mergeAngleOffset = -0.32;
      const exitAngleOffset = 0.32;

      const toWorld = (lx: number, ly: number) => localToWorld(tile, lx, ly, C * 3, C * 3);
      const legOffsetForPort = (portId: string) => {
        const p = getPort(tile.id, portId);
        const nb = p?.connectedTo ? tileMap.get(p.connectedTo.tileId) : undefined;
        return isDividedTile(nb) ? getLaneOffsetDistance(nb!) : Math.min(laneDist, ROAD_WIDTH / 2 - 22);
      };

      // Ring nodes in CCW order: E -> N -> W -> S -> E
      const ringLanes: LaneEdge[] = [];
      for (let i = 0; i < 4; i++) {
        const curr = localPorts[i];
        const next = localPorts[(i + 1) % 4];
        const startAng = curr.ang;
        const endAng = curr.ang - Math.PI / 2;
        const steps = 16;
        const pts: Point2D[] = [];
        for (let s = 0; s <= steps; s++) {
          const a = startAng + (endAng - startAng) * (s / steps);
          pts.push(toWorld(RB_CENTER + Math.cos(a) * RB_RING_RADIUS, RB_CENTER + Math.sin(a) * RB_RING_RADIUS));
        }
        const { samples, totalLength } = buildSamplesFromPoints(pts);
        const ringLane: LaneEdge = {
          id: `${tile.id}:ring_${curr.id}2${next.id}`,
          tileId: tile.id,
          kind: 'roundabout_ring',
          samples,
          totalLength,
          zoneId: tile.id,
          speedFactor: 0.65,
          allowOvertake: false,
          successorIds: [],
          openSuccessorIds: [],
        };
        addLane(graph, ringLane);
        ringLanes.push(ringLane);
      }

      // Connect ring loop CCW
      for (let i = 0; i < 4; i++) {
        ringLanes[i].successorIds.push(ringLanes[(i + 1) % 4].id);
      }

      for (let i = 0; i < 4; i++) {
        const lp = localPorts[i];
        const portObj = getPort(tile.id, lp.id);
        const off = legOffsetForPort(lp.id);
        const outDirLocal = PORT_DIR_VECTORS[lp.id];
        const inDirLocal = { x: -outDirLocal.x, y: -outDirLocal.y };
        const inRightLocal = getRightVector(inDirLocal.x, inDirLocal.y);
        const outRightLocal = getRightVector(outDirLocal.x, outDirLocal.y);

        // Straight axial entry leg ending cleanly at yield line (outside ring swept arc!)
        const entryStartLocal = {
          x: RB_CENTER + outDirLocal.x * (C * 1.5) + inRightLocal.x * laneSign * off,
          y: RB_CENTER + outDirLocal.y * (C * 1.5) + inRightLocal.y * laneSign * off,
        };
        const yieldLocal = {
          x: RB_CENTER + outDirLocal.x * RB_YIELD_OFFSET + inRightLocal.x * laneSign * off,
          y: RB_CENTER + outDirLocal.y * RB_YIELD_OFFSET + inRightLocal.y * laneSign * off,
        };
        const entryPts = [
          toWorld(entryStartLocal.x, entryStartLocal.y),
          toWorld(
            (entryStartLocal.x + yieldLocal.x) * 0.5,
            (entryStartLocal.y + yieldLocal.y) * 0.5
          ),
          toWorld(yieldLocal.x, yieldLocal.y),
        ];
        const entryBuilt = buildSamplesFromPoints(entryPts);
        const entryLane: LaneEdge = {
          id: `${tile.id}:in_${lp.id}`,
          tileId: tile.id,
          kind: 'roundabout_entry',
          samples: entryBuilt.samples,
          totalLength: entryBuilt.totalLength,
          entryPortId: lp.id,
          entryDir: rotateDir(lp.id, tile.rotation),
          zoneId: tile.id,
          isYieldEntry: true,
          speedFactor: 0.72,
          allowOvertake: false,
          successorIds: [],
          openSuccessorIds: [],
        };
        addLane(graph, entryLane);
        registerEntry(tile.id, lp.id, entryLane.id);

        // Smooth merge spline from yield line onto CCW ring sector
        const mergeTargetAng = lp.ang + mergeAngleOffset;
        const mergeEndLocal = {
          x: RB_CENTER + Math.cos(mergeTargetAng) * RB_RING_RADIUS,
          y: RB_CENTER + Math.sin(mergeTargetAng) * RB_RING_RADIUS,
        };
        const mergeTanLocal = { x: Math.sin(mergeTargetAng), y: -Math.cos(mergeTargetAng) };
        const mergePts = sampleCubicBezier(
          toWorld(yieldLocal.x, yieldLocal.y),
          toWorld(yieldLocal.x + inDirLocal.x * 26, yieldLocal.y + inDirLocal.y * 26),
          toWorld(mergeEndLocal.x - mergeTanLocal.x * 26, mergeEndLocal.y - mergeTanLocal.y * 26),
          toWorld(mergeEndLocal.x, mergeEndLocal.y),
          12
        );
        const mergeBuilt = buildSamplesFromPoints(mergePts);
        const mergeLane: LaneEdge = {
          id: `${tile.id}:merge_${lp.id}`,
          tileId: tile.id,
          kind: 'roundabout_merge',
          samples: mergeBuilt.samples,
          totalLength: mergeBuilt.totalLength,
          zoneId: tile.id,
          speedFactor: 0.62,
          allowOvertake: false,
          successorIds: [ringLanes[i].id],
          openSuccessorIds: [],
        };
        addLane(graph, mergeLane);
        entryLane.successorIds.push(mergeLane.id);

        // Exit spline branching cleanly off previous ring sector onto straight outbound leg
        if (portObj && portObj.isConnected && !portObj.isBlocked) {
          const exitStartAng = lp.ang + exitAngleOffset;
          const exitStartLocal = {
            x: RB_CENTER + Math.cos(exitStartAng) * RB_RING_RADIUS,
            y: RB_CENTER + Math.sin(exitStartAng) * RB_RING_RADIUS,
          };
          const exitTanLocal = { x: Math.sin(exitStartAng), y: -Math.cos(exitStartAng) };
          const exitYieldLocal = {
            x: RB_CENTER + outDirLocal.x * RB_YIELD_OFFSET + outRightLocal.x * laneSign * off,
            y: RB_CENTER + outDirLocal.y * RB_YIELD_OFFSET + outRightLocal.y * laneSign * off,
          };
          const exitEndLocal = {
            x: RB_CENTER + outDirLocal.x * (C * 1.5) + outRightLocal.x * laneSign * off,
            y: RB_CENTER + outDirLocal.y * (C * 1.5) + outRightLocal.y * laneSign * off,
          };
          const exitCurvePts = sampleCubicBezier(
            toWorld(exitStartLocal.x, exitStartLocal.y),
            toWorld(exitStartLocal.x + exitTanLocal.x * 26, exitStartLocal.y + exitTanLocal.y * 26),
            toWorld(exitYieldLocal.x - outDirLocal.x * 26, exitYieldLocal.y - outDirLocal.y * 26),
            toWorld(exitYieldLocal.x, exitYieldLocal.y),
            12
          );
          const exitPts = [...exitCurvePts, toWorld(exitEndLocal.x, exitEndLocal.y)];
          const exitBuilt = buildSamplesFromPoints(exitPts);
          const exitLane: LaneEdge = {
            id: `${tile.id}:out_${lp.id}`,
            tileId: tile.id,
            kind: 'roundabout_exit',
            samples: exitBuilt.samples,
            totalLength: exitBuilt.totalLength,
            exitPortId: lp.id,
            exitDir: rotateDir(lp.id, tile.rotation),
            zoneId: tile.id,
            speedFactor: 0.62,
            allowOvertake: false,
            successorIds: [],
            openSuccessorIds: [],
          };
          addLane(graph, exitLane);
          // Attach exit branch to the ring sector approaching this leg
          ringLanes[(i + 3) % 4].successorIds.push(exitLane.id);
          tileExits.push({ lane: exitLane, port: portObj });
        }
      }
      continue;
    }

    // 5. PARKING_BAY (exit apron facing South)
    if (tile.typeId === 'parking_bay') {
      const exitPort = getPort(tile.id, 'S');
      const pts = [
        localToWorld(tile, HALF, HALF, C, C),
        localToWorld(tile, HALF, C, C, C),
      ];
      const { samples, totalLength } = buildSamplesFromPoints(pts);
      const lane: LaneEdge = {
        id: `${tile.id}:exit`,
        tileId: tile.id,
        kind: 'parking',
        samples,
        totalLength,
        exitPortId: 'S',
        exitDir: rotateDir('S', tile.rotation),
        speedFactor: 0.55,
        allowOvertake: false,
        successorIds: [],
        openSuccessorIds: [],
      };
      addLane(graph, lane);
      registerEntry(tile.id, 'S', lane.id);
      tileExits.push({ lane, port: exitPort });
    }
  }

  // Link tile exits -> neighboring tile entries respecting one-way rules and dead-end lookahead
  for (const { lane, port } of tileExits) {
    if (!port || !port.isConnected || port.isBlocked || !port.connectedTo) {
      lane.isDeadEnd = true;
      continue;
    }
    if (!isConnectionAllowedOneWay(port, tiles)) {
      continue;
    }
    const nextIds = tileEntries.get(`${port.connectedTo.tileId}:${port.connectedTo.portId}`) ?? [];
    for (const nid of nextIds) {
      if (!lane.successorIds.includes(nid)) {
        lane.successorIds.push(nid);
      }
      if (!isDeadEndBranch(port, tiles, ports, true)) {
        if (!lane.openSuccessorIds.includes(nid)) {
          lane.openSuccessorIds.push(nid);
        }
      }
    }
    if (lane.successorIds.length === 0) {
      lane.isDeadEnd = true;
    }
  }

  // Populate openSuccessorIds for internal roundabout connectors (prefer exits/ring that don't dead-end)
  for (const lane of graph.lanes.values()) {
    if (lane.openSuccessorIds.length === 0 && lane.successorIds.length > 0) {
      const nonDead = lane.successorIds.filter((sid) => {
        const sLane = graph.lanes.get(sid);
        return sLane && !sLane.isDeadEnd;
      });
      lane.openSuccessorIds = nonDead.length > 0 ? nonDead : [...lane.successorIds];
    }
  }

  // Also ensure roundabout ring successors include non-dead-end exits + continue around ring
  for (const tile of tiles) {
    if (tile.typeId !== 'roundabout_standard') continue;
    const tileLanes = graph.byTile.get(tile.id) ?? [];
    for (const lane of tileLanes) {
      if (lane.kind === 'roundabout_ring' || lane.kind === 'roundabout_merge' || lane.kind === 'roundabout_entry') {
        const openExits = lane.successorIds.filter((sid) => {
          const sl = graph.lanes.get(sid);
          if (!sl) return false;
          if (sl.kind === 'roundabout_exit') {
            const p = sl.exitPortId ? getPort(tile.id, sl.exitPortId) : undefined;
            return !!p && p.isConnected && !p.isBlocked && !isDeadEndBranch(p, tiles, ports, true);
          }
          return true;
        });
        lane.openSuccessorIds = openExits.length > 0 ? openExits : [...lane.successorIds];
      }
    }
  }

  return graph;
}

/** Sample interpolated world position and unit tangent along a lane at arc-length `s`. */
export function sampleLaneAtS(lane: LaneEdge, s: number): { x: number; y: number; tx: number; ty: number; heading: number } {
  const arr = lane.samples;
  if (arr.length === 0) return { x: 0, y: 0, tx: 0, ty: -1, heading: 0 };
  const clampedS = Math.max(0, Math.min(lane.totalLength, s));
  let lo = 0;
  let hi = arr.length - 1;
  while (lo + 1 < hi) {
    const mid = (lo + hi) >> 1;
    if (arr[mid].s <= clampedS) lo = mid;
    else hi = mid;
  }
  const a = arr[lo];
  const b = arr[hi];
  const segLen = b.s - a.s;
  const t = segLen > 1e-4 ? (clampedS - a.s) / segLen : 0;
  const x = a.x + (b.x - a.x) * t;
  const y = a.y + (b.y - a.y) * t;
  const txRaw = a.tx + (b.tx - a.tx) * t;
  const tyRaw = a.ty + (b.ty - a.ty) * t;
  const len = Math.hypot(txRaw, tyRaw) || 1;
  const tx = txRaw / len;
  const ty = tyRaw / len;
  const heading = ((Math.atan2(tx, -ty) * 180) / Math.PI + 360) % 360;
  return { x, y, tx, ty, heading };
}

/** Find the closest point and arc-length `s` on a lane to world point `(x, y)`. */
export function projectPointOntoLane(
  lane: LaneEdge,
  x: number,
  y: number
): { s: number; dist: number; tx: number; ty: number; closestX: number; closestY: number } {
  const arr = lane.samples;
  let bestDist = Infinity;
  let bestS = 0;
  let bestTx = 0;
  let bestTy = -1;
  let bestX = x;
  let bestY = y;

  for (let i = 0; i < arr.length - 1; i++) {
    const a = arr[i];
    const b = arr[i + 1];
    const vx = b.x - a.x;
    const vy = b.y - a.y;
    const segLenSq = vx * vx + vy * vy;
    const t = segLenSq > 1e-4 ? Math.max(0, Math.min(1, ((x - a.x) * vx + (y - a.y) * vy) / segLenSq)) : 0;
    const cx = a.x + vx * t;
    const cy = a.y + vy * t;
    const d = Math.hypot(x - cx, y - cy);
    if (d < bestDist) {
      bestDist = d;
      bestS = a.s + Math.sqrt(segLenSq) * t;
      bestX = cx;
      bestY = cy;
      const len = Math.sqrt(segLenSq) || 1;
      bestTx = vx / len;
      bestTy = vy / len;
    }
  }
  return { s: bestS, dist: bestDist, tx: bestTx, ty: bestTy, closestX: bestX, closestY: bestY };
}

/** Matches a vehicle's current world pose to the best aligned lane edge on its tile. */
export function findBestLaneForVehicle(
  graph: LaneGraph,
  tileId: string,
  x: number,
  y: number,
  fwdX: number,
  fwdY: number,
  preferredLaneId?: string
): { lane: LaneEdge; s: number; dist: number } | null {
  const candidates = graph.byTile.get(tileId);
  if (!candidates || candidates.length === 0) return null;

  if (preferredLaneId) {
    const pref = candidates.find((l) => l.id === preferredLaneId);
    if (pref) {
      const proj = projectPointOntoLane(pref, x, y);
      const align = proj.tx * fwdX + proj.ty * fwdY;
      if (proj.dist < 42 && align > 0.15) {
        return { lane: pref, s: proj.s, dist: proj.dist };
      }
    }
  }

  let best: { lane: LaneEdge; s: number; dist: number; score: number } | null = null;
  for (const lane of candidates) {
    const proj = projectPointOntoLane(lane, x, y);
    const align = proj.tx * fwdX + proj.ty * fwdY;
    if (align < -0.1) continue;
    const score = proj.dist + (1 - align) * 40;
    if (!best || score < best.score) {
      best = { lane, s: proj.s, dist: proj.dist, score };
    }
  }

  return best ? { lane: best.lane, s: best.s, dist: best.dist } : null;
}

/** Helper to safely re-export vector rotation for callers needing tile-local math. */
export { rotateLocalVector };
