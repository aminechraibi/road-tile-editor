export type VehicleTypeId =
  | 'sedan'
  | 'sports_car'
  | 'suv'
  | 'pickup'
  | 'box_truck'
  | 'heavy_truck'
  | 'semi_truck'
  | 'tanker';

export type VehicleCategory = 'passenger' | 'utility' | 'commercial' | 'heavy';

export interface VehicleDefinition {
  id: VehicleTypeId;
  name: string;
  category: VehicleCategory;
  description: string;
  svgPath: string;
  svgWidth: number;
  svgHeight: number;
  /**
   * Rotation in degrees applied to the raw SVG asset so its nose points North (-Y)
   * when the vehicle heading is 0 degrees.
   */
  baseRotation: 0 | 180;
  /** Width across the lane in SVG world pixels (lane is 50px on standard road). */
  width: number;
  /** Length front-to-back in SVG world pixels. */
  length: number;
  /** Top forward speed in px/s. */
  maxSpeed: number;
  /** Top reverse speed in px/s (positive magnitude). */
  maxReverseSpeed: number;
  /** Forward acceleration rate in px/s^2. */
  acceleration: number;
  /** Natural coasting deceleration in px/s^2 when neither throttle nor brake is pressed. */
  deceleration: number;
  /** Active braking deceleration in px/s^2. */
  brakeDeceleration: number;
  /** Steering turn rate in deg/s at nominal cruising speed. */
  turnRate: number;
  /** Accent swatch color used in UI chips and fallbacks. */
  accentColor: string;
  /** Inset applied to collision box edges so side mirrors don't trigger unfair hits. */
  collisionInset: number;
}

export type VehicleDriveMode = 'manual' | 'auto';
export type VehicleLaneSide = 'right' | 'left';

export interface PlacedVehicle {
  id: string;
  typeId: VehicleTypeId;
  label?: string;
  /** Center X coordinate in SVG canvas space (same space as tile gridX * CELL_SIZE). */
  x: number;
  /** Center Y coordinate in SVG canvas space (same space as tile gridY * CELL_SIZE). */
  y: number;
  /** Heading in degrees: 0 = North (-Y), 90 = East (+X), 180 = South (+Y), 270 = West (-X). */
  heading: number;
  /** Current signed speed in px/s (>0 forward, <0 reverse). */
  speed: number;
  /** Configured cruise/target speed magnitude in px/s for auto-drive and Start button. */
  targetSpeed: number;
  /** Whether the vehicle engine/movement simulation is active. */
  isRunning: boolean;
  /** Manual steering/throttle or connected-road auto-follow. */
  driveMode: VehicleDriveMode;
  /** Preferred lane side relative to travel direction (right = standard RHT). */
  laneSide: VehicleLaneSide;
  /** Enforce painted one-way arrows when driving. */
  respectOneWay: boolean;
  /** Optional user-configured maximum speed override (px/s). */
  maxSpeedOverride?: number;
  /** Render ordering layer. */
  zIndex: number;
}

export interface VehicleControlInput {
  throttle: number; // 0..1
  brake: number; // 0..1
  steer: number; // -1 (left) .. +1 (right)
  handbrake?: boolean;
}

export type RoadSurfaceKind = 'road' | 'curve' | 'intersection' | 'roundabout' | 'parking';

export interface VehicleRuntimeFeedback {
  onSurface: boolean;
  surfaceKind?: RoadSurfaceKind;
  wrongWay: boolean;
  blockedBy?: 'off_road' | 'median' | 'barricade' | 'vehicle_collision' | 'one_way' | 'dead_end';
  collidingVehicleIds: string[];
  braking: boolean;
}
