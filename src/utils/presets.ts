import { PlacedTile } from '../types/road';

export const PRESETS: Record<string, PlacedTile[]> = {
  city_loop: [
    { id: 'p1', typeId: 'straight', gridX: 2, gridY: 1, rotation: 90, zIndex: 1, middleLineType: 'double_yellow', laneMode: 'two_way' },
    { id: 'p2', typeId: 'straight', gridX: 3, gridY: 1, rotation: 90, zIndex: 2, middleLineType: 'double_yellow', laneMode: 'two_way' },
    { id: 'p3', typeId: 'curve_standard', gridX: 4, gridY: 1, rotation: 90, zIndex: 3 },
    { id: 'p4', typeId: 'straight', gridX: 4, gridY: 2, rotation: 0, zIndex: 4, middleLineType: 'double_yellow', laneMode: 'two_way' },
    { id: 'p5', typeId: 'straight', gridX: 4, gridY: 3, rotation: 0, zIndex: 5, hasMiddleLine: true, middleLineType: 'dashed' },
    { id: 'p6', typeId: 'junction_four_way', gridX: 4, gridY: 4, rotation: 0, zIndex: 6 },
    { id: 'p7', typeId: 'straight', gridX: 4, gridY: 5, rotation: 0, zIndex: 7, middleLineType: 'double_yellow', laneMode: 'two_way' },
    { id: 'p8', typeId: 'curve_standard', gridX: 4, gridY: 6, rotation: 180, zIndex: 8 },
    { id: 'p9', typeId: 'straight', gridX: 3, gridY: 6, rotation: 90, zIndex: 9, middleLineType: 'double_yellow', laneMode: 'two_way' },
    { id: 'p10', typeId: 'roundabout_standard', gridX: 0, gridY: 4, rotation: 0, zIndex: 10 },
    { id: 'p11', typeId: 'straight', gridX: 1, gridY: 3, rotation: 0, zIndex: 11, middleLineType: 'double_yellow', laneMode: 'two_way' },
    { id: 'p12', typeId: 'straight', gridX: 1, gridY: 2, rotation: 0, zIndex: 12, middleLineType: 'double_yellow', laneMode: 'two_way' },
    { id: 'p13', typeId: 'curve_standard', gridX: 1, gridY: 1, rotation: 0, zIndex: 13 },
  ],

  divided_highway: [
    { id: 'h1', typeId: 'straight', gridX: 1, gridY: 2, rotation: 90, zIndex: 1, middleLineType: 'divided' },
    { id: 'h2', typeId: 'straight', gridX: 2, gridY: 2, rotation: 90, zIndex: 2, middleLineType: 'divided' },
    { id: 'h3', typeId: 'straight', gridX: 3, gridY: 2, rotation: 90, zIndex: 3, middleLineType: 'divided' },
    { id: 'h4', typeId: 'straight', gridX: 4, gridY: 2, rotation: 90, zIndex: 4, middleLineType: 'divided', endBlocked: true },
  ],

  dead_end_route: [
    { id: 'd1', typeId: 'straight', gridX: 2, gridY: 1, rotation: 0, zIndex: 1, startBlocked: true, middleLineType: 'solid' },
    { id: 'd2', typeId: 'straight', gridX: 2, gridY: 2, rotation: 0, zIndex: 2, middleLineType: 'dashed' },
    { id: 'd3', typeId: 'junction_t', gridX: 2, gridY: 3, rotation: 0, zIndex: 3 },
    { id: 'd4', typeId: 'straight', gridX: 3, gridY: 3, rotation: 90, zIndex: 4, endBlocked: true },
  ],
};
