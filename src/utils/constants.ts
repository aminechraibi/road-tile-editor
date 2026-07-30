export const CELL_SIZE = 160; // Base tile dimensions in SVG coordinate space (160x160 px)
export const ROAD_WIDTH = 100; // Standard road surface width
export const SHOULDER_WIDTH = 10; // Concrete curb / sidewalk width on each side
export const TOTAL_ROAD_WIDTH = ROAD_WIDTH + SHOULDER_WIDTH * 2; // 120px

export const NARROW_ROAD_WIDTH = 64; // Narrow road surface
export const MULTI_ROAD_WIDTH = 130; // Multi-lane road surface
export const DIRT_ROAD_WIDTH = 90;

// Colors matching high-fidelity realistic driving sim image
export const ROAD_COLORS = {
  asphalt: '#25282d',
  asphaltDark: '#1a1c20',
  asphaltLight: '#32363e',
  dirt: '#6e5438',
  dirtDark: '#543f29',
  concrete: '#c8cbd2',
  concreteDark: '#8f94a0',
  concreteLight: '#e4e7ee',
  curbBorder: '#50545f',
  whiteLine: '#ffffff',
  yellowLine: '#f59e0b',
  blueLane: '#0284c7', // Bike / Bus lane tint
  redZone: '#dc2626',
  bridgeShadow: 'rgba(0, 0, 0, 0.45)',
  tunnelOverlay: '#111318',
  grass: '#1e382b',
};

export const GRID_BG_COLOR = '#0b1320';
export const GRID_LINE_COLOR = 'rgba(38, 58, 86, 0.4)';
export const GRID_MAJOR_LINE_COLOR = 'rgba(56, 85, 125, 0.6)';
