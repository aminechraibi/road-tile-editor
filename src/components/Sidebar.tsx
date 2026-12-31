import React, { useState } from 'react';
import { TileCategory, TileDefinition } from '../types/road';
import { VehicleCategory, VehicleDefinition } from '../types/vehicle';
import { TILE_CATEGORIES, TILE_DEFINITIONS } from '../utils/tileDefinitions';
import {
  pxPerSecToKmh,
  VEHICLE_CATEGORIES,
  VEHICLE_DEFINITIONS,
} from '../utils/vehicleDefinitions';
import { RoadTileRenderer } from './RoadTileRenderer';
import { SVGDefs } from './SVGDefs';
import { Car, Layers, Search } from 'lucide-react';

interface SidebarProps {
  activeTab: 'tiles' | 'vehicles';
  onTabChange: (tab: 'tiles' | 'vehicles') => void;
  onTileDragStart: (tile: TileDefinition) => void;
  onTileDragEnd: () => void;
  onQuickAddTile: (def: TileDefinition) => void;
  onVehicleDragStart: (vehicle: VehicleDefinition) => void;
  onVehicleDragEnd: () => void;
  onQuickAddVehicle: (def: VehicleDefinition) => void;
}

export const Sidebar: React.FC<SidebarProps> = ({
  activeTab,
  onTabChange,
  onTileDragStart,
  onTileDragEnd,
  onQuickAddTile,
  onVehicleDragStart,
  onVehicleDragEnd,
  onQuickAddVehicle,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<TileCategory | 'all'>('all');
  const [selectedVehicleCategory, setSelectedVehicleCategory] = useState<VehicleCategory | 'all'>('all');

  const q = searchQuery.toLowerCase();

  const filteredTiles = TILE_DEFINITIONS.filter((tile) => {
    const matchesSearch = tile.name.toLowerCase().includes(q) || tile.description.toLowerCase().includes(q);
    const matchesCategory = selectedCategory === 'all' || tile.category === selectedCategory;
    return matchesSearch && matchesCategory;
  });

  const filteredVehicles = VEHICLE_DEFINITIONS.filter((v) => {
    const matchesSearch = v.name.toLowerCase().includes(q) || v.description.toLowerCase().includes(q);
    const matchesCategory = selectedVehicleCategory === 'all' || v.category === selectedVehicleCategory;
    return matchesSearch && matchesCategory;
  });

  return (
    <aside
      aria-label={activeTab === 'tiles' ? 'Road tile catalog' : 'Vehicle catalog'}
      className="w-full md:w-64 lg:w-80 shrink-0 h-full bg-[var(--bg-surface)] border-r border-[var(--border-subtle)] flex flex-col z-20 shadow-sm select-none"
    >
      {/* Top Mode Tabs */}
      <div className="p-2.5 border-b border-[var(--border-subtle)] grid grid-cols-2 gap-1 bg-[var(--bg-surface-alt)]">
        <button
          type="button"
          onClick={() => {
            onTabChange('tiles');
            setSearchQuery('');
          }}
          aria-pressed={activeTab === 'tiles'}
          className={`min-h-9 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition cursor-pointer ${
            activeTab === 'tiles'
              ? 'bg-[var(--accent-bg)] text-white shadow-sm'
              : 'text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)]'
          }`}
        >
          <Layers size={14} aria-hidden="true" />
          Road Tiles
        </button>
        <button
          type="button"
          onClick={() => {
            onTabChange('vehicles');
            setSearchQuery('');
          }}
          aria-pressed={activeTab === 'vehicles'}
          className={`min-h-9 rounded-lg text-xs font-semibold flex items-center justify-center gap-1.5 transition cursor-pointer ${
            activeTab === 'vehicles'
              ? 'bg-[var(--accent-bg)] text-white shadow-sm'
              : 'text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)]'
          }`}
        >
          <Car size={14} aria-hidden="true" />
          Vehicles ({VEHICLE_DEFINITIONS.length})
        </button>
      </div>

      {/* Search & Categories */}
      <div className="p-3 border-b border-[var(--border-subtle)] space-y-2.5">
        <div className="relative">
          <Search className="absolute left-3 top-2.5 text-[var(--text-muted)]" size={16} aria-hidden="true" />
          <input
            type="text"
            aria-label={activeTab === 'tiles' ? 'Search road tiles' : 'Search vehicles'}
            placeholder={activeTab === 'tiles' ? 'Search road tiles...' : 'Search vehicles...'}
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full bg-[var(--bg-surface-alt)] border border-[var(--border-subtle)] rounded-lg pl-9 pr-3 py-1.5 text-sm text-[var(--text-primary)] placeholder-[var(--text-muted)] focus:outline-none focus:border-[var(--accent-bg)] transition"
          />
        </div>

        {activeTab === 'tiles' ? (
          <div className="flex gap-1 overflow-x-auto pb-1">
            <button
              type="button"
              onClick={() => setSelectedCategory('all')}
              aria-pressed={selectedCategory === 'all'}
              className={`px-2.5 py-1 text-xs rounded-md whitespace-nowrap font-medium transition cursor-pointer ${
                selectedCategory === 'all'
                  ? 'bg-[var(--accent-bg)] text-white'
                  : 'bg-[var(--bg-surface-alt)] text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] border border-[var(--border-subtle)]'
              }`}
            >
              All Tiles
            </button>
            {TILE_CATEGORIES.map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => setSelectedCategory(cat.id as TileCategory)}
                aria-pressed={selectedCategory === cat.id}
                className={`px-2.5 py-1 text-xs rounded-md whitespace-nowrap font-medium transition cursor-pointer ${
                  selectedCategory === cat.id
                    ? 'bg-[var(--accent-bg)] text-white'
                    : 'bg-[var(--bg-surface-alt)] text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] border border-[var(--border-subtle)]'
                }`}
              >
                {cat.name}
              </button>
            ))}
          </div>
        ) : (
          <div className="flex gap-1 overflow-x-auto pb-1">
            <button
              type="button"
              onClick={() => setSelectedVehicleCategory('all')}
              aria-pressed={selectedVehicleCategory === 'all'}
              className={`px-2.5 py-1 text-xs rounded-md whitespace-nowrap font-medium transition cursor-pointer ${
                selectedVehicleCategory === 'all'
                  ? 'bg-[var(--accent-bg)] text-white'
                  : 'bg-[var(--bg-surface-alt)] text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] border border-[var(--border-subtle)]'
              }`}
            >
              All
            </button>
            {VEHICLE_CATEGORIES.map((cat) => (
              <button
                key={cat.id}
                type="button"
                onClick={() => setSelectedVehicleCategory(cat.id)}
                aria-pressed={selectedVehicleCategory === cat.id}
                className={`px-2.5 py-1 text-xs rounded-md whitespace-nowrap font-medium transition cursor-pointer ${
                  selectedVehicleCategory === cat.id
                    ? 'bg-[var(--accent-bg)] text-white'
                    : 'bg-[var(--bg-surface-alt)] text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)] border border-[var(--border-subtle)]'
                }`}
              >
                {cat.name}
              </button>
            ))}
          </div>
        )}
      </div>

      {/* Catalog Grid */}
      {activeTab === 'tiles' ? (
        <div className="flex-1 overflow-y-auto p-3 grid grid-cols-2 auto-rows-max content-start gap-2.5">
          {filteredTiles.map((tile) => (
            <button
              key={tile.id}
              type="button"
              draggable
              onDragStart={(e) => {
                e.dataTransfer.setData('application/road-tile-id', tile.id);
                onTileDragStart(tile);
              }}
              onDragEnd={onTileDragEnd}
              onClick={() => onQuickAddTile(tile)}
              aria-label={`Add ${tile.name}`}
              className="group relative bg-[var(--bg-surface-alt)] hover:bg-[var(--bg-surface-hover)] border border-[var(--border-subtle)] hover:border-[var(--accent-bg)] rounded-xl p-2 flex flex-col items-center text-left cursor-grab active:cursor-grabbing transition duration-150 shadow-sm"
            >
              <div className="w-20 h-20 lg:w-24 lg:h-24 bg-[var(--bg-canvas)] rounded-lg overflow-hidden flex items-center justify-center border border-[var(--border-subtle)] transition">
                <svg viewBox={`0 0 ${tile.gridCols * 160} ${tile.gridRows * 160}`} className="w-full h-full" aria-hidden="true">
                  <SVGDefs />
                  <RoadTileRenderer typeId={tile.id} isPreview />
                </svg>
              </div>
              <div className="mt-2 text-center w-full">
                <h4 className="text-xs font-semibold text-[var(--text-primary)] group-hover:text-[var(--accent-soft-text)] transition truncate">
                  {tile.name}
                </h4>
                <p className="text-[10px] text-[var(--text-muted)] truncate mt-0.5">{tile.description}</p>
              </div>
              <div className="absolute top-1.5 right-1.5 opacity-0 group-hover:opacity-100 transition">
                <span className="px-1.5 py-0.5 rounded bg-[var(--accent-bg)] text-white text-[10px] font-medium">Add</span>
              </div>
            </button>
          ))}

          {filteredTiles.length === 0 && (
            <div className="col-span-2 py-10 text-center text-[var(--text-muted)] text-xs">
              No road tiles found matching &ldquo;{searchQuery}&rdquo;
            </div>
          )}
        </div>
      ) : (
        <div className="flex-1 overflow-y-auto p-3 grid grid-cols-2 auto-rows-max content-start gap-2.5">
          {filteredVehicles.map((vehicle) => (
            <button
              key={vehicle.id}
              type="button"
              draggable
              onDragStart={(e) => {
                e.dataTransfer.setData('application/road-vehicle-id', vehicle.id);
                onVehicleDragStart(vehicle);
              }}
              onDragEnd={onVehicleDragEnd}
              onClick={() => onQuickAddVehicle(vehicle)}
              aria-label={`Spawn ${vehicle.name}`}
              className="group relative bg-[var(--bg-surface-alt)] hover:bg-[var(--bg-surface-hover)] border border-[var(--border-subtle)] hover:border-[var(--accent-bg)] rounded-xl p-2 flex flex-col items-center text-left cursor-grab active:cursor-grabbing transition duration-150 shadow-sm"
            >
              <div className="w-20 h-20 lg:w-24 lg:h-24 bg-[var(--bg-canvas)] rounded-lg overflow-hidden flex items-center justify-center border border-[var(--border-subtle)] p-2 transition">
                <img
                  src={vehicle.svgPath}
                  alt={vehicle.name}
                  draggable={false}
                  style={vehicle.baseRotation ? { transform: `rotate(${vehicle.baseRotation}deg)` } : undefined}
                  className="max-w-full max-h-full object-contain pointer-events-none"
                />
              </div>
              <div className="mt-2 text-center w-full">
                <h4 className="text-xs font-semibold text-[var(--text-primary)] group-hover:text-[var(--accent-soft-text)] transition truncate">
                  {vehicle.name}
                </h4>
                <p className="text-[10px] font-mono text-[var(--text-muted)] mt-0.5">
                  {pxPerSecToKmh(vehicle.maxSpeed)} km/h • {vehicle.width}×{vehicle.length}
                </p>
              </div>
              <div className="absolute top-1.5 right-1.5 opacity-0 group-hover:opacity-100 transition">
                <span className="px-1.5 py-0.5 rounded bg-[var(--accent-bg)] text-white text-[10px] font-medium">Spawn</span>
              </div>
            </button>
          ))}

          {filteredVehicles.length === 0 && (
            <div className="col-span-2 py-10 text-center text-[var(--text-muted)] text-xs">
              No vehicles found matching &ldquo;{searchQuery}&rdquo;
            </div>
          )}
        </div>
      )}

      {/* Footer Info */}
      <div className="p-3 border-t border-[var(--border-subtle)] bg-[var(--bg-surface-alt)] text-[11px] text-[var(--text-muted)] flex items-center justify-between">
        <span className="flex items-center gap-1.5">
          {activeTab === 'tiles' ? <Layers size={13} aria-hidden="true" /> : <Car size={13} aria-hidden="true" />}
          {activeTab === 'tiles' ? `${filteredTiles.length} Tiles Catalog` : `${filteredVehicles.length} Vehicles Ready`}
        </span>
        <span className="font-mono">{activeTab === 'tiles' ? 'Drag to Canvas' : 'Click or Drag'}</span>
      </div>
    </aside>
  );
};
