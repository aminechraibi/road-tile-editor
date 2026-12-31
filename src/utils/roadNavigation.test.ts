import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import { PlacedTile } from '../types/road';
import { CELL_SIZE } from './constants';
import {
  chooseNextPortDirection,
  isWrongWayOnSurface,
  sampleSurfaceAtPoint,
  validateVehiclePlacement,
} from './roadNavigation';
import { getVehicleDefinition, VEHICLE_DEFINITIONS } from './vehicleDefinitions';

const tile = (overrides: Partial<PlacedTile> = {}): PlacedTile => ({
  id: 't1',
  typeId: 'straight',
  gridX: 0,
  gridY: 0,
  rotation: 0,
  zIndex: 1,
  ...overrides,
});

describe('vehicle definitions & road navigation', () => {
  it('configures 8 distinct vehicles backed by existing SVG files', () => {
    expect(VEHICLE_DEFINITIONS).toHaveLength(8);
    const ids = new Set(VEHICLE_DEFINITIONS.map((v) => v.id));
    expect(ids.size).toBe(8);
    for (const def of VEHICLE_DEFINITIONS) {
      expect(def.width).toBeGreaterThan(0);
      expect(def.length).toBeGreaterThan(def.width);
      expect(def.maxSpeed).toBeGreaterThan(0);
      const diskPath = path.resolve(process.cwd(), 'public', def.svgPath.replace(/^\.\//, ''));
      expect(fs.existsSync(diskPath), `Missing SVG asset: ${diskPath}`).toBe(true);
    }
  });

  it('detects straight road asphalt vs off-road shoulders and divided medians', () => {
    const straight = tile();
    expect(sampleSurfaceAtPoint(80, 80, [straight]).onSurface).toBe(true);
    expect(sampleSurfaceAtPoint(10, 80, [straight]).onSurface).toBe(false);

    const divided = tile({ middleLineType: 'divided', hasMiddleLine: true });
    const medianHit = sampleSurfaceAtPoint(80, 80, [divided]);
    expect(medianHit.onSurface).toBe(false);
    expect(medianHit.isDividedMedian).toBe(true);
    expect(sampleSurfaceAtPoint(54, 80, [divided]).onSurface).toBe(true);
  });

  it('tracks C1 Bezier curved straight road centerlines accurately', () => {
    const chicane = tile({ bezierOffset: 26 });
    // Midpoint shifts +26px right to x=106
    expect(sampleSurfaceAtPoint(106, 80, [chicane]).onSurface).toBe(true);
    // Old left shoulder (x=35) is now outside the shifted road
    expect(sampleSurfaceAtPoint(35, 80, [chicane]).onSurface).toBe(false);
  });

  it('detects curves, intersections, roundabouts, and parking lots', () => {
    const curve = tile({ id: 'c', typeId: 'curve_standard', gridX: 0, gridY: 0 });
    expect(sampleSurfaceAtPoint(160 - 80 * Math.SQRT1_2, 80 * Math.SQRT1_2, [curve]).kind).toBe('curve');

    const tJunc = tile({ id: 't', typeId: 'junction_t', gridX: 2, gridY: 0 });
    expect(sampleSurfaceAtPoint(2 * CELL_SIZE + 80, 80, [tJunc]).kind).toBe('intersection');
    expect(sampleSurfaceAtPoint(2 * CELL_SIZE + 140, 80, [tJunc]).onSurface).toBe(true);
    expect(sampleSurfaceAtPoint(2 * CELL_SIZE + 10, 80, [tJunc]).onSurface).toBe(false);

    const fourWay = tile({ id: 'x', typeId: 'junction_four_way', gridX: 4, gridY: 0 });
    expect(sampleSurfaceAtPoint(4 * CELL_SIZE + 80, 80, [fourWay]).kind).toBe('intersection');

    const roundabout = tile({ id: 'rb', typeId: 'roundabout_standard', gridX: 0, gridY: 2 });
    const rbCenter = 2 * CELL_SIZE + 240;
    expect(sampleSurfaceAtPoint(240 + 142.5, rbCenter, [roundabout]).kind).toBe('roundabout');
    expect(sampleSurfaceAtPoint(240, rbCenter, [roundabout]).onSurface).toBe(false); // central island

    const parking = tile({ id: 'pk', typeId: 'parking_bay', gridX: 6, gridY: 0 });
    expect(sampleSurfaceAtPoint(6 * CELL_SIZE + 80, 60, [parking]).kind).toBe('parking');
    expect(sampleSurfaceAtPoint(6 * CELL_SIZE + 80, 155, [parking]).onSurface).toBe(true);
  });

  it('blocks hazard barricades and detects wrong-way driving on one-way streets', () => {
    const blocked = tile({ startBlocked: true, laneMode: 'one_way' });
    const barSample = sampleSurfaceAtPoint(80, 6, [blocked]);
    expect(barSample.onSurface).toBe(false);
    expect(barSample.isBarricaded).toBe(true);

    const openSample = sampleSurfaceAtPoint(80, 80, [blocked]);
    expect(isWrongWayOnSurface(openSample, 0)).toBe(false); // Heading North matches arrow
    expect(isWrongWayOnSurface(openSample, 180)).toBe(true); // Heading South opposes arrow
  });

  it('prevents vehicle placement extending outside road asphalt', () => {
    const straight = tile();
    const sedan = getVehicleDefinition('sedan');
    expect(validateVehiclePlacement(80, 80, 0, sedan, [straight], []).valid).toBe(true);
    const offEdge = validateVehiclePlacement(32, 80, 0, sedan, [straight], []);
    expect(offEdge.valid).toBe(false);
    expect(offEdge.reason).toBe('off_road');
  });

  it('detects wrong-way headings on one-way curves, junctions, and roundabouts', () => {
    const oneWayCurve = tile({ id: 'c1', typeId: 'curve_standard', laneMode: 'one_way' });
    const curvePt = sampleSurfaceAtPoint(160 - 80 * Math.SQRT1_2, 80 * Math.SQRT1_2, [oneWayCurve]);
    // N -> E arrow at 45° angle travels South-East (heading ~135°)
    expect(isWrongWayOnSurface(curvePt, 135)).toBe(false);
    expect(isWrongWayOnSurface(curvePt, 315)).toBe(true);

    const roundabout = tile({ id: 'rb', typeId: 'roundabout_standard' });
    // At East side of ring (center + r, center), CCW flow travels North (heading 0°)
    const rbEast = sampleSurfaceAtPoint(240 + 150, 240, [roundabout]);
    expect(isWrongWayOnSurface(rbEast, 0)).toBe(false);
    expect(isWrongWayOnSurface(rbEast, 180)).toBe(true);

    const oneWayJunc = tile({ id: 'jt', typeId: 'junction_t', laneMode: 'one_way' });
    const juncEastArm = sampleSurfaceAtPoint(125, 80, [oneWayJunc]);
    expect(isWrongWayOnSurface(juncEastArm, 90)).toBe(false); // East matches arrow
    expect(isWrongWayOnSurface(juncEastArm, 270)).toBe(true); // West opposes arrow
  });

  it('skips wrong-way one-way roads when choosing outgoing intersection ports', () => {
    const tiles: PlacedTile[] = [
      { id: 'mid', typeId: 'junction_t', gridX: 1, gridY: 1, rotation: 0, zIndex: 1 }, // N, E, S
      // North neighbor is one-way pointing SOUTH into the intersection (wrong way to exit North!)
      { id: 'n_bad', typeId: 'straight', gridX: 1, gridY: 0, rotation: 180, zIndex: 2, laneMode: 'one_way' },
      // East neighbor is one-way pointing EAST away from the intersection (valid exit!)
      { id: 'e_ok', typeId: 'straight', gridX: 2, gridY: 1, rotation: 90, zIndex: 3, laneMode: 'one_way' },
    ];
    const choice = chooseNextPortDirection(tiles[0], 0, tiles, undefined, true);
    expect(choice).not.toBeNull();
    expect(choice!.dir).toBe('E');
  });

  it('avoids dead-end branches and picks randomly among valid left/right/forward exits', () => {
    // 4-way intersection at (1, 1):
    // - North (1, 0) is a short dead-end stub
    // - East (2, 1) and West (0, 1) continue long/open chains
    const tiles: PlacedTile[] = [
      { id: 'x', typeId: 'junction_four_way', gridX: 1, gridY: 1, rotation: 0, zIndex: 1 },
      { id: 'n_dead', typeId: 'straight', gridX: 1, gridY: 0, rotation: 0, zIndex: 2 },
      { id: 'e_open', typeId: 'straight', gridX: 2, gridY: 1, rotation: 90, zIndex: 3 },
      { id: 'e_far', typeId: 'curve_standard', gridX: 3, gridY: 1, rotation: 180, zIndex: 4 },
      { id: 'e_loop', typeId: 'straight', gridX: 3, gridY: 2, rotation: 0, zIndex: 5 },
      { id: 's_loop_c', typeId: 'curve_standard', gridX: 3, gridY: 3, rotation: 270, zIndex: 6 },
      { id: 's_loop_b', typeId: 'straight', gridX: 2, gridY: 3, rotation: 90, zIndex: 7 },
      { id: 's_loop_m', typeId: 'straight', gridX: 1, gridY: 3, rotation: 90, zIndex: 8 },
      { id: 'w_loop_c', typeId: 'curve_standard', gridX: 0, gridY: 3, rotation: 0, zIndex: 9 },
      { id: 'w_loop_b', typeId: 'straight', gridX: 0, gridY: 2, rotation: 0, zIndex: 10 },
      { id: 'w_open', typeId: 'straight', gridX: 0, gridY: 1, rotation: 90, zIndex: 11 }, //Wait: connects E->W and returns to (1,1)
    ];
    // Fix west corner to connect loop back to (1,1): curve_standard rot 90 connects S & E
    tiles[10] = { id: 'w_open', typeId: 'curve_standard', gridX: 0, gridY: 1, rotation: 90, zIndex: 11 };

    // Even with rng returning 0, 0.5, 0.99, the dead-end North stub must NEVER be picked
    for (const r of [0, 0.25, 0.5, 0.75, 0.99]) {
      const choice = chooseNextPortDirection(tiles[0], 0, tiles, undefined, true, () => r);
      expect(choice).not.toBeNull();
      expect(choice!.dir).not.toBe('N');
    }

    // With two open exits (E and W), rng 0 and 0.99 must select distinct directions
    const first = chooseNextPortDirection(tiles[0], 0, tiles, undefined, true, () => 0);
    const second = chooseNextPortDirection(tiles[0], 0, tiles, undefined, true, () => 0.99);
    expect(first!.dir).not.toBe(second!.dir);
  });
});
