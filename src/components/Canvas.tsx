import React, { useState, useRef, useEffect, useCallback } from 'react';
import { PlacedTile, TileDefinition, CanvasTransform } from '../types/road';
import { CELL_SIZE } from '../utils/constants';
import { TILE_DEFINITIONS } from '../utils/tileDefinitions';
import {
  analyzePortConnections,
  checkCollisions,
  findSnapAlignment,
  getEffectiveGridSize,
  findTileDef,
  getTileRotationTransform,
  CalculatedPort,
} from '../utils/geometry';
import { RoadTileRenderer } from './RoadTileRenderer';
import { VehicleRenderer } from './VehicleRenderer';
import { SVGDefs } from './SVGDefs';
import { PlacedVehicle, VehicleDefinition, VehicleRuntimeFeedback } from '../types/vehicle';
import { getVehicleDefinition, VEHICLE_DEFINITIONS } from '../utils/vehicleDefinitions';
import { getSuggestedHeading, validateVehiclePlacement } from '../utils/roadNavigation';
import { detectAllVehicleCollisions } from '../utils/vehicleCollision';
import { RotateCw, Copy, Trash2, ZoomIn, ZoomOut, Maximize2, Link2, AlertTriangle } from 'lucide-react';

interface CanvasProps {
  tiles: PlacedTile[];
  selectedTileId: string | null;
  transform: CanvasTransform;
  isSnapEnabled: boolean;
  showGrid: boolean;
  activeTool: 'select' | 'pan';
  onToolChange: (tool: 'select' | 'pan') => void;
  draggedType: TileDefinition | null;
  onSelectTile: (id: string | null) => void;
  onUpdateTile: (tile: PlacedTile) => void;
  onUpdateTiles: (tiles: PlacedTile[]) => void;
  onPreviewTiles: (tiles: PlacedTile[]) => void;
  onCommitPreview: () => void;
  onAddTile: (tile: PlacedTile) => void;
  onAddTiles: (tiles: PlacedTile[]) => void;
  onDeleteTiles: (ids: string[]) => void;
  onTransformChange: (t: CanvasTransform) => void;
  isModalOpen?: boolean;
  onUndo?: () => void;
  onRedo?: () => void;
  vehicles?: PlacedVehicle[];
  selectedVehicleId?: string | null;
  vehicleFeedbackById?: Record<string, VehicleRuntimeFeedback>;
  draggedVehicle?: VehicleDefinition | null;
  onSelectVehicle?: (id: string | null) => void;
  onDropVehicle?: (def: VehicleDefinition, x: number, y: number) => void;
  onMoveVehicle?: (id: string, x: number, y: number, heading?: number) => void;
  onRotateVehicle?: (id: string, deltaDeg: number) => void;
  onDeleteVehicle?: (id: string) => void;
}

interface SelectionBox {
  startX: number;
  startY: number;
  endX: number;
  endY: number;
  additive: boolean;
}

export const Canvas: React.FC<CanvasProps> = ({
  tiles,
  selectedTileId,
  transform,
  isSnapEnabled,
  showGrid,
  activeTool,
  onToolChange,
  draggedType,
  onSelectTile,
  onUpdateTile,
  onUpdateTiles,
  onPreviewTiles,
  onCommitPreview,
  onAddTile,
  onAddTiles,
  onDeleteTiles,
  onTransformChange,
  isModalOpen = false,
  onUndo,
  onRedo,
  vehicles = [],
  selectedVehicleId = null,
  vehicleFeedbackById = {},
  draggedVehicle = null,
  onSelectVehicle,
  onDropVehicle,
  onMoveVehicle,
  onRotateVehicle,
  onDeleteVehicle,
}) => {
  const containerRef = useRef<HTMLDivElement>(null);
  const [isPanning, setIsPanning] = useState(false);
  const [panStart, setPanStart] = useState({ x: 0, y: 0 });

  // Moving existing tile state
  const [movingTileId, setMovingTileId] = useState<string | null>(null);
  const [selectedTileIds, setSelectedTileIds] = useState<string[]>(selectedTileId ? [selectedTileId] : []);
  const [selectionBox, setSelectionBox] = useState<SelectionBox | null>(null);
  const selectionBoxRef = useRef<SelectionBox | null>(null);
  const copiedTilesRef = useRef<PlacedTile[]>([]);

  // Hovered drag snap position indicator
  const [hoverGridPos, setHoverGridPos] = useState<{ x: number; y: number } | null>(null);
  const [hoverVehicleGhost, setHoverVehicleGhost] = useState<{
    x: number;
    y: number;
    heading: number;
    width: number;
    length: number;
    valid: boolean;
  } | null>(null);
  const movingVehicleIdRef = useRef<string | null>(null);
  const vehiclesRef = useRef(vehicles);
  vehiclesRef.current = vehicles;
  const onMoveVehicleRef = useRef(onMoveVehicle);
  onMoveVehicleRef.current = onMoveVehicle;
  const onSelectVehicleRef = useRef(onSelectVehicle);
  onSelectVehicleRef.current = onSelectVehicle;

  const selectedTile = tiles.find((t) => t.id === selectedTileId);
  const selectedDef = selectedTile ? TILE_DEFINITIONS.find((d) => d.id === selectedTile.typeId) : null;
  const sortedTiles = [...tiles].sort((a, b) => a.zIndex - b.zIndex);
  const previewDef = draggedType ?? selectedDef;
  const previewRotation = draggedType ? 0 : selectedTile?.rotation ?? 0;
  const previewSize = previewDef ? getEffectiveGridSize(previewDef, previewRotation) : { cols: 1, rows: 1 };

  useEffect(() => {
    setSelectedTileIds((current) => {
      if (!selectedTileId) return [];
      return current.includes(selectedTileId) ? current : [selectedTileId];
    });
  }, [selectedTileId]);

  const getSelectedTiles = () => tiles.filter((tile) => selectedTileIds.includes(tile.id));

  const rotateSelection = () => {
    const selected = getSelectedTiles();
    if (selected.length === 0) return;
    if (selected.length === 1) {
      const tile = selected[0];
      let rotated = { ...tile, rotation: (tile.rotation + 90) % 360 };
      if (isSnapEnabled) {
        const snap = findSnapAlignment(rotated, tiles.filter((other) => other.id !== tile.id));
        if (snap) rotated = { ...rotated, gridX: snap.gridX, gridY: snap.gridY, rotation: snap.rotation };
      }
      onUpdateTile(rotated);
      return;
    }
    const tileBounds = selected.map((tile) => {
      const def = findTileDef(tile.typeId);
      const size = def ? getEffectiveGridSize(def, tile.rotation) : { cols: 1, rows: 1 };
      return { tile, cols: size.cols, rows: size.rows };
    });
    const minX = Math.min(...tileBounds.map(({ tile }) => tile.gridX));
    const minY = Math.min(...tileBounds.map(({ tile }) => tile.gridY));
    const maxY = Math.max(...tileBounds.map(({ tile, rows }) => tile.gridY + rows));
    const groupRows = maxY - minY;

    onUpdateTiles(tileBounds.map(({ tile, rows }) => ({
      ...tile,
      gridX: minX + groupRows - (tile.gridY - minY) - rows,
      gridY: minY + (tile.gridX - minX),
      rotation: (tile.rotation + 90) % 360,
    })));
  };

  const duplicateSelection = () => {
    const selected = getSelectedTiles();
    if (selected.length === 0) return;
    const topZIndex = Math.max(0, ...tiles.map((tile) => tile.zIndex));
    const duplicates = selected.map((tile, index) => ({
      ...tile,
      id: `tile_${Date.now()}_${index}_${Math.random().toString(36).substring(2, 6)}`,
      gridX: tile.gridX + 1,
      gridY: tile.gridY + 1,
      zIndex: topZIndex + index + 1,
    }));
    onAddTiles(duplicates);
    const duplicateIds = duplicates.map((tile) => tile.id);
    setSelectedTileIds(duplicateIds);
    onSelectTile(duplicateIds[0]);
  };

  const deleteSelection = () => {
    if (selectedTileIds.length === 0) return;
    onDeleteTiles(selectedTileIds);
    setSelectedTileIds([]);
    onSelectTile(null);
  };

  // Real-time network analysis for port connections and collisions
  const calculatedPorts = analyzePortConnections(tiles);
  const collisions = checkCollisions(tiles);
  const collidingTileIds = new Set<string>();
  collisions.forEach((c) => {
    collidingTileIds.add(c.tileId1);
    collidingTileIds.add(c.tileId2);
  });
  const vehicleCollisionMap = detectAllVehicleCollisions(vehicles).byVehicleId;
  const sortedVehicles = [...vehicles].sort((a, b) => a.zIndex - b.zIndex);

  // Convert client viewport coordinates to Canvas Grid coordinates
  const clientToCanvasCoords = useCallback(
    (clientX: number, clientY: number) => {
      if (!containerRef.current) return { x: 0, y: 0, gridX: 0, gridY: 0 };
      const rect = containerRef.current.getBoundingClientRect();
      const rawX = (clientX - rect.left - transform.x) / transform.zoom;
      const rawY = (clientY - rect.top - transform.y) / transform.zoom;

      const gridX = Math.floor(rawX / CELL_SIZE);
      const gridY = Math.floor(rawY / CELL_SIZE);

      return { x: rawX, y: rawY, gridX, gridY };
    },
    [transform]
  );

  // Keyboard actions
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (isModalOpen) return;
      const target = e.target as HTMLElement | null;
      if (
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement ||
        target instanceof HTMLSelectElement ||
        target?.isContentEditable
      ) {
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'z') {
        e.preventDefault();
        if (e.shiftKey) {
          onRedo?.();
        } else {
          onUndo?.();
        }
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'y') {
        e.preventDefault();
        onRedo?.();
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'a') {
        e.preventDefault();
        const allIds = tiles.map((tile) => tile.id);
        setSelectedTileIds(allIds);
        selectedTileIdsRef.current = allIds;
        onSelectTile(allIds[0] ?? null);
        onToolChange('select');
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'c') {
        e.preventDefault();
        copiedTilesRef.current = getSelectedTiles().map((tile) => ({ ...tile }));
        return;
      }

      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'v') {
        e.preventDefault();
        const copied = copiedTilesRef.current;
        if (copied.length === 0 || !hoverGridPos) return;
        const minX = Math.min(...copied.map((tile) => tile.gridX));
        const minY = Math.min(...copied.map((tile) => tile.gridY));
        const topZIndex = Math.max(0, ...tiles.map((tile) => tile.zIndex));
        const pasteId = Date.now();
        const pasted = copied.map((tile, index) => ({
          ...tile,
          id: `tile_${pasteId}_${index}_${Math.random().toString(36).substring(2, 6)}`,
          gridX: hoverGridPos.x + tile.gridX - minX,
          gridY: hoverGridPos.y + tile.gridY - minY,
          zIndex: topZIndex + index + 1,
        }));
        onAddTiles(pasted);
        const pastedIds = pasted.map((tile) => tile.id);
        setSelectedTileIds(pastedIds);
        selectedTileIdsRef.current = pastedIds;
        onSelectTile(pastedIds[0]);
        onToolChange('select');
        return;
      }

      if (selectedVehicleId) {
        if (e.key === 'r' || e.key === 'R') {
          e.preventDefault();
          onRotateVehicle?.(selectedVehicleId, e.shiftKey ? -15 : 90);
          return;
        }
        if (e.key === 'Delete' || e.key === 'Backspace') {
          e.preventDefault();
          onDeleteVehicle?.(selectedVehicleId);
          return;
        }
        if (e.key === 'Escape') {
          onSelectVehicle?.(null);
          return;
        }
      }

      if (selectedTileIds.length === 0) return;
      if (e.key === 'r' || e.key === 'R') {
        e.preventDefault();
        rotateSelection();
      } else if (e.key === 'Delete' || e.key === 'Backspace') {
        e.preventDefault();
        deleteSelection();
      } else if (e.key === 'd' || e.key === 'D') {
        e.preventDefault();
        duplicateSelection();
      } else if (e.key === 'Escape') {
        setSelectedTileIds([]);
        selectedTileIdsRef.current = [];
        onSelectTile(null);
      }
    };

    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [selectedTileIds, selectedVehicleId, tiles, hoverGridPos, isSnapEnabled, isModalOpen, onUndo, onRedo, onSelectTile, onSelectVehicle, onRotateVehicle, onDeleteVehicle, onToolChange, onUpdateTile, onUpdateTiles, onAddTiles, onDeleteTiles]);

  // Wheel zoom handling
  const handleWheel = (e: React.WheelEvent) => {
    e.preventDefault();
    const zoomFactor = e.deltaY < 0 ? 1.1 : 0.9;
    const newZoom = Math.min(Math.max(0.25, transform.zoom * zoomFactor), 3.0);

    if (!containerRef.current) return;
    const rect = containerRef.current.getBoundingClientRect();
    const mouseX = e.clientX - rect.left;
    const mouseY = e.clientY - rect.top;

    const newX = mouseX - (mouseX - transform.x) * (newZoom / transform.zoom);
    const newY = mouseY - (mouseY - transform.y) * (newZoom / transform.zoom);

    onTransformChange({ x: newX, y: newY, zoom: newZoom });
  };

  // Mouse Down / Pan start / Selection start
  const handleMouseDown = (e: React.MouseEvent) => {
    const beginPan = () => {
      setIsPanning(true);
      isPanningRef.current = true;
      const start = { x: e.clientX - transform.x, y: e.clientY - transform.y };
      setPanStart(start);
      panStartRef.current = start;
    };

    if (e.button === 1) {
      beginPan();
      return;
    }
    if (e.button !== 0) return;

    const { x, y, gridX, gridY } = clientToCanvasCoords(e.clientX, e.clientY);
    const clicked = [...sortedTiles].reverse().find((tile) => {
      const def = TILE_DEFINITIONS.find((definition) => definition.id === tile.typeId);
      if (!def) return false;
      const { cols, rows } = getEffectiveGridSize(def, tile.rotation);
      return gridX >= tile.gridX && gridX < tile.gridX + cols && gridY >= tile.gridY && gridY < tile.gridY + rows;
    });

    if (clicked) {
      onSelectVehicle?.(null);
      onToolChange('select');
      const currentSelection = selectedTileIdsRef.current;
      if (e.ctrlKey || e.metaKey) {
        const nextSelection = currentSelection.includes(clicked.id)
          ? currentSelection.filter((id) => id !== clicked.id)
          : [...currentSelection, clicked.id];
        setSelectedTileIds(nextSelection);
        selectedTileIdsRef.current = nextSelection;
        onSelectTile(nextSelection.includes(clicked.id) ? clicked.id : nextSelection.at(-1) ?? null);
        return;
      }

      const movingIds = currentSelection.includes(clicked.id) ? currentSelection : [clicked.id];
      setSelectedTileIds(movingIds);
      selectedTileIdsRef.current = movingIds;
      onSelectTile(clicked.id);
      setMovingTileId(clicked.id);
      movingTileIdRef.current = clicked.id;
      movingTilesStartRef.current = tilesRef.current.filter((tile) => movingIds.includes(tile.id));
      dragStartGridRef.current = { x: gridX, y: gridY };
      return;
    }

    if (activeTool === 'pan') {
      setSelectedTileIds([]);
      selectedTileIdsRef.current = [];
      onSelectTile(null);
      beginPan();
      return;
    }

    const nextBox = { startX: x, startY: y, endX: x, endY: y, additive: e.ctrlKey || e.metaKey };
    selectionBoxRef.current = nextBox;
    setSelectionBox(nextBox);
  };

  const tilesRef = useRef(tiles);
  const selectedTileIdsRef = useRef(selectedTileIds);
  selectedTileIdsRef.current = selectedTileIds;
  const movingTilesStartRef = useRef<PlacedTile[]>([]);
  const dragStartGridRef = useRef({ x: 0, y: 0 });
  const didMoveTilesRef = useRef(false);
  tilesRef.current = tiles;

  const isSnapEnabledRef = useRef(isSnapEnabled);
  isSnapEnabledRef.current = isSnapEnabled;

  const transformRef = useRef(transform);
  transformRef.current = transform;

  const movingTileIdRef = useRef<string | null>(null);
  movingTileIdRef.current = movingTileId;


  const panStartRef = useRef(panStart);
  panStartRef.current = panStart;

  const isPanningRef = useRef(isPanning);
  isPanningRef.current = isPanning;

  // Window pointer move and up handling for seamless smooth dragging
  useEffect(() => {
    const handlePointerMove = (e: PointerEvent) => {
      if (!movingTileIdRef.current && !movingVehicleIdRef.current && !isPanningRef.current && !selectionBoxRef.current) return;

      const { x, y, gridX, gridY } = clientToCanvasCoords(e.clientX, e.clientY);
      setHoverGridPos({ x: gridX, y: gridY });

      if (movingVehicleIdRef.current) {
        const vId = movingVehicleIdRef.current;
        const moving = vehiclesRef.current.find((v) => v.id === vId);
        if (!moving) return;
        const vDef = getVehicleDefinition(moving.typeId);
        const suggestedHeading = getSuggestedHeading(x, y, tilesRef.current);
        const keepHeading = Math.abs(moving.speed) < 1 ? moving.heading : suggestedHeading;
        const checkSame = validateVehiclePlacement(x, y, keepHeading, vDef, tilesRef.current, vehiclesRef.current, vId);
        if (checkSame.valid) {
          setHoverVehicleGhost(null);
          onMoveVehicleRef.current?.(vId, x, y, keepHeading);
        } else {
          const checkAligned = validateVehiclePlacement(x, y, suggestedHeading, vDef, tilesRef.current, vehiclesRef.current, vId);
          if (checkAligned.valid) {
            setHoverVehicleGhost(null);
            onMoveVehicleRef.current?.(vId, x, y, suggestedHeading);
          } else {
            setHoverVehicleGhost({
              x,
              y,
              heading: keepHeading,
              width: vDef.width,
              length: vDef.length,
              valid: false,
            });
          }
        }
        return;
      }

      if (selectionBoxRef.current) {
        const updatedBox = { ...selectionBoxRef.current, endX: x, endY: y };
        selectionBoxRef.current = updatedBox;
        setSelectionBox(updatedBox);
        return;
      }

      if (isPanningRef.current) {
        onTransformChange({
          ...transformRef.current,
          x: e.clientX - panStartRef.current.x,
          y: e.clientY - panStartRef.current.y,
        });
        return;
      }

      const currentMovingId = movingTileIdRef.current;
      if (currentMovingId) {
        const deltaX = gridX - dragStartGridRef.current.x;
        const deltaY = gridY - dragStartGridRef.current.y;
        const startTiles = movingTilesStartRef.current;
        if (deltaX === 0 && deltaY === 0) return;

        let updatedTiles = startTiles.map((tile) => ({
          ...tile,
          gridX: tile.gridX + deltaX,
          gridY: tile.gridY + deltaY,
        }));

        if (isSnapEnabledRef.current && updatedTiles.length === 1) {
          const movingIds = new Set(startTiles.map((tile) => tile.id));
          const otherTiles = tilesRef.current.filter((tile) => !movingIds.has(tile.id));
          const snap = findSnapAlignment(updatedTiles[0], otherTiles);
          if (snap) {
            updatedTiles = [{ ...updatedTiles[0], gridX: snap.gridX, gridY: snap.gridY, rotation: snap.rotation }];
          }
        }

        didMoveTilesRef.current = true;
        onPreviewTiles(updatedTiles);
      }
    };

    const handlePointerUp = () => {
      const box = selectionBoxRef.current;
      if (box) {
        const minX = Math.min(box.startX, box.endX);
        const maxX = Math.max(box.startX, box.endX);
        const minY = Math.min(box.startY, box.endY);
        const maxY = Math.max(box.startY, box.endY);
        const isMarquee = maxX - minX >= 6 || maxY - minY >= 6;

        if (isMarquee) {
          const hitIds = tilesRef.current.filter((tile) => {
            const def = findTileDef(tile.typeId);
            if (!def) return false;
            const { cols, rows } = getEffectiveGridSize(def, tile.rotation);
            const left = tile.gridX * CELL_SIZE;
            const top = tile.gridY * CELL_SIZE;
            const right = left + cols * CELL_SIZE;
            const bottom = top + rows * CELL_SIZE;
            return right >= minX && left <= maxX && bottom >= minY && top <= maxY;
          }).map((tile) => tile.id);
          const nextSelection = box.additive
            ? Array.from(new Set([...selectedTileIdsRef.current, ...hitIds]))
            : hitIds;
          setSelectedTileIds(nextSelection);
          selectedTileIdsRef.current = nextSelection;
          onSelectTile(nextSelection.at(-1) ?? null);
          onToolChange('select');
        } else {
          setSelectedTileIds([]);
          selectedTileIdsRef.current = [];
          onSelectTile(null);
          onSelectVehicle?.(null);
        }

        selectionBoxRef.current = null;
        setSelectionBox(null);
      }
      if (movingVehicleIdRef.current) {
        movingVehicleIdRef.current = null;
        setHoverVehicleGhost(null);
      }
      if (didMoveTilesRef.current) {
        onCommitPreview();
        didMoveTilesRef.current = false;
      }
      setIsPanning(false);
      isPanningRef.current = false;
      setMovingTileId(null);
      movingTileIdRef.current = null;
    };

    window.addEventListener('pointermove', handlePointerMove);
    window.addEventListener('pointerup', handlePointerUp);

    return () => {
      window.removeEventListener('pointermove', handlePointerMove);
      window.removeEventListener('pointerup', handlePointerUp);
    };
  }, [clientToCanvasCoords, onTransformChange, onPreviewTiles, onCommitPreview, onSelectTile, onToolChange]);

  // Mouse Move handling
  const handleMouseMove = (e: React.MouseEvent) => {
    if (movingTileId || isPanning) return;
    const { gridX, gridY } = clientToCanvasCoords(e.clientX, e.clientY);
    setHoverGridPos({ x: gridX, y: gridY });
  };

  const handleMouseUp = () => {
    setIsPanning(false);
    setMovingTileId(null);
  };

  // Drag and drop from Sidebar handling
  const handleDragOver = (e: React.DragEvent) => {
    e.preventDefault();
    e.dataTransfer.dropEffect = 'copy';
    const { x, y, gridX, gridY } = clientToCanvasCoords(e.clientX, e.clientY);
    if (draggedVehicle) {
      const heading = getSuggestedHeading(x, y, tiles);
      const check = validateVehiclePlacement(x, y, heading, draggedVehicle, tiles, vehicles);
      setHoverVehicleGhost({
        x,
        y,
        heading,
        width: draggedVehicle.width,
        length: draggedVehicle.length,
        valid: check.valid,
      });
      setHoverGridPos(null);
      return;
    }
    setHoverVehicleGhost(null);
    setHoverGridPos({ x: gridX, y: gridY });
  };

  const handleDrop = (e: React.DragEvent) => {
    e.preventDefault();
    const { x, y, gridX, gridY } = clientToCanvasCoords(e.clientX, e.clientY);

    const vehicleTypeId = e.dataTransfer.getData('application/road-vehicle-id');
    const vDef = vehicleTypeId
      ? VEHICLE_DEFINITIONS.find((v) => v.id === vehicleTypeId) ?? draggedVehicle
      : draggedVehicle;
    if (vDef && onDropVehicle) {
      onDropVehicle(vDef, x, y);
      setHoverVehicleGhost(null);
      setHoverGridPos(null);
      return;
    }

    const typeId = e.dataTransfer.getData('application/road-tile-id');
    const def = TILE_DEFINITIONS.find((d) => d.id === typeId) || draggedType;

    if (!def) return;

    const topZIndex = Math.max(0, ...tiles.map((tile) => tile.zIndex));
    let newTile: PlacedTile = {
      id: `tile_${Date.now()}_${Math.random().toString(36).substring(2, 6)}`,
      typeId: def.id,
      gridX: gridX,
      gridY: gridY,
      rotation: 0,
      zIndex: topZIndex + 1,
    };

    if (isSnapEnabled) {
      const snap = findSnapAlignment(newTile, tiles);
      if (snap) {
        newTile = { ...newTile, gridX: snap.gridX, gridY: snap.gridY, rotation: snap.rotation };
      }
    }

    onAddTile(newTile);
    onSelectTile(newTile.id);
    setHoverGridPos(null);
    setHoverVehicleGhost(null);
  };

  return (
    <div
      ref={containerRef}
      className={`relative w-full h-full overflow-hidden select-none bg-[var(--bg-canvas)] ${isPanning ? 'cursor-grabbing' : activeTool === 'pan' ? 'cursor-grab' : 'cursor-default'}`}
      onWheel={handleWheel}
      onMouseDown={handleMouseDown}
      onMouseMove={handleMouseMove}
      onMouseUp={handleMouseUp}
      onDragOver={handleDragOver}
      onDrop={handleDrop}
    >
      <svg id="main-road-canvas-svg" className="w-full h-full block">
        <SVGDefs />

        {/* Transformed Canvas Container */}
        <g id="main-road-canvas-group" transform={`translate(${transform.x}, ${transform.y}) scale(${transform.zoom})`}>
          {/* Blueprint Grid Lines */}
          {showGrid && (
            <g id="grid-pattern">
              <defs>
                <pattern id="gridPattern" width={CELL_SIZE} height={CELL_SIZE} patternUnits="userSpaceOnUse">
                  <path
                    d={`M ${CELL_SIZE} 0 L 0 0 0 ${CELL_SIZE}`}
                    fill="none"
                    stroke="var(--grid-line)"
                    strokeWidth="1"
                  />
                  <line x1="40" y1="0" x2="40" y2={CELL_SIZE} stroke="var(--grid-line)" strokeWidth="0.5" strokeDasharray="2 4" />
                  <line x1="80" y1="0" x2="80" y2={CELL_SIZE} stroke="var(--grid-line)" strokeWidth="0.5" strokeDasharray="2 4" />
                  <line x1="120" y1="0" x2="120" y2={CELL_SIZE} stroke="var(--grid-line)" strokeWidth="0.5" strokeDasharray="2 4" />
                  <line x1="0" y1="40" x2={CELL_SIZE} y2="40" stroke="var(--grid-line)" strokeWidth="0.5" strokeDasharray="2 4" />
                  <line x1="0" y1="80" x2={CELL_SIZE} y2="80" stroke="var(--grid-line)" strokeWidth="0.5" strokeDasharray="2 4" />
                  <line x1="0" y1="120" x2={CELL_SIZE} y2="120" stroke="var(--grid-line)" strokeWidth="0.5" strokeDasharray="2 4" />
                </pattern>
              </defs>

              <rect x="-10000" y="-10000" width="20000" height="20000" fill="url(#gridPattern)" />
              <line x1="-10000" y1="0" x2="10000" y2="0" stroke="var(--grid-major)" strokeWidth="2" />
              <line x1="0" y1="-10000" x2="0" y2="10000" stroke="var(--grid-major)" strokeWidth="2" />
            </g>
          )}

          {/* Render Placed Tiles */}
          {sortedTiles.map((tile) => {
            const def = findTileDef(tile.typeId);
            if (!def) return null;

            const { cols, rows } = getEffectiveGridSize(def, tile.rotation);
            const width = cols * CELL_SIZE;
            const height = rows * CELL_SIZE;
            const isSelected = selectedTileIds.includes(tile.id);
            const isColliding = collidingTileIds.has(tile.id);

            return (
              <g
                key={tile.id}
                data-tile-id={tile.id}
                data-z-index={tile.zIndex}
                transform={`translate(${tile.gridX * CELL_SIZE}, ${tile.gridY * CELL_SIZE})`}
                className="road-tile-element cursor-pointer"
              >
                <g transform={getTileRotationTransform(def, tile.rotation)}>
                  <RoadTileRenderer
                    typeId={tile.typeId}
                    rotation={tile.rotation}
                    bezierOffset={tile.bezierOffset}
                    hasMiddleLine={tile.hasMiddleLine}
                    middleLineType={tile.middleLineType}
                    laneMode={tile.laneMode}
                    isNarrow={tile.isNarrow}
                    startBlocked={tile.startBlocked}
                    endBlocked={tile.endBlocked}
                    port3Blocked={tile.port3Blocked}
                    port4Blocked={tile.port4Blocked}
                  />
                </g>

                {isColliding && (
                  <rect
                    data-export-exclude="true"
                    x={0}
                    y={0}
                    width={width}
                    height={height}
                    fill="rgba(244, 63, 94, 0.25)"
                    stroke="#f43f5e"
                    strokeWidth="3"
                    strokeDasharray="8 4"
                    className="pointer-events-none"
                  />
                )}

                {isSelected && (
                  <rect
                    data-export-exclude="true"
                    x={-2}
                    y={-2}
                    width={width + 4}
                    height={height + 4}
                    fill="none"
                    stroke="#38bdf8"
                    strokeWidth="3"
                    strokeDasharray="6 4"
                    className="animate-pulse pointer-events-none"
                  />
                )}
              </g>
            );
          })}

          {/* Connection Ports Visualization Layer */}
          {calculatedPorts.map((port: CalculatedPort, idx) => {
            const isSelectedTilePort = selectedTile ? port.tileId === selectedTile.id : false;

            return (
              <g key={`${port.tileId}_${port.portId}_${idx}`} className="pointer-events-none">
                {port.isConnected ? (
                  /* Green Linked Port Badge */
                  <g>
                    <circle
                      cx={port.x}
                      cy={port.y}
                      r={7}
                      fill="#10b981"
                      stroke="#ffffff"
                      strokeWidth="2.5"
                      className="shadow-lg"
                    />
                    <circle
                      cx={port.x}
                      cy={port.y}
                      r={11}
                      fill="none"
                      stroke="#10b981"
                      strokeWidth="1.5"
                      opacity="0.6"
                    />
                  </g>
                ) : (
                  /* Yellow Open Port Badge */
                  <g>
                    <circle
                      cx={port.x}
                      cy={port.y}
                      r={isSelectedTilePort ? 7 : 5}
                      fill="#f59e0b"
                      stroke="#ffffff"
                      strokeWidth="2"
                    />
                    {isSelectedTilePort && (
                      <circle
                        cx={port.x}
                        cy={port.y}
                        r={12}
                        fill="none"
                        stroke="#f59e0b"
                        strokeWidth="1.5"
                        strokeDasharray="4 2"
                      />
                    )}
                  </g>
                )}
              </g>
            );
          })}

          {selectionBox && (
            <rect
              data-export-exclude="true"
              x={Math.min(selectionBox.startX, selectionBox.endX)}
              y={Math.min(selectionBox.startY, selectionBox.endY)}
              width={Math.abs(selectionBox.endX - selectionBox.startX)}
              height={Math.abs(selectionBox.endY - selectionBox.startY)}
              fill="rgba(56, 189, 248, 0.16)"
              stroke="#38bdf8"
              strokeWidth={2 / transform.zoom}
              strokeDasharray={`${6 / transform.zoom} ${4 / transform.zoom}`}
              pointerEvents="none"
            />
          )}

          {/* Placed Vehicles Layer */}
          <g id="vehicles-layer" data-export-exclude="true">
            {sortedVehicles.map((vehicle) => {
              const feedback = vehicleFeedbackById[vehicle.id];
              const isColliding =
                (vehicleCollisionMap[vehicle.id]?.length ?? 0) > 0 ||
                feedback?.blockedBy === 'vehicle_collision';
              return (
                <VehicleRenderer
                  key={vehicle.id}
                  vehicle={vehicle}
                  isSelected={vehicle.id === selectedVehicleId}
                  isColliding={isColliding}
                  feedback={feedback}
                  onPointerDown={(_e, v) => {
                    onSelectTile(null);
                    setSelectedTileIds([]);
                    selectedTileIdsRef.current = [];
                    onSelectVehicleRef.current?.(v.id);
                    movingVehicleIdRef.current = v.id;
                  }}
                />
              );
            })}
          </g>

          {/* Drag Hover Vehicle Footprint Indicator */}
          {hoverVehicleGhost && (
            <g
              data-export-exclude="true"
              transform={`translate(${hoverVehicleGhost.x}, ${hoverVehicleGhost.y}) rotate(${hoverVehicleGhost.heading})`}
              pointerEvents="none"
            >
              <rect
                x={-hoverVehicleGhost.width / 2 - 2}
                y={-hoverVehicleGhost.length / 2 - 2}
                width={hoverVehicleGhost.width + 4}
                height={hoverVehicleGhost.length + 4}
                rx={6}
                fill={hoverVehicleGhost.valid ? 'rgba(16, 185, 129, 0.25)' : 'rgba(244, 63, 94, 0.28)'}
                stroke={hoverVehicleGhost.valid ? '#10b981' : '#f43f5e'}
                strokeWidth="2.5"
                strokeDasharray="5 3"
              />
            </g>
          )}

          {/* Drag Hover Preview Indicator */}
          {hoverGridPos && draggedType && (
            <rect
              x={hoverGridPos.x * CELL_SIZE}
              y={hoverGridPos.y * CELL_SIZE}
              width={previewSize.cols * CELL_SIZE}
              height={previewSize.rows * CELL_SIZE}
              fill="rgba(56, 189, 248, 0.2)"
              stroke="#38bdf8"
              strokeWidth="2"
              strokeDasharray="4 4"
              className="pointer-events-none"
            />
          )}
        </g>
      </svg>

      {/* Selected Tile Floating Quick Actions Bar */}
      {selectedTile && selectedDef && (
        <div
          onMouseDown={(event) => event.stopPropagation()}
          className="absolute z-30 flex items-center gap-1 bg-[var(--bg-surface)] border border-[var(--border-subtle)] p-1.5 rounded-xl shadow-xl text-[var(--text-primary)] text-xs"
          style={{
            left: `${selectedTile.gridX * CELL_SIZE * transform.zoom + transform.x}px`,
            top: `${selectedTile.gridY * CELL_SIZE * transform.zoom + transform.y - 48}px`,
          }}
        >
          <span className="px-2 font-medium text-[var(--text-secondary)] border-r border-[var(--border-subtle)] flex items-center gap-1.5 whitespace-nowrap">
            {collidingTileIds.has(selectedTile.id) ? (
              <AlertTriangle size={14} className="text-rose-500" aria-hidden="true" />
            ) : (
              <Link2 size={14} className="text-emerald-500" aria-hidden="true" />
            )}
            {selectedTileIds.length > 1 ? `${selectedTileIds.length} tiles selected` : `${selectedDef.name} (${selectedTile.rotation}°)`}
          </span>
          <button
            type="button"
            onClick={rotateSelection}
            title="Rotate 90° (R)"
            aria-label="Rotate selected tiles 90 degrees"
            className="p-1.5 hover:bg-[var(--bg-surface-hover)] rounded-lg text-[var(--accent-soft-text)] transition cursor-pointer"
          >
            <RotateCw size={15} aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={duplicateSelection}
            title="Duplicate (D)"
            aria-label="Duplicate selected tiles"
            className="p-1.5 hover:bg-[var(--bg-surface-hover)] rounded-lg text-emerald-600 dark:text-emerald-400 transition cursor-pointer"
          >
            <Copy size={15} aria-hidden="true" />
          </button>
          <button
            type="button"
            onClick={deleteSelection}
            title="Delete (Del)"
            aria-label="Delete selected tiles"
            className="p-1.5 hover:bg-[var(--danger-bg)] hover:text-[var(--danger-text)] rounded-lg text-[var(--text-muted)] transition cursor-pointer"
          >
            <Trash2 size={15} aria-hidden="true" />
          </button>
        </div>
      )}

      {/* Viewport Zoom Controls overlay */}
      <div className="absolute bottom-5 right-5 z-20 flex items-center gap-1 bg-[var(--bg-surface)] border border-[var(--border-subtle)] p-1 rounded-xl text-[var(--text-secondary)] shadow-lg">
        <button
          type="button"
          onClick={() => onTransformChange({ ...transform, zoom: Math.max(0.25, transform.zoom - 0.15) })}
          className="min-h-9 min-w-9 inline-flex items-center justify-center hover:bg-[var(--bg-surface-hover)] rounded-lg transition cursor-pointer"
          title="Zoom Out"
          aria-label="Zoom out"
        >
          <ZoomOut size={16} aria-hidden="true" />
        </button>
        <span className="w-12 text-center text-xs font-mono font-semibold text-[var(--text-primary)]">
          {Math.round(transform.zoom * 100)}%
        </span>
        <button
          type="button"
          onClick={() => onTransformChange({ ...transform, zoom: Math.min(3.0, transform.zoom + 0.15) })}
          className="min-h-9 min-w-9 inline-flex items-center justify-center hover:bg-[var(--bg-surface-hover)] rounded-lg transition cursor-pointer"
          title="Zoom In"
          aria-label="Zoom in"
        >
          <ZoomIn size={16} aria-hidden="true" />
        </button>
        <div className="w-px h-5 bg-[var(--border-subtle)] my-auto mx-0.5" />
        <button
          type="button"
          onClick={() => onTransformChange({ x: 100, y: 100, zoom: 1 })}
          className="min-h-9 min-w-9 inline-flex items-center justify-center hover:bg-[var(--bg-surface-hover)] rounded-lg transition text-[var(--text-muted)] hover:text-[var(--text-primary)] cursor-pointer"
          title="Reset View"
          aria-label="Reset canvas view"
        >
          <Maximize2 size={16} aria-hidden="true" />
        </button>
      </div>
    </div>
  );
};
