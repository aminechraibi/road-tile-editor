import React from 'react';
import {
  PlacedVehicle,
  VehicleDriveMode,
  VehicleRuntimeFeedback,
  VehicleTypeId,
} from '../types/vehicle';
import {
  getVehicleDefinition,
  pxPerSecToKmh,
  VEHICLE_DEFINITIONS,
} from '../utils/vehicleDefinitions';
import {
  AlertTriangle,
  Car,
  Compass,
  Copy,
  Gauge,
  Navigation,
  Pause,
  Play,
  RotateCcw,
  RotateCw,
  ShieldCheck,
  Trash2,
} from 'lucide-react';

interface VehicleInspectorProps {
  vehicle: PlacedVehicle;
  feedback?: VehicleRuntimeFeedback;
  totalVehiclesCount: number;
  onUpdateVehicle: (vehicle: PlacedVehicle) => void;
  onChangeVehicleType: (vehicleId: string, nextTypeId: VehicleTypeId) => void;
  onRotateVehicle: (vehicleId: string, deltaDeg: number) => void;
  onDeleteVehicle: (vehicleId: string) => void;
  onDuplicateVehicle: (vehicle: PlacedVehicle) => void;
  onAdjustSpeed: (vehicleId: string, deltaPxPerSec: number) => void;
}

const SURFACE_LABELS: Record<string, string> = {
  road: 'Road Segment',
  curve: 'Curve',
  intersection: 'Intersection',
  roundabout: 'Roundabout',
  parking: 'Parking Lot',
};

const BLOCK_LABELS: Record<string, string> = {
  off_road: 'Road boundary',
  median: 'Divided median',
  barricade: 'Barricade ahead',
  vehicle_collision: 'Vehicle collision',
  one_way: 'One-way restriction',
  dead_end: 'End of connected road',
};

export const VehicleInspector: React.FC<VehicleInspectorProps> = ({
  vehicle,
  feedback,
  totalVehiclesCount,
  onUpdateVehicle,
  onChangeVehicleType,
  onRotateVehicle,
  onDeleteVehicle,
  onDuplicateVehicle,
  onAdjustSpeed,
}) => {
  const def = getVehicleDefinition(vehicle.typeId);
  const effectiveMax = Math.min(def.maxSpeed, vehicle.maxSpeedOverride ?? def.maxSpeed);

  return (
    <aside
      aria-label="Vehicle inspector"
      className="w-full md:w-64 lg:w-80 shrink-0 h-full bg-[var(--bg-surface)] border-l border-[var(--border-subtle)] p-4 flex flex-col justify-between z-20 select-none text-[var(--text-secondary)] overflow-y-auto"
    >
      <div className="space-y-4">
        {/* Header with thumbnail */}
        <div className="border-b border-[var(--border-subtle)] pb-3 flex items-start gap-3">
          <div className="w-12 h-16 shrink-0 bg-[var(--bg-canvas)] border border-[var(--border-subtle)] rounded-lg flex items-center justify-center overflow-hidden p-1">
            <img
              src={def.svgPath}
              alt={def.name}
              style={def.baseRotation ? { transform: `rotate(${def.baseRotation}deg)` } : undefined}
              className="w-full h-full object-contain"
            />
          </div>
          <div className="min-w-0 flex-1">
            <span className="text-[10px] font-bold uppercase tracking-wider text-[var(--accent-soft-text)] bg-[var(--accent-soft)] border border-[var(--accent-border)] px-2 py-0.5 rounded-full">
              {def.category}
            </span>
            <h3 className="text-sm font-bold text-[var(--text-primary)] mt-1 truncate">{def.name}</h3>
            <p className="text-[11px] text-[var(--text-muted)] mt-0.5">
              {def.width}×{def.length}px • {totalVehiclesCount} on map
            </p>
          </div>
        </div>

        {/* Status banner */}
        <div className="bg-[var(--bg-surface-alt)] border border-[var(--border-subtle)] rounded-xl p-2.5 text-[11px] space-y-1.5">
          <div className="flex items-center justify-between">
            <span className="text-[var(--text-muted)]">Surface</span>
            <span className="font-semibold text-[var(--text-primary)]">
              {feedback?.surfaceKind ? SURFACE_LABELS[feedback.surfaceKind] : 'Unknown'}
            </span>
          </div>
          <div className="flex items-center justify-between">
            <span className="text-[var(--text-muted)]">Direction</span>
            {feedback?.wrongWay ? (
              <span className="font-semibold text-amber-600 dark:text-amber-400 flex items-center gap-1">
                <AlertTriangle size={12} aria-hidden="true" />
                Wrong Way
              </span>
            ) : (
              <span className="font-semibold text-emerald-600 dark:text-emerald-400 flex items-center gap-1">
                <ShieldCheck size={12} aria-hidden="true" />
                Valid Lane
              </span>
            )}
          </div>
          {feedback?.blockedBy && (
            <div className="flex items-center justify-between text-rose-600 dark:text-rose-400 font-semibold pt-1 border-t border-[var(--border-subtle)]">
              <span className="flex items-center gap-1">
                <AlertTriangle size={12} aria-hidden="true" />
                Stopped
              </span>
              <span>{BLOCK_LABELS[feedback.blockedBy] ?? feedback.blockedBy}</span>
            </div>
          )}
        </div>

        {/* Vehicle Type Selector */}
        <div className="space-y-1.5">
          <label
            htmlFor="vehicle-type-select"
            className="text-xs font-semibold text-[var(--text-primary)] flex items-center gap-1.5"
          >
            <Car size={14} className="text-[var(--accent-soft-text)]" aria-hidden="true" />
            Vehicle Type
          </label>
          <select
            id="vehicle-type-select"
            value={vehicle.typeId}
            onChange={(e) => onChangeVehicleType(vehicle.id, e.target.value as VehicleTypeId)}
            className="w-full bg-[var(--bg-surface-alt)] border border-[var(--border-subtle)] text-[var(--text-primary)] rounded-lg px-2.5 py-2 text-xs focus:outline-none focus:border-[var(--accent-bg)] cursor-pointer"
          >
            {VEHICLE_DEFINITIONS.map((opt) => (
              <option key={opt.id} value={opt.id}>
                {opt.name} ({pxPerSecToKmh(opt.maxSpeed)} km/h max)
              </option>
            ))}
          </select>
        </div>

        {/* Position & Heading */}
        <div className="space-y-2.5">
          <h4 className="text-xs font-semibold text-[var(--text-primary)] flex items-center gap-1.5">
            <Compass size={14} className="text-[var(--accent-soft-text)]" aria-hidden="true" />
            Position &amp; Heading
          </h4>
          <div className="grid grid-cols-2 gap-2 text-xs">
            <div className="bg-[var(--bg-surface-alt)] p-2 rounded-lg border border-[var(--border-subtle)]">
              <span className="text-[10px] text-[var(--text-muted)] block">World X</span>
              <span className="font-mono font-bold text-[var(--text-primary)]">{Math.round(vehicle.x)}px</span>
            </div>
            <div className="bg-[var(--bg-surface-alt)] p-2 rounded-lg border border-[var(--border-subtle)]">
              <span className="text-[10px] text-[var(--text-muted)] block">World Y</span>
              <span className="font-mono font-bold text-[var(--text-primary)]">{Math.round(vehicle.y)}px</span>
            </div>
          </div>

          <div className="bg-[var(--bg-surface-alt)] p-2.5 rounded-lg border border-[var(--border-subtle)] space-y-2">
            <div className="flex items-center justify-between text-xs">
              <span>Heading</span>
              <span className="font-mono font-bold text-[var(--accent-soft-text)]">
                {Math.round(vehicle.heading)}°
              </span>
            </div>
            <input
              type="range"
              aria-label="Vehicle heading angle"
              min="0"
              max="359"
              step="1"
              value={Math.round(vehicle.heading) % 360}
              onChange={(e) => {
                const target = Number(e.target.value);
                onRotateVehicle(vehicle.id, target - vehicle.heading);
              }}
              className="w-full accent-[var(--accent-bg)] h-1.5 bg-[var(--bg-surface-hover)] rounded-lg cursor-pointer"
            />
            <div className="grid grid-cols-4 gap-1">
              {[-90, -15, 15, 90].map((delta) => (
                <button
                  key={delta}
                  type="button"
                  onClick={() => onRotateVehicle(vehicle.id, delta)}
                  className="py-1 text-[11px] font-mono bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-hover)] border border-[var(--border-subtle)] rounded text-[var(--text-primary)] flex items-center justify-center gap-0.5 cursor-pointer"
                >
                  {delta < 0 ? (
                    <RotateCcw size={11} aria-hidden="true" />
                  ) : (
                    <RotateCw size={11} aria-hidden="true" />
                  )}
                  {delta > 0 ? `+${delta}°` : `${delta}°`}
                </button>
              ))}
            </div>
          </div>
        </div>

        {/* Speed & Engine Controls */}
        <div className="space-y-3 bg-[var(--bg-surface-alt)] p-3 rounded-xl border border-[var(--border-subtle)] text-xs">
          <h4 className="font-semibold text-[var(--text-primary)] flex items-center gap-1.5 border-b border-[var(--border-subtle)] pb-2">
            <Gauge size={14} className="text-[var(--accent-soft-text)]" aria-hidden="true" />
            Drive &amp; Speed Control
          </h4>

          {/* Start / Stop + Speed Step */}
          <div className="grid grid-cols-3 gap-1.5">
            <button
              type="button"
              onClick={() =>
                onUpdateVehicle({
                  ...vehicle,
                  isRunning: !vehicle.isRunning,
                  speed: vehicle.isRunning ? vehicle.speed : Math.max(vehicle.speed, 0),
                })
              }
              aria-pressed={vehicle.isRunning}
              className={`min-h-9 rounded-lg text-[11px] font-semibold flex items-center justify-center gap-1 transition border cursor-pointer ${
                vehicle.isRunning
                  ? 'bg-amber-500 border-amber-600 text-white hover:bg-amber-600'
                  : 'bg-emerald-600 border-emerald-700 text-white hover:bg-emerald-700'
              }`}
            >
              {vehicle.isRunning ? <Pause size={13} aria-hidden="true" /> : <Play size={13} aria-hidden="true" />}
              {vehicle.isRunning ? 'Stop' : 'Start'}
            </button>
            <button
              type="button"
              onClick={() => onAdjustSpeed(vehicle.id, -35)}
              className="min-h-9 rounded-lg bg-[var(--bg-surface)] hover:bg-[var(--bg-surface-hover)] border border-[var(--border-subtle)] text-[var(--text-primary)] font-semibold text-[11px] cursor-pointer"
            >
              Decel −
            </button>
            <button
              type="button"
              onClick={() => onAdjustSpeed(vehicle.id, 35)}
              className="min-h-9 rounded-lg bg-[var(--accent-bg)] hover:bg-[var(--accent-bg-hover)] text-white font-semibold text-[11px] cursor-pointer"
            >
              Accel +
            </button>
          </div>

          {/* Current Speed Readout */}
          <div className="flex items-center justify-between px-2 py-1.5 rounded-lg bg-[var(--bg-surface)] border border-[var(--border-subtle)]">
            <span className="text-[var(--text-muted)]">Current Speed</span>
            <span className="font-mono font-bold text-[var(--text-primary)]">
              {pxPerSecToKmh(vehicle.speed)} km/h{' '}
              <span className="text-[10px] text-[var(--text-muted)]">({Math.round(vehicle.speed)} px/s)</span>
            </span>
          </div>

          {/* Drive Mode */}
          <div className="space-y-1">
            <span className="text-[10px] text-[var(--text-muted)] flex items-center gap-1 font-medium">
              <Navigation size={11} aria-hidden="true" />
              Drive Mode
            </span>
            <div className="grid grid-cols-2 gap-1">
              {(['manual', 'auto'] as VehicleDriveMode[]).map((mode) => (
                <button
                  key={mode}
                  type="button"
                  aria-pressed={vehicle.driveMode === mode}
                  onClick={() => onUpdateVehicle({ ...vehicle, driveMode: mode })}
                  className={`py-1.5 text-[11px] rounded font-medium border transition cursor-pointer ${
                    vehicle.driveMode === mode
                      ? 'bg-[var(--accent-bg)] border-[var(--accent-bg)] text-white'
                      : 'bg-[var(--bg-surface)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)]'
                  }`}
                >
                  {mode === 'manual' ? 'Manual (Keys)' : 'Follow Road'}
                </button>
              ))}
            </div>
          </div>

          {/* Lane Side (Right-Hand vs Left-Hand) */}
          <div className="space-y-1">
            <span className="text-[10px] text-[var(--text-muted)] block font-medium">
              Lane Side (Forward = Right, Opposite = Left)
            </span>
            <div className="grid grid-cols-2 gap-1">
              {(['right', 'left'] as const).map((side) => (
                <button
                  key={side}
                  type="button"
                  aria-pressed={vehicle.laneSide === side}
                  onClick={() => onUpdateVehicle({ ...vehicle, laneSide: side })}
                  className={`py-1.5 text-[11px] rounded font-medium border transition cursor-pointer ${
                    vehicle.laneSide === side
                      ? 'bg-[var(--accent-bg)] border-[var(--accent-bg)] text-white'
                      : 'bg-[var(--bg-surface)] border-[var(--border-subtle)] text-[var(--text-secondary)] hover:bg-[var(--bg-surface-hover)]'
                  }`}
                >
                  {side === 'right' ? 'Right Lane' : 'Left Lane'}
                </button>
              ))}
            </div>
          </div>

          {/* Cruise / Target Speed */}
          <div className="space-y-1">
            <div className="flex items-center justify-between text-[11px]">
              <label htmlFor="target-speed-range">Cruise Target Speed</label>
              <span className="font-mono text-[var(--accent-soft-text)]">
                {pxPerSecToKmh(vehicle.targetSpeed)} km/h
              </span>
            </div>
            <input
              id="target-speed-range"
              type="range"
              min="20"
              max={effectiveMax}
              step="5"
              value={Math.min(vehicle.targetSpeed, effectiveMax)}
              onChange={(e) =>
                onUpdateVehicle({
                  ...vehicle,
                  targetSpeed: Number(e.target.value),
                })
              }
              className="w-full accent-[var(--accent-bg)] h-1.5 bg-[var(--bg-surface-hover)] rounded-lg cursor-pointer"
            />
          </div>

          {/* Max Speed Limit */}
          <div className="space-y-1">
            <div className="flex items-center justify-between text-[11px]">
              <label htmlFor="max-speed-range">Max Speed Limit</label>
              <span className="font-mono text-[var(--text-primary)]">
                {pxPerSecToKmh(effectiveMax)} km/h
              </span>
            </div>
            <input
              id="max-speed-range"
              type="range"
              min="40"
              max={def.maxSpeed}
              step="5"
              value={effectiveMax}
              onChange={(e) => {
                const limit = Number(e.target.value);
                onUpdateVehicle({
                  ...vehicle,
                  maxSpeedOverride: limit,
                  targetSpeed: Math.min(vehicle.targetSpeed, limit),
                });
              }}
              className="w-full accent-[var(--accent-bg)] h-1.5 bg-[var(--bg-surface-hover)] rounded-lg cursor-pointer"
            />
          </div>

          {/* One-Way Rule Toggle */}
          <label className="flex items-center justify-between text-[var(--text-secondary)] cursor-pointer pt-1 border-t border-[var(--border-subtle)]">
            <span>Enforce One-Way Arrows</span>
            <input
              type="checkbox"
              checked={vehicle.respectOneWay}
              onChange={(e) => onUpdateVehicle({ ...vehicle, respectOneWay: e.target.checked })}
              className="w-4 h-4 accent-[var(--accent-bg)] rounded cursor-pointer"
            />
          </label>

          <p className="text-[10px] text-[var(--text-muted)] leading-snug pt-0.5">
            Controls: <span className="font-mono text-[var(--text-primary)]">W/↑</span> accel,{' '}
            <span className="font-mono text-[var(--text-primary)]">S/↓</span> brake/rev,{' '}
            <span className="font-mono text-[var(--text-primary)]">A/D</span> steer,{' '}
            <span className="font-mono text-[var(--text-primary)]">Space</span> stop.
          </p>
        </div>
      </div>

      {/* Actions */}
      <div className="pt-4 border-t border-[var(--border-subtle)] space-y-2 mt-4">
        <button
          type="button"
          onClick={() => onDuplicateVehicle(vehicle)}
          className="w-full min-h-10 py-2 bg-[var(--bg-surface-alt)] hover:bg-[var(--bg-surface-hover)] border border-[var(--border-subtle)] text-[var(--text-primary)] rounded-xl text-xs font-semibold flex items-center justify-center gap-2 transition cursor-pointer"
        >
          <Copy size={15} aria-hidden="true" />
          Duplicate Vehicle
        </button>

        <button
          type="button"
          onClick={() => onDeleteVehicle(vehicle.id)}
          className="w-full min-h-10 py-2 bg-[var(--danger-bg)] hover:opacity-90 text-[var(--danger-text)] rounded-xl text-xs font-semibold flex items-center justify-center gap-2 transition border border-[var(--danger-border)] cursor-pointer"
        >
          <Trash2 size={15} aria-hidden="true" />
          Remove Vehicle
        </button>
      </div>
    </aside>
  );
};
