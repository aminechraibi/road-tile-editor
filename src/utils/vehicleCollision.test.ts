import { describe, expect, it } from 'vitest';
import { PlacedVehicle } from '../types/vehicle';
import {
  checkOBBCollision,
  detectAllVehicleCollisions,
  getVehicleCorners,
  testVehiclePairCollision,
} from './vehicleCollision';
import { getVehicleDefinition } from './vehicleDefinitions';

const makeVehicle = (overrides: Partial<PlacedVehicle> = {}): PlacedVehicle => ({
  id: 'v1',
  typeId: 'sedan',
  x: 80,
  y: 80,
  heading: 0,
  speed: 0,
  targetSpeed: 100,
  isRunning: false,
  driveMode: 'manual',
  laneSide: 'right',
  respectOneWay: true,
  zIndex: 1,
  ...overrides,
});

describe('vehicle SAT OBB collision detection', () => {
  it('detects overlapping head-on vehicles and computes separation vector', () => {
    const def = getVehicleDefinition('sedan');
    const a = getVehicleCorners(80, 80, 0, def);
    const b = getVehicleCorners(80, 110, 0, def);
    const res = checkOBBCollision(a, b);
    expect(res.colliding).toBe(true);
    expect(res.overlap).toBeGreaterThan(10);
    expect(res.mtvY).toBeLessThan(0); // Push A upward away from B
  });

  it('does not flag vehicles travelling side-by-side in separate lanes', () => {
    const def = getVehicleDefinition('sedan');
    const other = makeVehicle({ id: 'v2', x: 105, y: 80 }); // 25px side-to-side center gap vs 22px effective width
    const res = testVehiclePairCollision(55, 80, 0, def, other);
    expect(res.colliding).toBe(false);
  });

  it('detects rotated angled vehicle intersection accurately', () => {
    const sedan = getVehicleDefinition('sedan');
    const truck = makeVehicle({ id: 'v2', typeId: 'semi_truck', x: 100, y: 80, heading: 90 });
    const hit = testVehiclePairCollision(80, 80, 45, sedan, truck);
    expect(hit.colliding).toBe(true);
  });

  it('reports all colliding pairs cleanly', () => {
    const v1 = makeVehicle({ id: 'a', x: 80, y: 80 });
    const v2 = makeVehicle({ id: 'b', x: 80, y: 100 });
    const v3 = makeVehicle({ id: 'c', x: 400, y: 400 });
    const result = detectAllVehicleCollisions([v1, v2, v3]);
    expect(result.pairs).toEqual([['a', 'b']]);
    expect(result.byVehicleId.a).toEqual(['b']);
    expect(result.byVehicleId.b).toEqual(['a']);
    expect(result.byVehicleId.c).toBeUndefined();
  });
});
