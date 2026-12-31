import React from 'react';
import { PlacedVehicle, VehicleControlInput, VehicleRuntimeFeedback } from '../types/vehicle';
import { getVehicleDefinition, pxPerSecToKmh } from '../utils/vehicleDefinitions';
import {
  AlertTriangle,
  ArrowDown,
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  OctagonX,
  Pause,
  Play,
} from 'lucide-react';

interface VehicleHUDProps {
  vehicle: PlacedVehicle;
  feedback?: VehicleRuntimeFeedback;
  onToggleRun: () => void;
  onEmergencyStop: () => void;
  onSetControl: (partial: Partial<VehicleControlInput>) => void;
}

export const VehicleHUD: React.FC<VehicleHUDProps> = ({
  vehicle,
  feedback,
  onToggleRun,
  onEmergencyStop,
  onSetControl,
}) => {
  const def = getVehicleDefinition(vehicle.typeId);
  const effectiveMax = Math.min(def.maxSpeed, vehicle.maxSpeedOverride ?? def.maxSpeed);
  const speedPct = Math.min(100, Math.round((Math.abs(vehicle.speed) / Math.max(1, effectiveMax)) * 100));

  const bindHold = (onPress: () => void, onRelease: () => void) => ({
    onPointerDown: (e: React.PointerEvent) => {
      e.preventDefault();
      e.stopPropagation();
      onPress();
    },
    onPointerUp: onRelease,
    onPointerLeave: onRelease,
    onPointerCancel: onRelease,
  });

  return (
    <div
      onMouseDown={(e) => e.stopPropagation()}
      className="absolute bottom-4 left-1/2 -translate-x-1/2 z-20 flex flex-wrap items-center justify-center gap-2 sm:gap-3 bg-[var(--bg-surface)]/95 backdrop-blur border border-[var(--border-subtle)] rounded-2xl shadow-xl px-3 py-2 text-[var(--text-primary)] max-w-[calc(100%-2rem)]"
    >
      {/* Speedometer */}
      <div className="flex items-center gap-2 pr-2 sm:pr-3 border-r border-[var(--border-subtle)]">
        <div className="text-right min-w-[3.75rem]">
          <div className="font-mono text-base font-bold leading-none">
            {pxPerSecToKmh(vehicle.speed)}
            <span className="text-[10px] font-medium text-[var(--text-muted)] ml-0.5">km/h</span>
          </div>
          <div className="mt-1 h-1.5 w-16 rounded-full bg-[var(--bg-surface-hover)] overflow-hidden">
            <div
              className={`h-full transition-all duration-75 ${
                feedback?.blockedBy ? 'bg-rose-500' : speedPct > 85 ? 'bg-amber-500' : 'bg-[var(--accent-bg)]'
              }`}
              style={{ width: `${speedPct}%` }}
            />
          </div>
        </div>
        <button
          type="button"
          onClick={onToggleRun}
          aria-pressed={vehicle.isRunning}
          aria-label={vehicle.isRunning ? 'Stop vehicle' : 'Start vehicle'}
          className={`min-h-9 min-w-9 inline-flex items-center justify-center rounded-xl border transition cursor-pointer ${
            vehicle.isRunning
              ? 'bg-amber-500 border-amber-600 text-white hover:bg-amber-600'
              : 'bg-emerald-600 border-emerald-700 text-white hover:bg-emerald-700'
          }`}
          title={vehicle.isRunning ? 'Stop' : 'Start'}
        >
          {vehicle.isRunning ? <Pause size={15} aria-hidden="true" /> : <Play size={15} aria-hidden="true" />}
        </button>
      </div>

      {/* Hold Controls */}
      <div className="flex items-center gap-1">
        <button
          type="button"
          aria-label="Steer left"
          title="Steer Left (A / ←)"
          className="min-h-9 min-w-9 inline-flex items-center justify-center rounded-lg bg-[var(--bg-surface-alt)] hover:bg-[var(--bg-surface-hover)] active:bg-[var(--accent-bg)] active:text-white border border-[var(--border-subtle)] cursor-pointer touch-none"
          {...bindHold(() => onSetControl({ steer: -1 }), () => onSetControl({ steer: 0 }))}
        >
          <ArrowLeft size={15} aria-hidden="true" />
        </button>
        <button
          type="button"
          aria-label="Accelerate"
          title="Accelerate (W / ↑)"
          className="min-h-9 min-w-9 inline-flex items-center justify-center rounded-lg bg-emerald-600/15 hover:bg-emerald-600/25 active:bg-emerald-600 active:text-white text-emerald-700 dark:text-emerald-300 border border-emerald-500/40 cursor-pointer touch-none"
          {...bindHold(() => onSetControl({ throttle: 1 }), () => onSetControl({ throttle: 0 }))}
        >
          <ArrowUp size={15} aria-hidden="true" />
        </button>
        <button
          type="button"
          aria-label="Brake or reverse"
          title="Brake / Reverse (S / ↓)"
          className="min-h-9 min-w-9 inline-flex items-center justify-center rounded-lg bg-amber-500/15 hover:bg-amber-500/25 active:bg-amber-500 active:text-white text-amber-700 dark:text-amber-300 border border-amber-500/40 cursor-pointer touch-none"
          {...bindHold(() => onSetControl({ brake: 1 }), () => onSetControl({ brake: 0 }))}
        >
          <ArrowDown size={15} aria-hidden="true" />
        </button>
        <button
          type="button"
          aria-label="Steer right"
          title="Steer Right (D / →)"
          className="min-h-9 min-w-9 inline-flex items-center justify-center rounded-lg bg-[var(--bg-surface-alt)] hover:bg-[var(--bg-surface-hover)] active:bg-[var(--accent-bg)] active:text-white border border-[var(--border-subtle)] cursor-pointer touch-none"
          {...bindHold(() => onSetControl({ steer: 1 }), () => onSetControl({ steer: 0 }))}
        >
          <ArrowRight size={15} aria-hidden="true" />
        </button>
        <button
          type="button"
          onClick={onEmergencyStop}
          aria-label="Emergency stop"
          title="Brake Stop (Space)"
          className="min-h-9 min-w-9 inline-flex items-center justify-center rounded-lg bg-[var(--danger-bg)] hover:opacity-90 text-[var(--danger-text)] border border-[var(--danger-border)] cursor-pointer ml-1"
        >
          <OctagonX size={15} aria-hidden="true" />
        </button>
      </div>

      {/* Warning status pill */}
      {(feedback?.blockedBy || feedback?.wrongWay) && (
        <div className="flex items-center gap-1 px-2 py-1 rounded-lg text-[11px] font-semibold bg-rose-500/15 text-rose-700 dark:text-rose-300 border border-rose-500/30">
          <AlertTriangle size={12} aria-hidden="true" />
          <span>
            {feedback.blockedBy === 'vehicle_collision'
              ? 'Collision'
              : feedback.blockedBy === 'one_way'
                ? 'One-Way'
                : feedback.blockedBy === 'barricade'
                  ? 'Barricade'
                  : feedback.blockedBy === 'median'
                    ? 'Median'
                    : feedback.blockedBy === 'off_road'
                      ? 'Road Edge'
                      : feedback.blockedBy === 'dead_end'
                        ? 'End of Road'
                        : 'Wrong Way'}
          </span>
        </div>
      )}
    </div>
  );
};
