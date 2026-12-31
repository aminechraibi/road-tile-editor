export type PortDirection = 'N' | 'E' | 'S' | 'W';

export interface ConnectionPort {
  id: string;
  x: number; // Relative to tile cell (0 to CELL_SIZE)
  y: number; // Relative to tile cell (0 to CELL_SIZE)
  dir: PortDirection; // Direction pointing outward
  width?: number; // Road width at this port, default ROAD_WIDTH (100)
  roadType?: 'standard' | 'narrow' | 'multi' | 'dirt' | 'highway';
}

export type TileCategory =
  | 'straights'
  | 'curves'
  | 'junctions'
  | 'roundabouts'
  | 'parking';

export interface TileDefinition {
  id: string;
  name: string;
  category: TileCategory;
  gridCols: number; // Width in grid cells (default 1)
  gridRows: number; // Height in grid cells (default 1)
  ports: ConnectionPort[];
  description: string;
  tags?: string[];
}

export type MiddleLineType = 'none' | 'dashed' | 'solid' | 'double_yellow' | 'divided';
export type LaneMode = 'standard' | 'one_way' | 'two_way';

export interface PlacedTile {
  id: string;
  typeId: string;
  gridX: number; // Grid column coordinate
  gridY: number; // Grid row coordinate
  rotation: number; // 0, 90, 180, 270
  zIndex: number;
  label?: string;
  customColor?: string;
  bezierOffset?: number; // Curve displacement offset (-80 to +80)

  // Customization options requested:
  hasMiddleLine?: boolean;
  middleLineType?: MiddleLineType;
  laneMode?: LaneMode;
  isNarrow?: boolean;
  startBlocked?: boolean; // Blocked at North/Start port
  endBlocked?: boolean;   // Blocked at East/South/End port
  port3Blocked?: boolean; // Blocked at Port 3 (South)
  port4Blocked?: boolean; // Blocked at Port 4 (West)
}

export interface CanvasTransform {
  x: number;
  y: number;
  zoom: number;
}

export interface RoadNetworkMap {
  version: string;
  title: string;
  gridSize: number;
  createdAt: string;
  tiles: PlacedTile[];
}
