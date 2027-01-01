import { describe, expect, it } from 'vitest';
import { PlacedTile } from '../types/road';
import { PlacedVehicle } from '../types/vehicle';
import { PRESETS } from './presets';
import {
  buildLaneGraph,
  findBestLaneForVehicle,
  projectPointOntoLane,
  sampleLaneAtS,
} from './laneGraph';
import {
  clearTrafficControllerCache,
  computeIdmAcceleration,
  evaluateConflictZoneYield,
  evaluateDeadlockBreaker,
  getWaitGraphSize,
} from './trafficController';
import { getVehicleDefinition } from './vehicleDefinitions';

const makeVeh = (overrides: Partial<PlacedVehicle>): PlacedVehicle => ({
  id: 'v',
  typeId: 'sedan',
  x: 0,
  y: 0,
  heading: 0,
  speed: 0,
  targetSpeed: 120,
  isRunning: true,
  driveMode: 'auto',
  laneSide: 'right',
  respectOneWay: true,
  zIndex: 1,
  ...overrides,
});

describe('laneGraph & trafficController', () => {
  it('builds connected lane splines for city_grid and dual_roundabout_avenue', () => {
    const gridGraph = buildLaneGraph(PRESETS.city_grid);
    expect(gridGraph.lanes.size).toBeGreaterThan(20);
    // 4-way intersection g_mid must produce 12 valid (in, out) turn splines
    const midLanes = gridGraph.byTile.get('g_mid') ?? [];
    expect(midLanes.length).toBe(12);
    expect(midLanes.every((l) => l.kind === 'junction_turn' && l.zoneId === 'g_mid')).toBe(true);

    const drGraph = buildLaneGraph(PRESETS.dual_roundabout_avenue);
    const drwLanes = drGraph.byTile.get('dr_w') ?? [];
    expect(drwLanes.some((l) => l.kind === 'roundabout_ring')).toBe(true);
    expect(drwLanes.some((l) => l.kind === 'roundabout_entry' && l.isYieldEntry)).toBe(true);
    expect(drwLanes.some((l) => l.kind === 'roundabout_merge')).toBe(true);
    expect(drwLanes.some((l) => l.kind === 'roundabout_exit')).toBe(true);

    // dr_w East entry leg must inherit divided-median lane offset (31px -> y=369 inbound, y=431 outbound)
    const eastIn = drGraph.lanes.get('dr_w:in_E')!;
    const eastOut = drGraph.lanes.get('dr_w:out_E')!;
    expect(eastIn).toBeDefined();
    expect(eastOut).toBeDefined();
    expect(eastIn.samples[0].y).toBeCloseTo(369, 0);
    expect(eastOut.samples[eastOut.samples.length - 1].y).toBeCloseTo(431, 0);
  });

  it('respects one-way direction filtering when linking lane successors', () => {
    const tiles: PlacedTile[] = [
      { id: 's1', typeId: 'straight', gridX: 0, gridY: 1, rotation: 0, zIndex: 1, laneMode: 'two_way' },
      { id: 'ow', typeId: 'straight', gridX: 0, gridY: 0, rotation: 180, zIndex: 2, laneMode: 'one_way' },
    ];
    const g = buildLaneGraph(tiles);
    const northbound = g.lanes.get('s1:S2N')!;
    expect(northbound.successorIds.length).toBe(0); // Cannot enter opposing one-way road
  });

  it('samples and projects accurately along curved lane splines', () => {
    const g = buildLaneGraph(PRESETS.dual_roundabout_avenue);
    const curveLane = g.lanes.get('dr_sw:E2N')!;
    expect(curveLane).toBeDefined();
    const mid = sampleLaneAtS(curveLane, curveLane.totalLength * 0.5);
    const proj = projectPointOntoLane(curveLane, mid.x, mid.y);
    expect(proj.dist).toBeLessThan(0.5);
    expect(Math.abs(proj.s - curveLane.totalLength * 0.5)).toBeLessThan(2);

    const best = findBestLaneForVehicle(g, 'dr_sw', mid.x, mid.y, mid.tx, mid.ty);
    expect(best?.lane.id).toBe('dr_sw:E2N');
  });

  it('triggers pre-entry roundabout yield from the preceding curve tile for long rigs', () => {
    clearTrafficControllerCache();
    const g = buildLaneGraph(PRESETS.dual_roundabout_avenue);
    const entryCurve = g.lanes.get('dr_sw:E2N')!;
    // Semi truck nearing the end of dr_sw heading North into dr_w's South mouth
    const semiPos = sampleLaneAtS(entryCurve, entryCurve.totalLength - 18);
    const semi = makeVeh({
      id: 'semi_enter',
      typeId: 'semi_truck',
      x: semiPos.x,
      y: semiPos.y,
      heading: semiPos.heading,
      speed: 55,
    });
    // Tanker circulating CCW approaching dr_w South mouth
    const tanker = makeVeh({
      id: 'tanker_ring',
      typeId: 'tanker',
      x: 240 - 45,
      y: 400 + 148,
      heading: 120,
      speed: 50,
    });

    const yieldRes = evaluateConflictZoneYield(
      g,
      semi,
      getVehicleDefinition('semi_truck'),
      entryCurve,
      entryCurve.totalLength - 18,
      PRESETS.dual_roundabout_avenue,
      [tanker]
    );
    expect(yieldRes.mustYield).toBe(true);
    expect(yieldRes.isPreEntryYield).toBe(true);
    expect(yieldRes.blockerIds).toContain('tanker_ring');
  });

  it('computes smooth IDM deceleration and detects deterministic deadlock wait cycles', () => {
    clearTrafficControllerCache();
    const freeAccel = computeIdmAcceleration(20, 120, null, Infinity);
    expect(freeAccel).toBeGreaterThan(0);

    const brakeAccel = computeIdmAcceleration(90, 120, 0, 12);
    expect(brakeAccel).toBeLessThan(0);

    const a = makeVeh({ id: 'a', typeId: 'sedan' });
    const b = makeVeh({ id: 'b', typeId: 'tanker' });

    // Record mutual circular wait: a -> b and b -> a
    evaluateDeadlockBreaker('a', 'dr_w', ['b'], 18, 0.4, [a, b]);
    const resB = evaluateDeadlockBreaker('b', 'dr_w', ['a'], 20, 0.85, [a, b]);
    const resA = evaluateDeadlockBreaker('a', 'dr_w', ['b'], 18, 0.4, [a, b]);

    expect(getWaitGraphSize()).toBe(2);
    expect(resB.inDeadlock).toBe(true);
    expect(resA.inDeadlock).toBe(true);
    // Exactly one vehicle (b, closer to exiting) is chosen as the deterministic cycle breaker
    expect(resB.isCycleBreaker).toBe(true);
    expect(resA.isCycleBreaker).toBe(false);

    clearTrafficControllerCache();
    expect(getWaitGraphSize()).toBe(0);
  });
});
