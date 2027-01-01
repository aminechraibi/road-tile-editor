import { describe, expect, it } from 'vitest';
import { PlacedTile } from '../types/road';
import { PlacedVehicle } from '../types/vehicle';
import { PRESETS } from './presets';
import { getVehicleDefinition } from './vehicleDefinitions';
import {
  clearVehicleNavCache,
  findBestSpawnPose,
  getVehicleUnstuckPhase,
  isVehicleBypassing,
  isVehicleOvertaking,
  isVehicleStuck,
  stepAllVehicles,
  stepVehicle,
} from './vehiclePhysics';

const makeStraightRoad = (): PlacedTile[] => [
  { id: 's1', typeId: 'straight', gridX: 0, gridY: 0, rotation: 0, zIndex: 1 },
  { id: 's2', typeId: 'straight', gridX: 0, gridY: 1, rotation: 0, zIndex: 2 },
  { id: 's3', typeId: 'straight', gridX: 0, gridY: 2, rotation: 0, zIndex: 3 },
];

const makeVehicle = (overrides: Partial<PlacedVehicle> = {}): PlacedVehicle => ({
  id: 'v1',
  typeId: 'sports_car',
  x: 105,
  y: 360,
  heading: 0,
  speed: 0,
  targetSpeed: 150,
  isRunning: true,
  driveMode: 'manual',
  laneSide: 'right',
  respectOneWay: true,
  zIndex: 1,
  ...overrides,
});

describe('vehicle movement & physics engine', () => {
  it('accelerates smoothly, respects max speed cap, and decelerates when coasting', () => {
    const road = makeStraightRoad();
    let v = makeVehicle({ maxSpeedOverride: 100 });
    const idleInput = { throttle: 0, brake: 0, steer: 0 };
    const gasInput = { throttle: 1, brake: 0, steer: 0 };

    for (let i = 0; i < 40; i++) {
      v = stepVehicle(v, 0.05, gasInput, road, []).vehicle;
    }
    expect(v.speed).toBeLessThanOrEqual(100.01);
    expect(v.speed).toBeGreaterThan(95);
    expect(v.y).toBeLessThan(360);

    const speedBeforeCoast = v.speed;
    for (let i = 0; i < 10; i++) {
      v = stepVehicle(v, 0.05, idleInput, road, []).vehicle;
    }
    expect(v.speed).toBeLessThan(speedBeforeCoast);
  });

  it('prevents driving off the end of a non-connected road tile', () => {
    const singleTile: PlacedTile[] = [{ id: 's1', typeId: 'straight', gridX: 0, gridY: 0, rotation: 0, zIndex: 1 }];
    let v = makeVehicle({ x: 105, y: 60, speed: 120 });
    let lastBlocked: string | undefined;
    for (let i = 0; i < 30; i++) {
      const res = stepVehicle(v, 0.05, { throttle: 1, brake: 0, steer: 0 }, singleTile, []);
      v = res.vehicle;
      if (res.feedback.blockedBy) lastBlocked = res.feedback.blockedBy;
    }
    expect(v.y).toBeGreaterThanOrEqual(20);
    expect(v.speed).toBe(0);
    expect(lastBlocked).toBe('off_road');
  });

  it('stops cleanly on vehicle-to-vehicle collision without overlapping', () => {
    const road = makeStraightRoad();
    const parked = makeVehicle({ id: 'parked', x: 105, y: 200, speed: 0, isRunning: false });
    let mover = makeVehicle({ id: 'mover', x: 105, y: 265, speed: 90, isRunning: true });
    let collided = false;

    for (let i = 0; i < 30; i++) {
      const res = stepVehicle(mover, 0.04, { throttle: 1, brake: 0, steer: 0 }, road, [parked]);
      mover = res.vehicle;
      if (res.feedback.blockedBy === 'vehicle_collision') collided = true;
    }

    expect(collided).toBe(true);
    expect(mover.speed).toBe(0);
    expect(mover.y - parked.y).toBeGreaterThan(40);
  });

  it('enforces one-way arrow restrictions when driving opposite direction', () => {
    const oneWayRoad: PlacedTile[] = [
      { id: 's1', typeId: 'straight', gridX: 0, gridY: 0, rotation: 0, zIndex: 1, laneMode: 'one_way' },
      { id: 's2', typeId: 'straight', gridX: 0, gridY: 1, rotation: 0, zIndex: 2, laneMode: 'one_way' },
    ];
    const southBound = makeVehicle({ x: 105, y: 120, heading: 180, speed: 80, respectOneWay: true });
    const res = stepVehicle(southBound, 0.05, { throttle: 1, brake: 0, steer: 0 }, oneWayRoad, []);
    expect(res.vehicle.speed).toBe(0);
    expect(res.feedback.blockedBy).toBe('one_way');
  });

  it('keeps forward traffic in the right lane and oncoming traffic in the left lane without colliding', () => {
    const road = makeStraightRoad();
    const idle = { throttle: 0, brake: 0, steer: 0 };
    // Northbound starts slightly off-center (x=84) -> must steer right toward x=105
    let north = makeVehicle({ id: 'n', typeId: 'sedan', x: 84, y: 380, heading: 0, driveMode: 'auto', isRunning: true, targetSpeed: 100 });
    // Southbound starts at left lane (x=55) -> stays on left lane passing north traffic safely
    let south = makeVehicle({ id: 's', typeId: 'sedan', x: 55, y: 100, heading: 180, driveMode: 'auto', isRunning: true, targetSpeed: 100 });
    let anyCollision = false;

    for (let i = 0; i < 60; i++) {
      const rN = stepVehicle(north, 0.04, idle, road, [south]);
      const rS = stepVehicle(south, 0.04, idle, road, [rN.vehicle]);
      north = rN.vehicle;
      south = rS.vehicle;
      if (rN.feedback.blockedBy === 'vehicle_collision' || rS.feedback.blockedBy === 'vehicle_collision') {
        anyCollision = true;
      }
    }

    expect(anyCollision).toBe(false);
    expect(north.x).toBeGreaterThan(95); // Right-hand lane (+X)
    expect(south.x).toBeLessThan(65); // Opposite left-hand lane (-X)
    expect(north.y).toBeLessThan(south.y); // Passed each other cleanly!
  });

  it('spawns vehicles in lane centers rather than dead-center on dashed lines', () => {
    const road = makeStraightRoad();
    const sedan = getVehicleDefinition('sedan');
    const first = findBestSpawnPose(road, sedan, []);
    expect(first).not.toBeNull();
    expect(Math.abs(first!.x - 105)).toBeLessThan(2); // Right lane forward
    expect(first!.heading).toBeCloseTo(0, 1);

    const existing = [makeVehicle({ id: 'v1', typeId: 'sedan', x: first!.x, y: first!.y, heading: first!.heading })];
    const second = findBestSpawnPose(road, sedan, existing);
    expect(second).not.toBeNull();
    expect(Math.abs(second!.x - 55)).toBeLessThan(2); // Left lane opposite direction
    expect(second!.heading).toBeCloseTo(180, 1);
  });

  it('finds valid spawn poses on built-in presets and auto-drives along connected roads', () => {
    const preset = PRESETS.grand_circuit;
    const sedan = getVehicleDefinition('sedan');
    const pose = findBestSpawnPose(preset, sedan, []);
    expect(pose).not.toBeNull();

    let v = makeVehicle({
      typeId: 'sedan',
      x: pose!.x,
      y: pose!.y,
      heading: pose!.heading,
      driveMode: 'auto',
      isRunning: true,
      targetSpeed: 120,
      speed: 0,
    });
    const startX = v.x;
    const startY = v.y;
    for (let i = 0; i < 60; i++) {
      v = stepVehicle(v, 0.05, { throttle: 0, brake: 0, steer: 0 }, preset, []).vehicle;
    }
    expect(Math.hypot(v.x - startX, v.y - startY)).toBeGreaterThan(50);
  });

  it('stops cleanly before entering a wrong-way one-way road instead of spinning or deadlocking inside', () => {
    const tiles: PlacedTile[] = [
      { id: 'two_way', typeId: 'straight', gridX: 0, gridY: 1, rotation: 0, zIndex: 1, laneMode: 'two_way' },
      // One-way pointing SOUTH (rotation 180) right in front of a Northbound vehicle
      { id: 'one_way_opp', typeId: 'straight', gridX: 0, gridY: 0, rotation: 180, zIndex: 2, laneMode: 'one_way' },
    ];
    let v = makeVehicle({
      typeId: 'sedan',
      x: 105,
      y: 250,
      heading: 0,
      driveMode: 'auto',
      isRunning: true,
      targetSpeed: 100,
      respectOneWay: true,
    });
    let sawOneWayStop = false;
    for (let i = 0; i < 50; i++) {
      const res = stepVehicle(v, 0.04, { throttle: 0, brake: 0, steer: 0 }, tiles, []);
      v = res.vehicle;
      if (res.feedback.blockedBy === 'one_way') sawOneWayStop = true;
    }
    expect(sawOneWayStop).toBe(true);
    expect(v.y).toBeGreaterThanOrEqual(160); // Stopped before crossing into the wrong-way tile
    expect(Math.abs(v.heading)).toBeLessThan(15); // Did not spin around inside traffic
  });

  it('keeps exiting roundabout vehicles moving outward instead of reversing back into the ring', () => {
    const tiles: PlacedTile[] = [
      { id: 'rb', typeId: 'roundabout_standard', gridX: 0, gridY: 0, rotation: 0, zIndex: 1 },
      { id: 'exit_e', typeId: 'straight', gridX: 3, gridY: 1, rotation: 90, zIndex: 2 },
    ];
    // Placed on the East exit leg past r=188 heading East (90°) outward
    let v = makeVehicle({
      typeId: 'sedan',
      x: 240 + 196,
      y: 240 + 25,
      heading: 90,
      speed: 70,
      driveMode: 'auto',
      isRunning: true,
      targetSpeed: 110,
    });
    const startX = v.x;
    for (let i = 0; i < 30; i++) {
      v = stepVehicle(v, 0.04, { throttle: 0, brake: 0, steer: 0 }, tiles, []).vehicle;
    }
    expect(v.x).toBeGreaterThan(startX + 60); // Continued outward onto East road
  });

  it('drives a sedan and a heavy truck continuously around grand_circuit without getting stuck', () => {
    const preset = PRESETS.grand_circuit;
    const idle = { throttle: 0, brake: 0, steer: 0 };

    for (const typeId of ['sedan', 'tanker'] as const) {
      let v = makeVehicle({
        typeId,
        x: 105, // Left leg straight tile gp_w1, right lane heading North (CW around circuit)
        y: 240,
        heading: 0,
        speed: 0,
        driveMode: 'auto',
        isRunning: true,
        targetSpeed: 130,
        respectOneWay: true,
      });

      let maxProgress = 0;
      let stallFrames = 0;
      const startX = v.x;
      const startY = v.y;
      for (let i = 0; i < 650; i++) {
        const prevX = v.x;
        const prevY = v.y;
        const res = stepVehicle(v, 0.04, idle, preset, []);
        v = res.vehicle;
        const moved = Math.hypot(v.x - prevX, v.y - prevY);
        if (moved < 0.2 && i > 10) {
          stallFrames++;
        } else {
          stallFrames = 0;
        }
        maxProgress = Math.max(maxProgress, Math.hypot(v.x - startX, v.y - startY));
        expect(stallFrames, `${typeId} stalled at (${v.x.toFixed(1)}, ${v.y.toFixed(1)}) h=${v.heading.toFixed(1)}`).toBeLessThan(15);
      }
      expect(maxProgress).toBeGreaterThan(500);
    }
  });

  it('reverses direction automatically at a two-way dead end or barricade instead of stopping forever', () => {
    const tiles: PlacedTile[] = [
      { id: 's1', typeId: 'straight', gridX: 0, gridY: 0, rotation: 0, zIndex: 1, startBlocked: true },
      { id: 's2', typeId: 'straight', gridX: 0, gridY: 1, rotation: 0, zIndex: 2 },
      { id: 's3', typeId: 'straight', gridX: 0, gridY: 2, rotation: 0, zIndex: 3, endBlocked: true },
    ];
    let v = makeVehicle({
      id: 'bounce_car',
      typeId: 'sedan',
      x: 105,
      y: 220,
      heading: 0, // Driving North toward barricade at y=0
      speed: 80,
      driveMode: 'auto',
      isRunning: true,
      targetSpeed: 120,
    });
    let sawHeadingSouth = false;
    let sawHeadingNorthAgain = false;

    for (let i = 0; i < 240; i++) {
      v = stepVehicle(v, 0.04, { throttle: 0, brake: 0, steer: 0 }, tiles, []).vehicle;
      if (Math.abs(v.heading - 180) < 30) sawHeadingSouth = true;
      if (sawHeadingSouth && (v.heading < 30 || v.heading > 330)) sawHeadingNorthAgain = true;
    }

    expect(sawHeadingSouth).toBe(true); // Turned around at North barricade
    expect(sawHeadingNorthAgain).toBe(true); // Turned around again at South barricade
  });

  it('commits to a random valid direction at a junction without wobbling', () => {
    clearVehicleNavCache();
    const tiles: PlacedTile[] = [
      { id: 's_in', typeId: 'straight', gridX: 1, gridY: 2, rotation: 0, zIndex: 1 },
      { id: 'jt', typeId: 'junction_four_way', gridX: 1, gridY: 1, rotation: 0, zIndex: 2 },
      { id: 'n_out', typeId: 'straight', gridX: 1, gridY: 0, rotation: 0, zIndex: 3 },
      { id: 'e_out', typeId: 'straight', gridX: 2, gridY: 1, rotation: 90, zIndex: 4 },
      { id: 'w_out', typeId: 'straight', gridX: 0, gridY: 1, rotation: 90, zIndex: 5 },
    ];
    let v = makeVehicle({
      id: 'rand_car',
      typeId: 'sedan',
      x: 1 * 160 + 105,
      y: 1 * 160 + 130,
      heading: 0,
      speed: 80,
      driveMode: 'auto',
      isRunning: true,
      targetSpeed: 100,
    });
    // Force RNG to pick index 0 once, then flip to 0.99 on later frames to verify commitment
    let calls = 0;
    const rng = () => {
      calls++;
      return calls === 1 ? 0 : 0.99;
    };
    for (let i = 0; i < 35; i++) {
      v = stepVehicle(v, 0.04, { throttle: 0, brake: 0, steer: 0 }, tiles, [], undefined, rng).vehicle;
    }
    expect(calls).toBe(1); // Only made ONE decision while traversing the intersection!
  });

  it('exits the city_loop roundabout cleanly onto East and North roads without getting stuck', () => {
    const preset = PRESETS.city_loop;
    const rbCenterX = 0 * 160 + 240;
    const rbCenterY = 4 * 160 + 240;

    // Test both exit choices (rng=0 and rng=0.99 pick distinct open exits: E and N)
    for (const rVal of [0, 0.99]) {
      clearVehicleNavCache();
      let v = makeVehicle({
        id: `rb_exit_${rVal}`,
        typeId: 'sedan',
        x: rbCenterX - 158,
        y: rbCenterY,
        heading: 180, // West side circulating CCW (South)
        speed: 80,
        driveMode: 'auto',
        isRunning: true,
        targetSpeed: 120,
      });

      let leftRoundabout = false;
      let stallFrames = 0;
      for (let i = 0; i < 220; i++) {
        const prevX = v.x;
        const prevY = v.y;
        v = stepVehicle(v, 0.04, { throttle: 0, brake: 0, steer: 0 }, preset, [], undefined, () => rVal).vehicle;
        const moved = Math.hypot(v.x - prevX, v.y - prevY);
        stallFrames = moved < 0.25 && i > 10 ? stallFrames + 1 : 0;
        expect(stallFrames, `Stalled exiting roundabout at (${v.x.toFixed(1)}, ${v.y.toFixed(1)}) h=${v.heading.toFixed(1)}`).toBeLessThan(15);
        // Outside the 3x3 roundabout bounding box means it exited onto a connected road!
        if (v.x > 480 || v.y < 640) {
          leftRoundabout = true;
          break;
        }
      }
      expect(leftRoundabout).toBe(true);
    }
  });

  it('overtakes a slower same-direction vehicle using the left lane when empty, then merges back right', () => {
    clearVehicleNavCache();
    const road: PlacedTile[] = Array.from({ length: 6 }, (_, i) => ({
      id: `ov_${i}`,
      typeId: 'straight',
      gridX: 0,
      gridY: i,
      rotation: 0,
      zIndex: i + 1,
      middleLineType: 'double_yellow',
    }));
    const idle = { throttle: 0, brake: 0, steer: 0 };
    let slow = makeVehicle({
      id: 'slow',
      typeId: 'heavy_truck',
      x: 105,
      y: 660,
      heading: 0,
      speed: 55,
      driveMode: 'auto',
      isRunning: true,
      targetSpeed: 55,
    });
    let fast = makeVehicle({
      id: 'fast',
      typeId: 'sports_car',
      x: 105,
      y: 780,
      heading: 0,
      speed: 140,
      driveMode: 'auto',
      isRunning: true,
      targetSpeed: 210,
    });

    let enteredLeftLane = false;
    let sawOvertakeActive = false;
    for (let i = 0; i < 60; i++) {
      const rFast = stepVehicle(fast, 0.04, idle, road, [slow]);
      const rSlow = stepVehicle(slow, 0.04, idle, road, [rFast.vehicle]);
      fast = rFast.vehicle;
      slow = rSlow.vehicle;
      if (isVehicleOvertaking(fast.id)) sawOvertakeActive = true;
      if (fast.x < 70) enteredLeftLane = true;
    }

    expect(sawOvertakeActive).toBe(true);
    expect(enteredLeftLane).toBe(true); // Moved into left passing lane
    expect(fast.y).toBeLessThan(slow.y); // Passed the slower vehicle!
    expect(fast.x).toBeGreaterThan(92); // Merged back into the right lane
    expect(isVehicleOvertaking(fast.id)).toBe(false); // Completed overtake cleanly
  });

  it('does not overtake when the left lane has oncoming traffic or when not faster than the front vehicle', () => {
    clearVehicleNavCache();
    const road: PlacedTile[] = Array.from({ length: 5 }, (_, i) => ({
      id: `no_${i}`,
      typeId: 'straight',
      gridX: 0,
      gridY: i,
      rotation: 0,
      zIndex: i + 1,
    }));
    const idle = { throttle: 0, brake: 0, steer: 0 };

    // Case 1: oncoming vehicle occupies the left lane ahead -> must NOT overtake
    const slow = makeVehicle({ id: 'slow', typeId: 'sedan', x: 105, y: 500, heading: 0, speed: 60, driveMode: 'auto', targetSpeed: 60 });
    const oncoming = makeVehicle({ id: 'inc', typeId: 'sedan', x: 55, y: 360, heading: 180, speed: 80, driveMode: 'auto', targetSpeed: 80 });
    const fastBlocked = makeVehicle({ id: 'fast1', typeId: 'sports_car', x: 105, y: 600, heading: 0, speed: 120, driveMode: 'auto', targetSpeed: 220 });
    stepVehicle(fastBlocked, 0.04, idle, road, [slow, oncoming]);
    expect(isVehicleOvertaking(fastBlocked.id)).toBe(false);

    // Case 2: trailing vehicle is NOT faster than the front vehicle -> must NOT overtake
    const equalTrail = makeVehicle({ id: 'eq', typeId: 'sedan', x: 105, y: 600, heading: 0, speed: 60, driveMode: 'auto', targetSpeed: 60 });
    stepVehicle(equalTrail, 0.04, idle, road, [slow]);
    expect(isVehicleOvertaking(equalTrail.id)).toBe(false);
  });

  it('turns right cleanly through city_grid T-junctions (g_tn and g_te) without stalling on the corner curb', () => {
    const preset = PRESETS.city_grid;
    const idle = { throttle: 0, brake: 0, steer: 0 };

    // Both T-junctions where pickups got pinched turning right (W -> S):
    // g_tn at (2, 0) center (400, 80) -> exits South into g_cv1 (y > 180)
    // g_te at (4, 2) center (720, 400) -> exits South into g_e2 (y > 500)
    const cases = [
      { id: 'pickup_g_tn', startX: 290, startY: 105, targetY: 185 },
      { id: 'pickup_g_te', startX: 610, startY: 425, targetY: 505 },
    ];

    for (const c of cases) {
      // Check every RNG bucket so we are guaranteed to exercise the South (right-turn) branch
      let testedSouth = false;
      for (const rVal of [0, 0.45, 0.99]) {
        clearVehicleNavCache();
        let v = makeVehicle({
          id: `${c.id}_${rVal}`,
          typeId: 'pickup',
          x: c.startX,
          y: c.startY,
          heading: 90, // Eastbound approaching T-junction from W
          speed: 90,
          driveMode: 'auto',
          isRunning: true,
          targetSpeed: 120,
        });

        let stallFrames = 0;
        let clearedSouth = false;
        for (let i = 0; i < 120; i++) {
          const prevX = v.x;
          const prevY = v.y;
          v = stepVehicle(v, 0.04, idle, preset, [], undefined, () => rVal).vehicle;
          const moved = Math.hypot(v.x - prevX, v.y - prevY);
          stallFrames = moved < 0.2 && i > 5 ? stallFrames + 1 : 0;
          expect(
            stallFrames,
            `${c.id} (rng=${rVal}) stalled at (${v.x.toFixed(1)}, ${v.y.toFixed(1)}) h=${v.heading.toFixed(1)}`
          ).toBeLessThan(15);
          if (v.y > c.targetY) {
            clearedSouth = true;
            break;
          }
        }
        if (clearedSouth) testedSouth = true;
      }
      expect(testedSouth, `${c.id} never completed a South right turn`).toBe(true);
    }
  });

  it('recovers automatically when a vehicle starts pinched against a T-junction corner curb', () => {
    clearVehicleNavCache();
    const preset = PRESETS.city_grid;
    const idle = { throttle: 0, brake: 0, steer: 0 };

    // Recreate a tightly pinched right-turn pose against the g_tn west corner curb
    // (nose angled SSE right next to x=350 curb fillet, heading into the boundary)
    let v = makeVehicle({
      id: 'pinched_pickup',
      typeId: 'pickup',
      x: 360,
      y: 138,
      heading: 165,
      speed: 90,
      driveMode: 'auto',
      isRunning: true,
      targetSpeed: 110,
    });

    const startX = v.x;
    const startY = v.y;
    let sawOffRoad = false;
    let stallFrames = 0;
    let maxStall = 0;
    let maxMoved = 0;

    for (let i = 0; i < 100; i++) {
      const prevX = v.x;
      const prevY = v.y;
      const res = stepVehicle(v, 0.04, idle, preset, [], undefined, () => 0.99);
      v = res.vehicle;
      if (res.feedback.blockedBy === 'off_road') sawOffRoad = true;
      const moved = Math.hypot(v.x - prevX, v.y - prevY);
      stallFrames = moved < 0.25 ? stallFrames + 1 : 0;
      maxStall = Math.max(maxStall, stallFrames);
      maxMoved = Math.max(maxMoved, Math.hypot(v.x - startX, v.y - startY));
    }

    expect(sawOffRoad).toBe(true); // Actually pinched the curb
    expect(maxStall).toBeLessThan(10); // Freed itself quickly without deadlocking
    expect(maxMoved).toBeGreaterThan(80); // Resumed driving cleanly along the road
  });

  it('prevents long rigs from gridlocking with entering and following traffic on roundabouts', () => {
    const tiles: PlacedTile[] = [
      { id: 'rb', typeId: 'roundabout_standard', gridX: 0, gridY: 0, rotation: 0, zIndex: 1, endBlocked: true },
      { id: 'w1', typeId: 'straight', gridX: -1, gridY: 1, rotation: 90, zIndex: 2, middleLineType: 'divided' },
      { id: 's_cv', typeId: 'curve_standard', gridX: 1, gridY: 3, rotation: 270, zIndex: 3, middleLineType: 'double_yellow' },
      { id: 's_w1', typeId: 'straight', gridX: 0, gridY: 3, rotation: 90, zIndex: 4, middleLineType: 'double_yellow' },
      { id: 's_w2', typeId: 'straight', gridX: -1, gridY: 3, rotation: 90, zIndex: 5, middleLineType: 'double_yellow' },
    ];
    const idle = { throttle: 0, brake: 0, steer: 0 };

    for (const rigType of ['semi_truck', 'tanker'] as const) {
      clearVehicleNavCache();
      const ang = ((225 - 90) * Math.PI) / 180;
      const sAng = ang + 0.65;
      let vehicles: PlacedVehicle[] = [
        makeVehicle({
          id: 'rig',
          typeId: rigType,
          x: 240 + 152 * Math.cos(ang),
          y: 240 + 152 * Math.sin(ang),
          heading: ((Math.atan2(Math.sin(ang), Math.cos(ang)) * 180) / Math.PI + 360) % 360,
          speed: 65,
          targetSpeed: 115,
          driveMode: 'auto',
          isRunning: true,
        }),
        makeVehicle({
          id: 'sedan',
          typeId: 'sedan',
          x: 240 + 158 * Math.cos(sAng),
          y: 240 + 158 * Math.sin(sAng),
          heading: ((Math.atan2(Math.sin(sAng), Math.cos(sAng)) * 180) / Math.PI + 360) % 360,
          speed: 95,
          targetSpeed: 160,
          driveMode: 'auto',
          isRunning: true,
        }),
        makeVehicle({
          id: 'pickup',
          typeId: 'pickup',
          x: 240 + 25,
          y: 240 + 235,
          heading: 0,
          speed: 85,
          targetSpeed: 130,
          driveMode: 'auto',
          isRunning: true,
        }),
      ];

      let rigMaxRxInSouthLeg = -Infinity;
      const stalled = new Map<string, number>();

      for (let f = 0; f < 220; f++) {
        const next: PlacedVehicle[] = [];
        for (const v of vehicles) {
          const others = vehicles.filter((o) => o.id !== v.id);
          const res = stepVehicle(v, 0.04, idle, tiles, others, undefined, () => (v.id === 'rig' ? 0 : 0.99));
          const moved = Math.hypot(res.vehicle.x - v.x, res.vehicle.y - v.y);
          const st = moved < 0.25 && f > 5 ? (stalled.get(v.id) ?? 0) + 1 : 0;
          stalled.set(v.id, st);

          if (v.id === 'rig' && res.vehicle.y > 240 + 145 && res.vehicle.y < 240 + 245 && res.vehicle.x > 180 && res.vehicle.x < 300) {
            rigMaxRxInSouthLeg = Math.max(rigMaxRxInSouthLeg, res.vehicle.x - 240);
          }

          if (res.feedback.blockedBy === 'vehicle_collision') {
            expect(
              st,
              `${rigType} scenario deadlocked ${v.id} at (${res.vehicle.x.toFixed(1)}, ${res.vehicle.y.toFixed(1)})`
            ).toBeLessThan(35);
          }
          next.push(res.vehicle);
        }
        vehicles = next;
      }

      // Rig must exit cleanly on the outbound (West, x < 240) side of the South leg
      expect(rigMaxRxInSouthLeg).toBeLessThan(-10);
      // Both rig and following sedan cleared out of the roundabout exit mouth
      const rig = vehicles.find((v) => v.id === 'rig')!;
      expect(rig.y).toBeGreaterThan(480);
    }
  });

  it('transitions long rigs straight across divided-median roundabout seams and passes safely on curves', () => {
    const tiles = PRESETS.dual_roundabout_avenue;
    const idle = { throttle: 0, brake: 0, steer: 0 };

    // 1. Divided median boulevard -> roundabout entries in both directions (tanker W into dr_w, semi E into dr_e)
    clearVehicleNavCache();
    let tanker = makeVehicle({
      id: 't_west',
      typeId: 'tanker',
      x: 515,
      y: 369,
      heading: 270,
      speed: 80,
      targetSpeed: 125,
      driveMode: 'auto',
      isRunning: true,
    });
    let semi = makeVehicle({
      id: 's_east',
      typeId: 'semi_truck',
      x: 920,
      y: 431,
      heading: 90,
      speed: 85,
      targetSpeed: 130,
      driveMode: 'auto',
      isRunning: true,
    });

    for (let f = 0; f < 25; f++) {
      const rt = stepVehicle(tanker, 0.04, idle, tiles, [], undefined, () => 0);
      const rs = stepVehicle(semi, 0.04, idle, tiles, [], undefined, () => 0);
      tanker = rt.vehicle;
      semi = rs.vehicle;
      expect(rt.feedback.blockedBy).toBeUndefined();
      expect(rs.feedback.blockedBy).toBeUndefined();
      // Must hold exact lane centerline while crossing the divided-median straight leg (zero inward yaw)
      if (tanker.x > 432) expect(Math.abs(tanker.y - 369)).toBeLessThan(1.5);
      if (semi.x < 1008) expect(Math.abs(semi.y - 431)).toBeLessThan(1.5);
    }

    // 2. Opposing tanker (outer lane) and semi_truck (inner lane) passing cleanly on dr_ne curve
    clearVehicleNavCache();
    let outerTanker = makeVehicle({
      id: 'outer_t',
      typeId: 'tanker',
      x: 1060,
      y: 105,
      heading: 90,
      speed: 70,
      targetSpeed: 120,
      driveMode: 'auto',
      isRunning: true,
    });
    let innerSemi = makeVehicle({
      id: 'inner_s',
      typeId: 'semi_truck',
      x: 1225,
      y: 220,
      heading: 0,
      speed: 70,
      targetSpeed: 120,
      driveMode: 'auto',
      isRunning: true,
    });

    for (let f = 0; f < 100; f++) {
      const rt = stepVehicle(outerTanker, 0.04, idle, tiles, [innerSemi], undefined, () => 0);
      const rs = stepVehicle(innerSemi, 0.04, idle, tiles, [rt.vehicle], undefined, () => 0);
      outerTanker = rt.vehicle;
      innerSemi = rs.vehicle;
      expect(rt.feedback.blockedBy).toBeUndefined();
      expect(rs.feedback.blockedBy).toBeUndefined();
    }
    expect(outerTanker.y).toBeGreaterThan(220);
    expect(innerSemi.x).toBeLessThan(1060);
  });

  it('proactively detects and bypasses a stopped or stuck vehicle before reaching it', () => {
    clearVehicleNavCache();
    const road: PlacedTile[] = Array.from({ length: 6 }, (_, i) => ({
      id: `bp_${i}`,
      typeId: 'straight',
      gridX: 0,
      gridY: i,
      rotation: 0,
      zIndex: i + 1,
    }));
    const idle = { throttle: 0, brake: 0, steer: 0 };
    const stoppedCar = makeVehicle({
      id: 'stopped_car',
      typeId: 'sedan',
      x: 105,
      y: 520,
      heading: 0,
      speed: 0,
      isRunning: false,
      driveMode: 'manual',
    });
    // Even a slower truck (no speed advantage over normal traffic) must bypass a stopped obstacle early
    let approver = makeVehicle({
      id: 'truck_bypass',
      typeId: 'heavy_truck',
      x: 105,
      y: 740,
      heading: 0,
      speed: 75,
      driveMode: 'auto',
      isRunning: true,
      targetSpeed: 80,
    });

    let sawBypass = false;
    let enteredLeftLane = false;
    let everCollided = false;

    for (let f = 0; f < 140; f++) {
      const res = stepVehicle(approver, 0.04, idle, road, [stoppedCar]);
      approver = res.vehicle;
      if (isVehicleBypassing(approver.id)) sawBypass = true;
      if (approver.x < 68) enteredLeftLane = true;
      if (res.feedback.blockedBy === 'vehicle_collision') everCollided = true;
    }

    expect(sawBypass).toBe(true);
    expect(enteredLeftLane).toBe(true);
    expect(everCollided).toBe(false); // Bypassed cleanly BEFORE ever colliding or stopping!
    expect(approver.y).toBeLessThan(400); // Passed well ahead of the stopped car
    expect(approver.x).toBeGreaterThan(92); // Merged back into the right lane
  });

  it('uses intelligent forward/backward maneuvers and turnarounds when completely trapped behind blocked lanes', () => {
    clearVehicleNavCache();
    const road: PlacedTile[] = Array.from({ length: 6 }, (_, i) => ({
      id: `ut_${i}`,
      typeId: 'straight',
      gridX: 0,
      gridY: i,
      rotation: 0,
      zIndex: i + 1,
    }));
    const idle = { throttle: 0, brake: 0, steer: 0 };

    // Both lanes blocked ahead by stopped cars so bypass is impossible
    const blockRight = makeVehicle({
      id: 'blk_r',
      typeId: 'sedan',
      x: 105,
      y: 440,
      heading: 0,
      speed: 0,
      isRunning: false,
      driveMode: 'manual',
    });
    const blockLeft = makeVehicle({
      id: 'blk_l',
      typeId: 'sedan',
      x: 55,
      y: 440,
      heading: 180,
      speed: 0,
      isRunning: false,
      driveMode: 'manual',
    });
    let trapped = makeVehicle({
      id: 'trapped',
      typeId: 'sedan',
      x: 105,
      y: 515,
      heading: 0,
      speed: 40,
      driveMode: 'auto',
      isRunning: true,
      targetSpeed: 110,
    });

    const sawPhases = new Set<string>();
    let sawReverse = false;
    let sawStuck = false;
    let turnedSouth = false;

    for (let f = 0; f < 180; f++) {
      const res = stepVehicle(trapped, 0.04, idle, road, [blockRight, blockLeft]);
      trapped = res.vehicle;
      if (isVehicleStuck(trapped.id)) sawStuck = true;
      const phase = getVehicleUnstuckPhase(trapped.id);
      if (phase) sawPhases.add(phase);
      if (trapped.speed < -5) sawReverse = true;
      if (Math.abs(trapped.heading - 180) < 35) turnedSouth = true;
    }

    expect(sawStuck).toBe(true);
    expect(sawReverse).toBe(true); // Executed intelligent backup maneuver
    expect(sawPhases.size).toBeGreaterThanOrEqual(2); // Escalated through multiple unstuck methods
    expect(turnedSouth).toBe(true); // Turned around to escape the blocked road
    expect(trapped.y).toBeGreaterThan(560); // Actually driving away cleanly!
  });

  it('prevents multi-vehicle jackknife knots and deadlocks on dual_roundabout_avenue (6 converging vehicles)', () => {
    clearVehicleNavCache();
    const tiles = PRESETS.dual_roundabout_avenue;
    const idle = { throttle: 0, brake: 0, steer: 0 };

    // Recreate the exact SW roundabout convergence from image_bb67ede0.png:
    // dr_w centered at (240, 400), dr_sw curve feeding North into dr_w South leg at (265, 640)
    let vehicles: PlacedVehicle[] = [
      makeVehicle({
        id: 'tanker_ring',
        typeId: 'tanker',
        x: 240 - 30,
        y: 400 + 148,
        heading: 105,
        speed: 45,
        targetSpeed: 105,
        driveMode: 'auto',
        isRunning: true,
      }),
      makeVehicle({
        id: 'sedan_ring',
        typeId: 'sedan',
        x: 240 - 110,
        y: 400 + 115,
        heading: 140,
        speed: 65,
        targetSpeed: 120,
        driveMode: 'auto',
        isRunning: true,
      }),
      makeVehicle({
        id: 'pickup_ring',
        typeId: 'pickup',
        x: 240 - 150,
        y: 400 + 42,
        heading: 165,
        speed: 60,
        targetSpeed: 115,
        driveMode: 'auto',
        isRunning: true,
      }),
      makeVehicle({
        id: 'heavy_ring',
        typeId: 'heavy_truck',
        x: 240 - 152,
        y: 400 - 45,
        heading: 195,
        speed: 50,
        targetSpeed: 105,
        driveMode: 'auto',
        isRunning: true,
      }),
      makeVehicle({
        id: 'semi_enter',
        typeId: 'semi_truck',
        x: 270,
        y: 668,
        heading: 345,
        speed: 55,
        targetSpeed: 110,
        driveMode: 'auto',
        isRunning: true,
      }),
      makeVehicle({
        id: 'sports_north',
        typeId: 'sports_car',
        x: 215,
        y: 130,
        heading: 180,
        speed: 95,
        targetSpeed: 145,
        driveMode: 'auto',
        isRunning: true,
      }),
    ];

    const startPositions = new Map(vehicles.map((v) => [v.id, { x: v.x, y: v.y }]));
    const maxDist = new Map<string, number>();
    const stallStreak = new Map<string, number>();
    let sawRoundaboutReverseWiggle = false;

    for (let f = 0; f < 900; f++) {
      const next: PlacedVehicle[] = [];
      for (const v of vehicles) {
        const others = vehicles.filter((o) => o.id !== v.id);
        const rVal = ((f * 7 + v.id.charCodeAt(0) * 13) % 100) / 100;
        const res = stepVehicle(v, 0.04, idle, tiles, others, undefined, () => rVal);
        const nv = res.vehicle;

        // No vehicle queued inside dr_w roundabout should ever switch into sideways reverse-wiggle unstuck mode
        const dCenter = Math.hypot(nv.x - 240, nv.y - 400);
        const phase = getVehicleUnstuckPhase(nv.id);
        if (dCenter < 185 && (phase === 'reverse_left' || phase === 'reverse_right')) {
          sawRoundaboutReverseWiggle = true;
        }

        const moved = Math.hypot(nv.x - v.x, nv.y - v.y);
        const streak = moved < 0.2 && f > 20 ? (stallStreak.get(nv.id) ?? 0) + 1 : 0;
        stallStreak.set(nv.id, streak);
        expect(
          streak,
          `Vehicle ${nv.id} permanently deadlocked at (${nv.x.toFixed(1)}, ${nv.y.toFixed(1)}) h=${nv.heading.toFixed(1)} frame=${f}`
        ).toBeLessThan(180);

        const sp = startPositions.get(nv.id)!;
        maxDist.set(nv.id, Math.max(maxDist.get(nv.id) ?? 0, Math.hypot(nv.x - sp.x, nv.y - sp.y)));
        next.push(nv);
      }
      vehicles = next;
    }

    expect(sawRoundaboutReverseWiggle).toBe(false);
    // Every single vehicle must make substantial forward progress around the network
    for (const v of vehicles) {
      expect(maxDist.get(v.id) ?? 0, `${v.id} barely moved`).toBeGreaterThan(220);
    }
  });

  it('recovers wrong-way vehicles trapped inside a roundabout by reversing/turning to free CCW routes (image_6d2bf5d0)', () => {
    clearVehicleNavCache();
    const tiles = PRESETS.dual_roundabout_avenue;
    const idle = { throttle: 0, brake: 0, steer: 0 };

    // Exact wrong-way knot from image_6d2bf5d0.png on dr_w (centered at 240, 400):
    // 4 vehicles inside the ring facing CW (wrongWay=true), plus red car in South exit mouth & white semi entering
    let vehicles: PlacedVehicle[] = [
      makeVehicle({
        id: 'yellow_heavy',
        typeId: 'heavy_truck',
        x: 138,
        y: 478,
        heading: 325, // Facing NW = wrong way!
        speed: 0,
        targetSpeed: 105,
        driveMode: 'auto',
        isRunning: true,
        respectOneWay: true,
      }),
      makeVehicle({
        id: 'grey_pickup',
        typeId: 'pickup',
        x: 202,
        y: 534,
        heading: 348, // Facing NNW = wrong way!
        speed: 0,
        targetSpeed: 115,
        driveMode: 'auto',
        isRunning: true,
        respectOneWay: true,
      }),
      makeVehicle({
        id: 'cream_sedan',
        typeId: 'sedan',
        x: 245,
        y: 552,
        heading: 225, // Facing SW = wrong way!
        speed: 0,
        targetSpeed: 115,
        driveMode: 'auto',
        isRunning: true,
        respectOneWay: true,
      }),
      makeVehicle({
        id: 'blue_tanker',
        typeId: 'tanker',
        x: 288,
        y: 525,
        heading: 208, // Facing SSW = wrong way!
        speed: 0,
        targetSpeed: 105,
        driveMode: 'auto',
        isRunning: true,
        respectOneWay: true,
      }),
      makeVehicle({
        id: 'red_car',
        typeId: 'sports_car',
        x: 215,
        y: 615,
        heading: 0, // Facing North in outbound South exit lane
        speed: 0,
        targetSpeed: 125,
        driveMode: 'auto',
        isRunning: true,
        respectOneWay: true,
      }),
      makeVehicle({
        id: 'white_semi',
        typeId: 'semi_truck',
        x: 268,
        y: 668,
        heading: 0, // Entering from dr_sw
        speed: 0,
        targetSpeed: 110,
        driveMode: 'auto',
        isRunning: true,
        respectOneWay: true,
      }),
    ];

    const startPositions = new Map(vehicles.map((v) => [v.id, { x: v.x, y: v.y }]));
    const maxDist = new Map<string, number>();
    let lastWrongWay: Record<string, boolean> = {};

    for (let f = 0; f < 550; f++) {
      const res = stepAllVehicles(
        vehicles,
        0.04,
        () => idle,
        tiles,
        undefined,
        () => ((f * 11) % 100) / 100
      );
      vehicles = res.vehicles;
      for (const v of vehicles) {
        lastWrongWay[v.id] = res.feedbackById[v.id]?.wrongWay ?? false;
        const sp = startPositions.get(v.id)!;
        maxDist.set(v.id, Math.max(maxDist.get(v.id) ?? 0, Math.hypot(v.x - sp.x, v.y - sp.y)));
      }
    }

    // Yellow heavy_truck, grey pickup, cream sedan, and blue tanker must ALL clear wrongWay & move substantially!
    for (const id of ['yellow_heavy', 'grey_pickup', 'cream_sedan', 'blue_tanker']) {
      expect(lastWrongWay[id], `${id} stayed stuck facing wrong way`).toBe(false);
      expect(maxDist.get(id) ?? 0, `${id} stayed frozen in roundabout`).toBeGreaterThan(200);
    }
    for (const v of vehicles) {
      expect(maxDist.get(v.id) ?? 0, `${v.id} barely moved`).toBeGreaterThan(150);
    }
  });

  it('frees overlapping and wrong-way roundabout jams car by car via stepAllVehicles (image_4a68107d)', () => {
    clearVehicleNavCache();
    const tiles = PRESETS.dual_roundabout_avenue;
    const idle = { throttle: 0, brake: 0, steer: 0 };

    // Exact overlapping pileup from image_4a68107d.png at 60fps (dt=0.016):
    // yellow_heavy wrong-way nose-to-nose with blue_tanker; cream_sedan overlapping white_semi!
    let vehicles: PlacedVehicle[] = [
      makeVehicle({
        id: 'yellow_heavy',
        typeId: 'heavy_truck',
        x: 142,
        y: 492,
        heading: 328,
        speed: 0,
        targetSpeed: 105,
        driveMode: 'auto',
        isRunning: true,
        respectOneWay: true,
      }),
      makeVehicle({
        id: 'blue_tanker',
        typeId: 'tanker',
        x: 108,
        y: 430,
        heading: 175,
        speed: 0,
        targetSpeed: 105,
        driveMode: 'auto',
        isRunning: true,
        respectOneWay: true,
      }),
      makeVehicle({
        id: 'red_car',
        typeId: 'sports_car',
        x: 122,
        y: 342,
        heading: 215,
        speed: 0,
        targetSpeed: 125,
        driveMode: 'auto',
        isRunning: true,
        respectOneWay: true,
      }),
      makeVehicle({
        id: 'cream_sedan',
        typeId: 'sedan',
        x: 162,
        y: 288,
        heading: 240,
        speed: 0,
        targetSpeed: 115,
        driveMode: 'auto',
        isRunning: true,
        respectOneWay: true,
      }),
      makeVehicle({
        id: 'white_semi',
        typeId: 'semi_truck',
        x: 222,
        y: 262,
        heading: 270,
        speed: 0,
        targetSpeed: 110,
        driveMode: 'auto',
        isRunning: true,
        respectOneWay: true,
      }),
      makeVehicle({
        id: 'grey_pickup',
        typeId: 'pickup',
        x: 210,
        y: 128,
        heading: 200,
        speed: 0,
        targetSpeed: 115,
        driveMode: 'auto',
        isRunning: true,
        respectOneWay: true,
      }),
    ];

    const startPositions = new Map(vehicles.map((v) => [v.id, { x: v.x, y: v.y }]));
    const maxDist = new Map<string, number>();
    let finalFeedback: Record<string, { wrongWay: boolean; collidingVehicleIds: string[] }> = {};

    for (let f = 0; f < 420; f++) {
      const res = stepAllVehicles(vehicles, 0.016, () => idle, tiles, undefined, () => ((f * 13) % 100) / 100);
      vehicles = res.vehicles;
      finalFeedback = res.feedbackById;
      for (const v of vehicles) {
        const sp = startPositions.get(v.id)!;
        maxDist.set(v.id, Math.max(maxDist.get(v.id) ?? 0, Math.hypot(v.x - sp.x, v.y - sp.y)));
      }
    }

    // All wrong-way warnings and overlapping red-box collisions must be completely cleared!
    for (const v of vehicles) {
      expect(finalFeedback[v.id]?.wrongWay, `${v.id} still wrongWay`).toBe(false);
      expect(finalFeedback[v.id]?.collidingVehicleIds.length ?? 0, `${v.id} still overlapping`).toBe(0);
      expect(maxDist.get(v.id) ?? 0, `${v.id} stayed stuck in pileup`).toBeGreaterThan(100);
    }
  });

  it('bypasses a stopped vehicle inside a roundabout via the empty left (inner) ring lane and merges back out', () => {
    clearVehicleNavCache();
    const tiles = PRESETS.dual_roundabout_avenue;
    const idle = { throttle: 0, brake: 0, steer: 0 };

    // Stopped heavy_truck blocking the west outer lane of dr_w (center 240, 400)
    const blocker = makeVehicle({
      id: 'rb_blocker',
      typeId: 'heavy_truck',
      x: 88,
      y: 400,
      heading: 180,
      speed: 0,
      targetSpeed: 0,
      driveMode: 'auto',
      isRunning: false,
      respectOneWay: true,
    });
    // Approaching sedan in the NW outer lane with the inner ring lane (r=122) completely empty
    const runner = makeVehicle({
      id: 'rb_runner',
      typeId: 'sedan',
      x: 128,
      y: 288,
      heading: 225,
      speed: 75,
      targetSpeed: 115,
      driveMode: 'auto',
      isRunning: true,
      respectOneWay: true,
    });

    let vehicles = [blocker, runner];
    let sawBypass = false;
    let minR = Infinity;
    let passedSouth = false;
    let mergedBackOut = false;

    for (let f = 0; f < 320; f++) {
      const res = stepAllVehicles(vehicles, 0.025, () => idle, tiles, undefined, () => 0.75);
      vehicles = res.vehicles;
      const rv = vehicles.find((v) => v.id === 'rb_runner')!;
      const fb = res.feedbackById['rb_runner'];
      expect(fb?.collidingVehicleIds.length ?? 0, `collision at frame ${f}`).toBe(0);

      const r = Math.hypot(rv.x - 240, rv.y - 400);
      if (isVehicleBypassing('rb_runner')) sawBypass = true;
      if (r < minR) minR = r;
      if (rv.y > 460) {
        passedSouth = true;
        if (r > 144) mergedBackOut = true;
      }
    }

    expect(sawBypass).toBe(true);
    expect(minR).toBeLessThan(138);
    expect(passedSouth).toBe(true);
    expect(mergedBackOut).toBe(true);
  });

  it('executes a demi-tour onto the inverse road lane when persistently blocked on a two-way road', () => {
    clearVehicleNavCache();
    const tiles: PlacedTile[] = [
      { id: 'd1', typeId: 'straight', gridX: 0, gridY: 0, rotation: 0, zIndex: 1 },
      { id: 'd2', typeId: 'straight', gridX: 0, gridY: 1, rotation: 0, zIndex: 2 },
      { id: 'd3', typeId: 'straight', gridX: 0, gridY: 2, rotation: 0, zIndex: 3 },
      { id: 'd4', typeId: 'straight', gridX: 0, gridY: 3, rotation: 0, zIndex: 4 },
      { id: 'd5', typeId: 'straight', gridX: 0, gridY: 4, rotation: 0, zIndex: 5 },
    ];
    const idle = { throttle: 0, brake: 0, steer: 0 };

    // Both lanes blocked ahead so left bypass is impossible; inverse lane behind is completely clear
    const blockerRight = makeVehicle({
      id: 'blk_r',
      typeId: 'heavy_truck',
      x: 105,
      y: 300,
      heading: 0,
      speed: 0,
      targetSpeed: 0,
      driveMode: 'manual',
      isRunning: false,
    });
    const blockerLeft = makeVehicle({
      id: 'blk_l',
      typeId: 'heavy_truck',
      x: 55,
      y: 300,
      heading: 180,
      speed: 0,
      targetSpeed: 0,
      driveMode: 'manual',
      isRunning: false,
    });
    const trapped = makeVehicle({
      id: 'trapped_car',
      typeId: 'sedan',
      x: 105,
      y: 410,
      heading: 0,
      speed: 40,
      targetSpeed: 100,
      driveMode: 'auto',
      isRunning: true,
    });

    let vehicles = [blockerRight, blockerLeft, trapped];
    let didDemiTour = false;
    let maxSouthY = 0;

    for (let f = 0; f < 220; f++) {
      const res = stepAllVehicles(vehicles, 0.025, () => idle, tiles, undefined, () => 0.5);
      vehicles = res.vehicles;
      const tv = vehicles.find((v) => v.id === 'trapped_car')!;
      if (Math.abs(tv.heading - 180) < 35) {
        didDemiTour = true;
      }
      if (tv.y > maxSouthY) maxSouthY = tv.y;
    }

    expect(didDemiTour).toBe(true);
    expect(maxSouthY).toBeGreaterThan(500);
  });

  it('recovers smoothly from a sideways-twisted roundabout bypass pileup without nose-diving into the island (image_0c330625)', () => {
    clearVehicleNavCache();
    const tiles = PRESETS.dual_roundabout_avenue;
    const idle = { throttle: 0, brake: 0, steer: 0 };

    // Exact layout from image_0c330625.png on dr_w (center 240, 400):
    // cream_sedan twisted 90° East straight into the island; red_car inside inner lane;
    // blue_tanker overlapping yellow_heavy in outer lane; grey_pickup & white_semi behind.
    let vehicles: PlacedVehicle[] = [
      makeVehicle({
        id: 'white_semi',
        typeId: 'semi_truck',
        x: 158,
        y: 266,
        heading: 215,
        speed: 0,
        targetSpeed: 110,
        driveMode: 'auto',
        isRunning: true,
        respectOneWay: true,
      }),
      makeVehicle({
        id: 'grey_pickup',
        typeId: 'pickup',
        x: 112,
        y: 348,
        heading: 160,
        speed: 0,
        targetSpeed: 115,
        driveMode: 'auto',
        isRunning: true,
        respectOneWay: true,
      }),
      makeVehicle({
        id: 'cream_sedan',
        typeId: 'sedan',
        x: 118,
        y: 396,
        heading: 90, // Twisted 90° straight into the center island!
        speed: 0,
        targetSpeed: 115,
        driveMode: 'auto',
        isRunning: true,
        respectOneWay: true,
      }),
      makeVehicle({
        id: 'blue_tanker',
        typeId: 'tanker',
        x: 88,
        y: 444,
        heading: 175,
        speed: 0,
        targetSpeed: 105,
        driveMode: 'auto',
        isRunning: true,
        respectOneWay: true,
      }),
      makeVehicle({
        id: 'red_car',
        typeId: 'sports_car',
        x: 118,
        y: 454,
        heading: 175,
        speed: 0,
        targetSpeed: 125,
        driveMode: 'auto',
        isRunning: true,
        respectOneWay: true,
      }),
      makeVehicle({
        id: 'yellow_heavy',
        typeId: 'heavy_truck',
        x: 112,
        y: 500,
        heading: 145,
        speed: 0,
        targetSpeed: 105,
        driveMode: 'auto',
        isRunning: true,
        respectOneWay: true,
      }),
    ];

    const startPositions = new Map(vehicles.map((v) => [v.id, { x: v.x, y: v.y }]));
    const maxDist = new Map<string, number>();
    let finalFeedback: Record<string, { wrongWay: boolean; collidingVehicleIds: string[] }> = {};

    for (let f = 0; f < 420; f++) {
      const res = stepAllVehicles(vehicles, 0.02, () => idle, tiles, undefined, () => ((f * 7) % 100) / 100);
      vehicles = res.vehicles;
      finalFeedback = res.feedbackById;
      for (const v of vehicles) {
        const sp = startPositions.get(v.id)!;
        maxDist.set(v.id, Math.max(maxDist.get(v.id) ?? 0, Math.hypot(v.x - sp.x, v.y - sp.y)));
      }
    }

    // Twisted sedan must align back CCW, all red-box overlaps must clear, and every vehicle must move out
    for (const v of vehicles) {
      expect(finalFeedback[v.id]?.wrongWay, `${v.id} still wrongWay`).toBe(false);
      expect(finalFeedback[v.id]?.collidingVehicleIds.length ?? 0, `${v.id} still overlapping`).toBe(0);
      expect(maxDist.get(v.id) ?? 0, `${v.id} stayed stuck`).toBeGreaterThan(120);
    }

    // Verify a sedan bypassing a stopped truck in a roundabout NEVER turns perpendicular (>40°) into the island
    clearVehicleNavCache();
    const blocker = makeVehicle({
      id: 'b1',
      typeId: 'heavy_truck',
      x: 88,
      y: 400,
      heading: 180,
      speed: 0,
      targetSpeed: 0,
      driveMode: 'auto',
      isRunning: false,
    });
    const bypasser = makeVehicle({
      id: 'p1',
      typeId: 'sedan',
      x: 128,
      y: 288,
      heading: 225,
      speed: 75,
      targetSpeed: 115,
      driveMode: 'auto',
      isRunning: true,
    });
    let pair = [blocker, bypasser];
    let minCcwDot = 1;
    let sawBypassFrames = 0;
    for (let f = 0; f < 160; f++) {
      const res = stepAllVehicles(pair, 0.025, () => idle, tiles, undefined, () => 0.75);
      pair = res.vehicles;
      const pv = pair.find((v) => v.id === 'p1')!;
      if (isVehicleBypassing('p1')) {
        sawBypassFrames++;
        const rx = pv.x - 240;
        const ry = pv.y - 400;
        const r = Math.hypot(rx, ry);
        const ccwX = ry / r;
        const ccwY = -rx / r;
        const rad = (pv.heading * Math.PI) / 180;
        const fwdX = Math.sin(rad);
        const fwdY = -Math.cos(rad);
        minCcwDot = Math.min(minCcwDot, fwdX * ccwX + fwdY * ccwY);
      }
    }
    expect(sawBypassFrames).toBeGreaterThan(10);
    expect(minCcwDot).toBeGreaterThan(0.8); // Never twists >36° off CCW tangent during lane change!
  });
});

