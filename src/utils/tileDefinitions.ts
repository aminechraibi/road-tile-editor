import { TileDefinition } from '../types/road';
import { CELL_SIZE } from './constants';

const C = CELL_SIZE; // 160
const HALF = C / 2; // 80

export const TILE_DEFINITIONS: TileDefinition[] = [
  // --- STRAIGHTS (1 Straight tile) ---
  {
    id: 'straight',
    name: 'Straight Road',
    category: 'straights',
    gridCols: 1,
    gridRows: 1,
    description: 'Fully customizable straight road section',
    ports: [
      { id: 'N', x: HALF, y: 0, dir: 'N' },
      { id: 'S', x: HALF, y: C, dir: 'S' },
    ],
  },

  // --- CURVES ---
  {
    id: 'curve_standard',
    name: 'Standard Curve',
    category: 'curves',
    gridCols: 1,
    gridRows: 1,
    description: 'Smooth 90° turn connecting North and East ports',
    ports: [
      { id: 'N', x: HALF, y: 0, dir: 'N' },
      { id: 'E', x: C, y: HALF, dir: 'E' },
    ],
  },

  // --- JUNCTIONS ---
  {
    id: 'junction_t',
    name: 'T-Junction',
    category: 'junctions',
    gridCols: 1,
    gridRows: 1,
    description: 'Three-way intersection connecting North, East, and South',
    ports: [
      { id: 'N', x: HALF, y: 0, dir: 'N' },
      { id: 'E', x: C, y: HALF, dir: 'E' },
      { id: 'S', x: HALF, y: C, dir: 'S' },
    ],
  },
  {
    id: 'junction_four_way',
    name: 'Four-Way Intersection',
    category: 'junctions',
    gridCols: 1,
    gridRows: 1,
    description: 'Crossroads connecting North, East, South, and West',
    ports: [
      { id: 'N', x: HALF, y: 0, dir: 'N' },
      { id: 'E', x: C, y: HALF, dir: 'E' },
      { id: 'S', x: HALF, y: C, dir: 'S' },
      { id: 'W', x: 0, y: HALF, dir: 'W' },
    ],
  },

  // --- ROUNDABOUTS ---
  {
    id: 'roundabout_standard',
    name: 'Roundabout (Round Point)',
    category: 'roundabouts',
    gridCols: 3,
    gridRows: 3,
    description: '3x3 Circular island intersection with 4 entry/exit ports',
    ports: [
      { id: 'N', x: C * 1.5, y: 0, dir: 'N' },
      { id: 'E', x: C * 3, y: C * 1.5, dir: 'E' },
      { id: 'S', x: C * 1.5, y: C * 3, dir: 'S' },
      { id: 'W', x: 0, y: C * 1.5, dir: 'W' },
    ],
  },
  // --- PARKING ---
  {
    id: 'parking_bay',
    name: 'Parking Lot',
    category: 'parking',
    gridCols: 1,
    gridRows: 1,
    description: 'Open asphalt parking bay with South road entrance',
    ports: [
      { id: 'S', x: HALF, y: C, dir: 'S' },
    ],
  },
];

export const TILE_CATEGORIES: { id: string; name: string }[] = [
  { id: 'straights', name: 'Straights' },
  { id: 'curves', name: 'Curves & Turns' },
  { id: 'junctions', name: 'Intersections' },
  { id: 'roundabouts', name: 'Roundabout' },
  { id: 'parking', name: 'Parking' },
];
