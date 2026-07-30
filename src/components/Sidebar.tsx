import React, { useState } from 'react';
import { TileCategory, TileDefinition } from '../types/road';
import { TILE_CATEGORIES, TILE_DEFINITIONS } from '../utils/tileDefinitions';
import { RoadTileRenderer } from './RoadTileRenderer';
import { SVGDefs } from './SVGDefs';
import { Search, Layers, ChevronRight } from 'lucide-react';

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
    <aside className="w-80 h-full bg-slate-900 border-r border-slate-800 flex flex-col z-20 shadow-xl select-none">
      {/* Search Header */}
      <div className="p-3 border-b border-slate-800 space-y-2.5">
        <div className="relative">
          <Search className="absolute left-3 top-2.5 text-slate-400" size={16} />
          <input
            type="text"
            placeholder="Search road tiles..."
            value={searchQuery}
            onChange={(e) => setSearchQuery(e.target.value)}
            className="w-full bg-slate-950 border border-slate-800 rounded-lg pl-9 pr-3 py-1.5 text-sm text-slate-200 placeholder-slate-500 focus:outline-none focus:border-sky-500 transition"
          />
        </div>

        {/* Categories Bar */}
        <div className="flex gap-1 overflow-x-auto pb-1 scrollbar-thin scrollbar-thumb-slate-800">
          <button
            onClick={() => setSelectedCategory('all')}
            className={`px-2.5 py-1 text-xs rounded-md whitespace-nowrap font-medium transition ${
              selectedCategory === 'all'
                ? 'bg-sky-600 text-white'
                : 'bg-slate-800/80 text-slate-400 hover:text-slate-200 hover:bg-slate-800'
            }`}
          >
            All Tiles
          </button>
          {TILE_CATEGORIES.map((cat) => (
            <button
              key={cat.id}
              onClick={() => setSelectedCategory(cat.id as TileCategory)}
              className={`px-2.5 py-1 text-xs rounded-md whitespace-nowrap font-medium transition ${
                selectedCategory === cat.id
                  ? 'bg-sky-600 text-white'
                  : 'bg-slate-800/80 text-slate-400 hover:text-slate-200 hover:bg-slate-800'
              }`}
            >
              {cat.name}
            </button>
          ))}
        </div>
      </div>

      {/* Tile Grid Catalog */}
      <div className="flex-1 overflow-y-auto p-3 grid grid-cols-2 auto-rows-max content-start gap-2.5 scrollbar-thin scrollbar-thumb-slate-800">
        {filteredTiles.map((tile) => (
          <div
            key={tile.id}
            draggable
            onDragStart={(e) => {
              e.dataTransfer.setData('application/road-tile-id', tile.id);
              onTileDragStart(tile);
            }}
            onDragEnd={onTileDragEnd}
            onClick={() => onQuickAddTile(tile)}
            className="group relative bg-slate-950/80 hover:bg-slate-800/90 border border-slate-800/90 hover:border-sky-500/50 rounded-xl p-2 flex flex-col items-center cursor-grab active:cursor-grabbing transition duration-150 shadow-md hover:shadow-sky-950/30"
          >
            {/* SVG Tile Thumbnail Preview */}
            <div className="w-24 h-24 bg-[#0b1320] rounded-lg overflow-hidden flex items-center justify-center border border-slate-900 group-hover:border-slate-700/60 transition">
              <svg viewBox={`0 0 ${tile.gridCols * 160} ${tile.gridRows * 160}`} className="w-full h-full">
                <SVGDefs />
                <RoadTileRenderer typeId={tile.id} isPreview />
              </svg>
            </div>

            {/* Tile Info */}
            <div className="mt-2 text-center w-full">
              <h4 className="text-xs font-semibold text-slate-200 group-hover:text-sky-400 transition truncate">
                {tile.name}
              </h4>
              <p className="text-[10px] text-slate-500 truncate mt-0.5">{tile.description}</p>
            </div>

            <div className="absolute top-1.5 right-1.5 opacity-0 group-hover:opacity-100 transition">
              <span className="p-1 rounded bg-sky-600/90 text-white text-[10px]">Add</span>
            </div>
          </div>
        ))}

        {filteredTiles.length === 0 && (
          <div className="col-span-2 py-10 text-center text-slate-500 text-xs">
            No road tiles found matching "{searchQuery}"
          </div>
        )}
      </div>

      {/* Footer Info */}
      <div className="p-3 border-t border-slate-800 bg-slate-950/60 text-[11px] text-slate-500 flex items-center justify-between">
        <span className="flex items-center gap-1.5">
          <Layers size={13} className="text-slate-400" />
          {filteredTiles.length} Tiles Catalog
        </span>
        <span className="text-slate-400 font-mono">Drag to Canvas</span>
      </div>
    </aside>
  );
};
