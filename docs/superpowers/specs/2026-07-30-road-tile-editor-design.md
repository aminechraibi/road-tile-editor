# Modular Road-Tile Editor — Design Specification

## 1. Goal

Build a browser-based, top-down 2D road-scene editor using HTML, CSS, JavaScript, and SVG. The editor must let the user drag, drop, rotate, duplicate, delete, and connect reusable road tiles to construct driving routes. The visual style should follow the attached reference: clean game-like road graphics, dark asphalt, crisp lane markings, and no trees or buildings.

## 2. Scope

The first version focuses only on roads, junctions, parking, road infrastructure, and traffic markings. It does not include buildings, trees, terrain decoration, pedestrians, or dashboard controls.

Included road elements:

1. Straight road
2. Straight road with lane markings
3. Left curve
4. Right curve
5. Sharp left turn
6. Sharp right turn
7. S-curve
8. T-junction
9. Four-way intersection
10. Y-junction
11. Roundabout
12. Highway entrance
13. Highway exit
14. Merge lane
15. Split road
16. One-way road
17. Two-way road
18. Narrow road
19. Parking entrance
20. Parking exit
21. Parking spaces
22. Pedestrian crossing
23. Speed bump
24. Stop line
25. Traffic-light junction
26. Bridge section
27. Tunnel entrance
28. Tunnel interior
29. Dirt-road transition
30. Roadworks section
31. Dead end

## 3. Recommended Rendering Approach

Use modular SVG road tiles embedded in HTML. SVG is preferred over raster sprites because it scales cleanly, supports recoloring and parameter changes, and keeps lane markings sharp at different zoom levels.

Each road tile is represented by:

- a tile type;
- a fixed logical tile size;
- one or more connection ports;
- SVG drawing instructions;
- rotation state;
- optional properties such as lane count, direction, and markings.

## 4. Editor Layout

### 4.1 Left Panel — Road Library

Display road tiles grouped into categories:

- Basic roads
- Curves
- Junctions
- Highway sections
- Parking
- Safety and traffic
- Infrastructure
- Special surfaces

Each item appears as a draggable thumbnail with a short label.

### 4.2 Center — Scene Canvas

The main editor canvas supports:

- drag and drop from the library;
- grid snapping;
- tile movement;
- 90-degree rotation;
- duplication;
- deletion;
- multi-selection;
- pan and zoom;
- optional connection guides;
- undo and redo;
- scene clearing;
- scene resizing.

### 4.3 Right Panel — Properties

For the selected tile, expose only properties relevant to that tile:

- rotation;
- lane count;
- direction;
- lane-marking visibility;
- road width;
- asphalt tone;
- tile label;
- metadata such as speed limit.

## 5. Tile Geometry and Connections

Each tile uses a consistent logical grid size, recommended at 128 × 128 units. Larger pieces such as roundabouts, bridges, parking areas, and S-curves may span multiple grid cells.

Each tile declares connection ports using normalized edges:

- north;
- east;
- south;
- west;
- optional diagonal ports for Y-junctions and highway branches.

A port contains:

- edge position;
- road width;
- traffic direction;
- lane count;
- connection type.

When tiles are placed near matching ports, the editor snaps them together. Invalid or incompatible connections are visually highlighted.

## 6. Data Model

A scene is serialized as JSON.

```json
{
  "version": 1,
  "gridSize": 128,
  "canvas": {
    "width": 2048,
    "height": 1536
  },
  "tiles": [
    {
      "id": "tile-1",
      "type": "straight-two-way",
      "x": 256,
      "y": 128,
      "rotation": 90,
      "properties": {
        "lanes": 2,
        "markings": true
      }
    }
  ]
}
```

## 7. Component Architecture

### 7.1 Road Registry

Stores tile definitions and metadata. Each definition provides:

- id;
- display name;
- category;
- default size;
- ports;
- SVG renderer;
- editable properties.

### 7.2 Canvas Controller

Responsible for:

- tile placement;
- snapping;
- selection;
- transformations;
- pan and zoom;
- z-order;
- scene bounds.

### 7.3 Drag-and-Drop Controller

Handles:

- dragging from the road library;
- dragging existing scene objects;
- drop validation;
- visual previews.

### 7.4 Connection Engine

Checks compatible road endpoints and performs automatic snapping. It does not automatically redesign or stretch tiles.

### 7.5 History Manager

Stores reversible operations for undo and redo:

- add;
- move;
- rotate;
- duplicate;
- delete;
- property update;
- clear scene.

### 7.6 Serialization Module

Handles:

- JSON export;
- JSON import;
- browser local-storage autosave;
- optional PNG export of the visible scene.

## 8. Visual Design

Use a clean top-down 2D game style:

- dark-gray asphalt;
- white lane markings;
- yellow center or restriction markings where appropriate;
- light-gray road edges;
- subtle shadows only where they improve separation;
- no 3D perspective;
- no buildings, trees, decorative props, or vehicle controls.

Road tiles should use consistent widths and marking proportions so connected pieces look continuous.

## 9. Interaction Rules

- Clicking selects one tile.
- Shift-click adds or removes tiles from the selection.
- Dragging moves selected tiles.
- `R` rotates selected tiles by 90 degrees.
- `Delete` removes selected tiles.
- `Ctrl/Cmd + D` duplicates selected tiles.
- `Ctrl/Cmd + Z` performs undo.
- `Ctrl/Cmd + Shift + Z` performs redo.
- Mouse wheel zooms the canvas.
- Middle mouse or space-drag pans the canvas.

## 10. Error Handling

- Invalid JSON imports show a readable error without replacing the current scene.
- Unsupported tile types are skipped and listed in an import report.
- Incompatible connections are highlighted but remain placeable unless strict snapping is enabled.
- Autosave failures do not interrupt editing.
- Export operations report failure clearly.

## 11. Testing Strategy

### Unit Tests

- rotation transforms ports correctly;
- compatible ports connect;
- incompatible ports are rejected in strict mode;
- serialization preserves tile state;
- undo and redo restore previous states;
- property validation rejects invalid lane counts.

### Integration Tests

- drag a tile from the library into the canvas;
- connect multiple road pieces;
- rotate and reconnect a tile;
- save and reload a scene;
- export and import JSON;
- use keyboard shortcuts;
- verify all 31 tile types render.

### Visual Checks

- lane markings align across connected tiles;
- curves have consistent road width;
- rotated tiles preserve markings and port positions;
- thumbnails match placed tiles;
- no controls overlap at common desktop sizes.

## 12. File Structure

```text
road-editor/
├── index.html
├── css/
│   └── editor.css
├── js/
│   ├── app.js
│   ├── canvas.js
│   ├── drag-drop.js
│   ├── road-registry.js
│   ├── road-renderers.js
│   ├── connection-engine.js
│   ├── selection.js
│   ├── history.js
│   └── serialization.js
├── tests/
│   ├── road-registry.test.js
│   ├── connections.test.js
│   ├── serialization.test.js
│   └── history.test.js
└── docs/
    └── superpowers/specs/
```

## 13. First Release Acceptance Criteria

The first release is complete when:

- all 31 road components appear in the library;
- every tile can be dragged onto the canvas;
- tiles snap to a configurable grid;
- tiles can be moved, rotated, duplicated, and deleted;
- compatible endpoints can snap together;
- undo and redo work;
- scenes can be exported and imported as JSON;
- scenes autosave locally;
- the editor contains no trees or buildings;
- the design remains usable at standard desktop resolutions.
