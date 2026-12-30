import React, { useState } from 'react';
import { TileCategory, TileDefinition } from '../types/road';
import { TILE_CATEGORIES, TILE_DEFINITIONS } from '../utils/tileDefinitions';
import { RoadTileRenderer } from './RoadTileRenderer';
import { SVGDefs } from './SVGDefs';
import { Search, Layers } from 'lucide-react';

interface SidebarProps {
  onTileDragStart: (tile: TileDefinition) => void;
  onTileDragEnd: () => void;
  onQuickAddTile: (def: TileDefinition) => void;
}

export const Sidebar: React.FC<SidebarProps> = ({
  onTileDragStart,
  onTileDragEnd,
  onQuickAddTile,
}) => {
  const [searchQuery, setSearchQuery] = useState('');
  const [selectedCategory, setSelectedCategory] = useState<TileCategory | 'all'>('all');

  const filteredTiles = TILE_DEFINITIONS.filter((tile) => {
    const matchesSearch =
      tile.name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      tile.description.toLowerCase().includes(searchQuery.toLowerCase());
    const matchesCategory = selectedCategory === 'all' || tile.category === selectedCategory;
    return matchesSearch && matchesCategory;
  });

  return (
    <aside
      aria-label="Road tile catalog"
      className="w-full md:w-64 lg:w-80 shrink-0 h-full bg-[var(--bg-surface)] border-r border-[var(--border-subtle)] flex flex-col z-20 shadow-sm select-none"
    >
      {/* Search Header */}
      <div className="p-3 border-b border-[var(--border-subtle)] space-y-2.5">
        <div className="relative">
          <Search className="absolute left-3 top-2.5 text-[var(--text-muted)]" size={16} aria-hidden="true" />
          <input
            type="text"
            aria-label="Search road tiles"
            placeholder="Search road tiles..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full bg-[var(--bg-surface-alt)] border border-[var(--border-subtle)] rounded-lg pl-9 pr-3 py-1.5 text-sm text-[var(--text-primary)] placeholder-[var(--text-muted)] focus:outline-none focus:border-[var(--accent-bg)] transition"
          />
        </div>

        {/* Categories Bar */}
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
      </div>

      {/* Tile Grid Catalog */}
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
            {/* SVG Tile Thumbnail Preview */}
            <div className="w-20 h-20 lg:w-24 lg:h-24 bg-[var(--bg-canvas)] rounded-lg overflow-hidden flex items-center justify-center border border-[var(--border-subtle)] transition">
              <svg viewBox={`0 0 ${tile.gridCols * 160} ${tile.gridRows * 160}`} className="w-full h-full" aria-hidden="true">
                <SVGDefs />
                <RoadTileRenderer typeId={tile.id} isPreview />
              </svg>
            </div>

            {/* Tile Info */}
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

      {/* Footer Info */}
      <div className="p-3 border-t border-[var(--border-subtle)] bg-[var(--bg-surface-alt)] text-[11px] text-[var(--text-muted)] flex items-center justify-between">
        <span className="flex items-center gap-1.5">
          <Layers size={13} aria-hidden="true" />
          {filteredTiles.length} Tiles Catalog
        </span>
        <span className="font-mono">Drag to Canvas</span>
      </div>
    </aside>
  );
};
