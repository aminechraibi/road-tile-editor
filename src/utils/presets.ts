import { PlacedTile } from '../types/road';

export interface PresetOption {
  id: string;
  label: string;
}

export const PRESET_OPTIONS: PresetOption[] = [
  { id: 'city_loop', label: 'City Outer Loop & Roundabout' },
  { id: 'city_grid', label: 'Downtown City Grid (Intersections)' },
  { id: 'dual_roundabout_avenue', label: 'Twin Roundabout Boulevard' },
  { id: 'grand_circuit', label: 'Grand Prix Chicane Circuit' },
  { id: 'mountain_switchback', label: 'Mountain S-Curve Pass' },
  { id: 'divided_highway', label: 'Divided Highway Strip' },
  { id: 'dead_end_route', label: 'Dead-End T-Junction' },
];

export const PRESETS: Record<string, PlacedTile[]> = {
  city_loop: [
    { id: 'p1', typeId: 'straight', gridX: 2, gridY: 1, rotation: 90, zIndex: 1, middleLineType: 'double_yellow', laneMode: 'two_way' },
    { id: 'p2', typeId: 'straight', gridX: 3, gridY: 1, rotation: 90, zIndex: 2, middleLineType: 'double_yellow', laneMode: 'two_way' },
    { id: 'p3', typeId: 'curve_standard', gridX: 4, gridY: 1, rotation: 180, zIndex: 3, middleLineType: 'double_yellow' },
    { id: 'p4', typeId: 'straight', gridX: 4, gridY: 2, rotation: 0, zIndex: 4, middleLineType: 'double_yellow', laneMode: 'two_way' },
    { id: 'p5', typeId: 'straight', gridX: 4, gridY: 3, rotation: 0, zIndex: 5, middleLineType: 'double_yellow', laneMode: 'two_way' },
    { id: 'p6', typeId: 'straight', gridX: 4, gridY: 4, rotation: 0, zIndex: 6, middleLineType: 'double_yellow', laneMode: 'two_way' },
    { id: 'p7', typeId: 'curve_standard', gridX: 4, gridY: 5, rotation: 270, zIndex: 7, middleLineType: 'double_yellow' },
    { id: 'p8', typeId: 'straight', gridX: 3, gridY: 5, rotation: 90, zIndex: 8, middleLineType: 'double_yellow', laneMode: 'two_way' },
    {
      id: 'p9',
      typeId: 'roundabout_standard',
      gridX: 0,
      gridY: 4,
      rotation: 0,
      zIndex: 9,
      middleLineType: 'dashed',
      port3Blocked: true,
      port4Blocked: true,
    },
    { id: 'p10', typeId: 'straight', gridX: 1, gridY: 3, rotation: 0, zIndex: 10, middleLineType: 'double_yellow', laneMode: 'two_way' },
    { id: 'p11', typeId: 'straight', gridX: 1, gridY: 2, rotation: 0, zIndex: 11, middleLineType: 'double_yellow', laneMode: 'two_way' },
    { id: 'p12', typeId: 'curve_standard', gridX: 1, gridY: 1, rotation: 90, zIndex: 12, middleLineType: 'double_yellow' },
  ],

  city_grid: [
    // Perimeter corners
    { id: 'g_nw', typeId: 'curve_standard', gridX: 0, gridY: 0, rotation: 90, zIndex: 1, middleLineType: 'double_yellow' },
    { id: 'g_ne', typeId: 'curve_standard', gridX: 4, gridY: 0, rotation: 180, zIndex: 2, middleLineType: 'double_yellow' },
    { id: 'g_se', typeId: 'curve_standard', gridX: 4, gridY: 4, rotation: 270, zIndex: 3, middleLineType: 'double_yellow' },
    { id: 'g_sw', typeId: 'curve_standard', gridX: 0, gridY: 4, rotation: 0, zIndex: 4, middleLineType: 'double_yellow' },
    // North avenue
    { id: 'g_n1', typeId: 'straight', gridX: 1, gridY: 0, rotation: 90, zIndex: 5, middleLineType: 'double_yellow', laneMode: 'two_way' },
    { id: 'g_tn', typeId: 'junction_t', gridX: 2, gridY: 0, rotation: 90, zIndex: 6, middleLineType: 'dashed' },
    { id: 'g_n2', typeId: 'straight', gridX: 3, gridY: 0, rotation: 90, zIndex: 7, middleLineType: 'double_yellow', laneMode: 'two_way' },
    // South avenue
    { id: 'g_s1', typeId: 'straight', gridX: 1, gridY: 4, rotation: 90, zIndex: 8, middleLineType: 'double_yellow', laneMode: 'two_way' },
    { id: 'g_ts', typeId: 'junction_t', gridX: 2, gridY: 4, rotation: 270, zIndex: 9, middleLineType: 'dashed' },
    { id: 'g_s2', typeId: 'straight', gridX: 3, gridY: 4, rotation: 90, zIndex: 10, middleLineType: 'double_yellow', laneMode: 'two_way' },
    // West avenue
    { id: 'g_w1', typeId: 'straight', gridX: 0, gridY: 1, rotation: 0, zIndex: 11, middleLineType: 'double_yellow', laneMode: 'two_way' },
    { id: 'g_tw', typeId: 'junction_t', gridX: 0, gridY: 2, rotation: 0, zIndex: 12, middleLineType: 'dashed' },
    { id: 'g_w2', typeId: 'straight', gridX: 0, gridY: 3, rotation: 0, zIndex: 13, middleLineType: 'double_yellow', laneMode: 'two_way' },
    // East avenue
    { id: 'g_e1', typeId: 'straight', gridX: 4, gridY: 1, rotation: 0, zIndex: 14, middleLineType: 'double_yellow', laneMode: 'two_way' },
    { id: 'g_te', typeId: 'junction_t', gridX: 4, gridY: 2, rotation: 180, zIndex: 15, middleLineType: 'dashed' },
    { id: 'g_e2', typeId: 'straight', gridX: 4, gridY: 3, rotation: 0, zIndex: 16, middleLineType: 'double_yellow', laneMode: 'two_way' },
    // Central cross streets + 4-way intersection
    { id: 'g_cv1', typeId: 'straight', gridX: 2, gridY: 1, rotation: 0, zIndex: 17, middleLineType: 'dashed', laneMode: 'two_way' },
    { id: 'g_ch1', typeId: 'straight', gridX: 1, gridY: 2, rotation: 90, zIndex: 18, middleLineType: 'dashed', laneMode: 'two_way' },
    { id: 'g_mid', typeId: 'junction_four_way', gridX: 2, gridY: 2, rotation: 0, zIndex: 19, middleLineType: 'dashed' },
    { id: 'g_ch2', typeId: 'straight', gridX: 3, gridY: 2, rotation: 90, zIndex: 20, middleLineType: 'dashed', laneMode: 'two_way' },
    { id: 'g_cv2', typeId: 'straight', gridX: 2, gridY: 3, rotation: 0, zIndex: 21, middleLineType: 'dashed', laneMode: 'two_way' },
  ],

  dual_roundabout_avenue: [
    // Twin roundabouts
    {
      id: 'dr_w',
      typeId: 'roundabout_standard',
      gridX: 0,
      gridY: 1,
      rotation: 0,
      zIndex: 1,
      middleLineType: 'dashed',
      port4Blocked: true,
    },
    {
      id: 'dr_e',
      typeId: 'roundabout_standard',
      gridX: 6,
      gridY: 1,
      rotation: 0,
      zIndex: 2,
      middleLineType: 'dashed',
      endBlocked: true,
    },
    // Central divided median boulevard
    { id: 'dr_m1', typeId: 'straight', gridX: 3, gridY: 2, rotation: 90, zIndex: 3, middleLineType: 'divided' },
    { id: 'dr_m2', typeId: 'straight', gridX: 4, gridY: 2, rotation: 90, zIndex: 4, middleLineType: 'divided' },
    { id: 'dr_m3', typeId: 'straight', gridX: 5, gridY: 2, rotation: 90, zIndex: 5, middleLineType: 'divided' },
    // North bypass loop
    { id: 'dr_nw', typeId: 'curve_standard', gridX: 1, gridY: 0, rotation: 90, zIndex: 6, middleLineType: 'double_yellow' },
    { id: 'dr_n1', typeId: 'straight', gridX: 2, gridY: 0, rotation: 90, zIndex: 7, middleLineType: 'double_yellow', laneMode: 'two_way' },
    { id: 'dr_n2', typeId: 'straight', gridX: 3, gridY: 0, rotation: 90, zIndex: 8, middleLineType: 'double_yellow', laneMode: 'two_way' },
    { id: 'dr_n3', typeId: 'straight', gridX: 4, gridY: 0, rotation: 90, zIndex: 9, middleLineType: 'double_yellow', laneMode: 'two_way' },
    { id: 'dr_n4', typeId: 'straight', gridX: 5, gridY: 0, rotation: 90, zIndex: 10, middleLineType: 'double_yellow', laneMode: 'two_way' },
    { id: 'dr_n5', typeId: 'straight', gridX: 6, gridY: 0, rotation: 90, zIndex: 11, middleLineType: 'double_yellow', laneMode: 'two_way' },
    { id: 'dr_ne', typeId: 'curve_standard', gridX: 7, gridY: 0, rotation: 180, zIndex: 12, middleLineType: 'double_yellow' },
    // South bypass loop
    { id: 'dr_sw', typeId: 'curve_standard', gridX: 1, gridY: 4, rotation: 0, zIndex: 13, middleLineType: 'double_yellow' },
    { id: 'dr_s1', typeId: 'straight', gridX: 2, gridY: 4, rotation: 90, zIndex: 14, middleLineType: 'double_yellow', laneMode: 'two_way' },
    { id: 'dr_s2', typeId: 'straight', gridX: 3, gridY: 4, rotation: 90, zIndex: 15, middleLineType: 'double_yellow', laneMode: 'two_way' },
    { id: 'dr_s3', typeId: 'straight', gridX: 4, gridY: 4, rotation: 90, zIndex: 16, middleLineType: 'double_yellow', laneMode: 'two_way' },
    { id: 'dr_s4', typeId: 'straight', gridX: 5, gridY: 4, rotation: 90, zIndex: 17, middleLineType: 'double_yellow', laneMode: 'two_way' },
    { id: 'dr_s5', typeId: 'straight', gridX: 6, gridY: 4, rotation: 90, zIndex: 18, middleLineType: 'double_yellow', laneMode: 'two_way' },
    { id: 'dr_se', typeId: 'curve_standard', gridX: 7, gridY: 4, rotation: 270, zIndex: 19, middleLineType: 'double_yellow' },
  ],

  grand_circuit: [
    // Corners
    { id: 'gp_nw', typeId: 'curve_standard', gridX: 0, gridY: 0, rotation: 90, zIndex: 1, middleLineType: 'dashed' },
    { id: 'gp_ne', typeId: 'curve_standard', gridX: 7, gridY: 0, rotation: 180, zIndex: 2, middleLineType: 'dashed' },
    { id: 'gp_se', typeId: 'curve_standard', gridX: 7, gridY: 4, rotation: 270, zIndex: 3, middleLineType: 'dashed' },
    { id: 'gp_sw', typeId: 'curve_standard', gridX: 0, gridY: 4, rotation: 0, zIndex: 4, middleLineType: 'dashed' },
    // Backstretch with flowing chicane
    { id: 'gp_t1', typeId: 'straight', gridX: 1, gridY: 0, rotation: 90, zIndex: 5, hasMiddleLine: false, laneMode: 'one_way' },
    { id: 'gp_t2', typeId: 'straight', gridX: 2, gridY: 0, rotation: 90, zIndex: 6, middleLineType: 'dashed', bezierOffset: 26 },
    { id: 'gp_t3', typeId: 'straight', gridX: 3, gridY: 0, rotation: 90, zIndex: 7, middleLineType: 'dashed', bezierOffset: -26 },
    { id: 'gp_t4', typeId: 'straight', gridX: 4, gridY: 0, rotation: 90, zIndex: 8, hasMiddleLine: false, laneMode: 'one_way' },
    { id: 'gp_t5', typeId: 'straight', gridX: 5, gridY: 0, rotation: 90, zIndex: 9, middleLineType: 'dashed', bezierOffset: 22 },
    { id: 'gp_t6', typeId: 'straight', gridX: 6, gridY: 0, rotation: 90, zIndex: 10, hasMiddleLine: false, laneMode: 'one_way' },
    // Right sweeping sector
    { id: 'gp_e1', typeId: 'straight', gridX: 7, gridY: 1, rotation: 0, zIndex: 11, middleLineType: 'dashed' },
    { id: 'gp_e2', typeId: 'straight', gridX: 7, gridY: 2, rotation: 0, zIndex: 12, middleLineType: 'dashed', bezierOffset: 26 },
    { id: 'gp_e3', typeId: 'straight', gridX: 7, gridY: 3, rotation: 0, zIndex: 13, middleLineType: 'dashed' },
    // Main pit straight (solid line for start/finish sector)
    { id: 'gp_b1', typeId: 'straight', gridX: 1, gridY: 4, rotation: 90, zIndex: 14, middleLineType: 'solid' },
    { id: 'gp_b2', typeId: 'straight', gridX: 2, gridY: 4, rotation: 90, zIndex: 15, middleLineType: 'solid' },
    { id: 'gp_b3', typeId: 'straight', gridX: 3, gridY: 4, rotation: 90, zIndex: 16, middleLineType: 'solid' },
    { id: 'gp_b4', typeId: 'straight', gridX: 4, gridY: 4, rotation: 90, zIndex: 17, middleLineType: 'solid' },
    { id: 'gp_b5', typeId: 'straight', gridX: 5, gridY: 4, rotation: 90, zIndex: 18, middleLineType: 'solid' },
    { id: 'gp_b6', typeId: 'straight', gridX: 6, gridY: 4, rotation: 90, zIndex: 19, middleLineType: 'solid' },
    // Left climb sector
    { id: 'gp_w1', typeId: 'straight', gridX: 0, gridY: 1, rotation: 0, zIndex: 20, middleLineType: 'dashed' },
    { id: 'gp_w2', typeId: 'straight', gridX: 0, gridY: 2, rotation: 0, zIndex: 21, middleLineType: 'dashed', bezierOffset: -26 },
    { id: 'gp_w3', typeId: 'straight', gridX: 0, gridY: 3, rotation: 0, zIndex: 22, middleLineType: 'dashed' },
  ],

  mountain_switchback: [
    // Corners
    { id: 'ms_nw', typeId: 'curve_standard', gridX: 0, gridY: 0, rotation: 90, zIndex: 1, middleLineType: 'double_yellow' },
    { id: 'ms_ne', typeId: 'curve_standard', gridX: 5, gridY: 0, rotation: 180, zIndex: 2, middleLineType: 'double_yellow' },
    { id: 'ms_se', typeId: 'curve_standard', gridX: 5, gridY: 4, rotation: 270, zIndex: 3, middleLineType: 'double_yellow' },
    { id: 'ms_sw', typeId: 'curve_standard', gridX: 0, gridY: 4, rotation: 0, zIndex: 4, middleLineType: 'double_yellow' },
    // North winding ridge
    { id: 'ms_n1', typeId: 'straight', gridX: 1, gridY: 0, rotation: 90, zIndex: 5, middleLineType: 'double_yellow', bezierOffset: 26 },
    { id: 'ms_n2', typeId: 'straight', gridX: 2, gridY: 0, rotation: 90, zIndex: 6, middleLineType: 'double_yellow', bezierOffset: -26 },
    { id: 'ms_n3', typeId: 'straight', gridX: 3, gridY: 0, rotation: 90, zIndex: 7, middleLineType: 'double_yellow', bezierOffset: 26 },
    { id: 'ms_n4', typeId: 'straight', gridX: 4, gridY: 0, rotation: 90, zIndex: 8, middleLineType: 'double_yellow', bezierOffset: -26 },
    // South winding canyon
    { id: 'ms_s1', typeId: 'straight', gridX: 1, gridY: 4, rotation: 90, zIndex: 9, middleLineType: 'double_yellow', bezierOffset: -24 },
    { id: 'ms_s2', typeId: 'straight', gridX: 2, gridY: 4, rotation: 90, zIndex: 10, middleLineType: 'double_yellow', bezierOffset: 24 },
    { id: 'ms_s3', typeId: 'straight', gridX: 3, gridY: 4, rotation: 90, zIndex: 11, middleLineType: 'double_yellow', bezierOffset: -24 },
    { id: 'ms_s4', typeId: 'straight', gridX: 4, gridY: 4, rotation: 90, zIndex: 12, middleLineType: 'double_yellow', bezierOffset: 24 },
    // West climb
    { id: 'ms_w1', typeId: 'straight', gridX: 0, gridY: 1, rotation: 0, zIndex: 13, middleLineType: 'double_yellow', bezierOffset: 22 },
    { id: 'ms_w2', typeId: 'straight', gridX: 0, gridY: 2, rotation: 0, zIndex: 14, middleLineType: 'double_yellow', bezierOffset: -22 },
    { id: 'ms_w3', typeId: 'straight', gridX: 0, gridY: 3, rotation: 0, zIndex: 15, middleLineType: 'double_yellow', bezierOffset: 22 },
    // East descent
    { id: 'ms_e1', typeId: 'straight', gridX: 5, gridY: 1, rotation: 0, zIndex: 16, middleLineType: 'double_yellow', bezierOffset: -22 },
    { id: 'ms_e2', typeId: 'straight', gridX: 5, gridY: 2, rotation: 0, zIndex: 17, middleLineType: 'double_yellow', bezierOffset: 22 },
    { id: 'ms_e3', typeId: 'straight', gridX: 5, gridY: 3, rotation: 0, zIndex: 18, middleLineType: 'double_yellow', bezierOffset: -22 },
  ],

  divided_highway: [
    { id: 'h1', typeId: 'straight', gridX: 1, gridY: 2, rotation: 90, zIndex: 1, middleLineType: 'divided', endBlocked: true },
    { id: 'h2', typeId: 'straight', gridX: 2, gridY: 2, rotation: 90, zIndex: 2, middleLineType: 'divided' },
    { id: 'h3', typeId: 'straight', gridX: 3, gridY: 2, rotation: 90, zIndex: 3, middleLineType: 'divided' },
    { id: 'h4', typeId: 'straight', gridX: 4, gridY: 2, rotation: 90, zIndex: 4, middleLineType: 'divided', startBlocked: true },
  ],

  dead_end_route: [
    { id: 'd1', typeId: 'straight', gridX: 2, gridY: 1, rotation: 0, zIndex: 1, startBlocked: true, middleLineType: 'solid' },
    { id: 'd2', typeId: 'straight', gridX: 2, gridY: 2, rotation: 0, zIndex: 2, middleLineType: 'dashed' },
    { id: 'd3', typeId: 'junction_t', gridX: 2, gridY: 3, rotation: 0, zIndex: 3 },
    { id: 'd4', typeId: 'straight', gridX: 3, gridY: 3, rotation: 90, zIndex: 4, startBlocked: true, middleLineType: 'dashed' },
    { id: 'd5', typeId: 'straight', gridX: 2, gridY: 4, rotation: 0, zIndex: 5, endBlocked: true, middleLineType: 'solid' },
  ],
};
