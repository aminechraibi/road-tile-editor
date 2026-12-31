import React from 'react';
import { PlacedVehicle, VehicleRuntimeFeedback } from '../types/vehicle';
import { getVehicleDefinition } from '../utils/vehicleDefinitions';

interface VehicleRendererProps {
  vehicle: PlacedVehicle;
  isSelected: boolean;
  isColliding: boolean;
  feedback?: VehicleRuntimeFeedback;
  onPointerDown?: (e: React.MouseEvent, vehicle: PlacedVehicle) => void;
}

export const VehicleRenderer: React.FC<VehicleRendererProps> = ({
  vehicle,
  isSelected,
  isColliding,
  feedback,
  onPointerDown,
}) => {
  const def = getVehicleDefinition(vehicle.typeId);
  const halfW = def.width / 2;
  const halfL = def.length / 2;
  const isBraking = !!feedback?.braking;
  const isWrongWay = !!feedback?.wrongWay;

  return (
    <g
      data-vehicle-id={vehicle.id}
      data-export-exclude="true"
      transform={`translate(${vehicle.x}, ${vehicle.y}) rotate(${vehicle.heading})`}
      onMouseDown={(e) => {
        if (onPointerDown) {
          e.stopPropagation();
          onPointerDown(e, vehicle);
        }
      }}
      className="cursor-pointer select-none"
    >
      {/* Subtle grounded contact shadow */}
      <rect
        x={-halfW + 1}
        y={-halfL + 2}
        width={def.width}
        height={def.length}
        rx={Math.min(8, def.width * 0.28)}
        fill="rgba(2, 6, 23, 0.45)"
      />

      {/* Normalized vehicle SVG sprite (nose always faces -Y / North at heading 0°) */}
      <g transform={def.baseRotation ? `rotate(${def.baseRotation})` : undefined}>
        <image
          href={def.svgPath}
          x={-halfW}
          y={-halfL}
          width={def.width}
          height={def.length}
          preserveAspectRatio="xMidYMid meet"
        />
      </g>

      {/* Rear brake lights glow */}
      {isBraking && (
        <g pointerEvents="none">
          <circle cx={-halfW + 4.5} cy={halfL - 2} r={3.5} fill="#ff2d55" opacity="0.85" />
          <circle cx={halfW - 4.5} cy={halfL - 2} r={3.5} fill="#ff2d55" opacity="0.85" />
        </g>
      )}

      {/* Subtle headlights glow when running */}
      {vehicle.isRunning && (
        <g pointerEvents="none" opacity="0.28">
          <polygon
            points={`${-halfW + 4},${-halfL} ${-halfW - 5},${-halfL - 28} ${-halfW + 11},${-halfL - 28} ${-halfW + 8},${-halfL}`}
            fill="#fef08a"
          />
          <polygon
            points={`${halfW - 8},${-halfL} ${halfW - 11},${-halfL - 28} ${halfW + 5},${-halfL - 28} ${halfW - 4},${-halfL}`}
            fill="#fef08a"
          />
        </g>
      )}

      {/* Collision highlight ring */}
      {isColliding && (
        <rect
          x={-halfW - 4}
          y={-halfL - 4}
          width={def.width + 8}
          height={def.length + 8}
          rx={7}
          fill="rgba(244, 63, 94, 0.18)"
          stroke="#f43f5e"
          strokeWidth="2.5"
          strokeDasharray="5 3"
          pointerEvents="none"
        />
      )}

      {/* Wrong-way indicator ring */}
      {!isColliding && isWrongWay && (
        <rect
          x={-halfW - 4}
          y={-halfL - 4}
          width={def.width + 8}
          height={def.length + 8}
          rx={7}
          fill="rgba(245, 158, 11, 0.14)"
          stroke="#f59e0b"
          strokeWidth="2"
          strokeDasharray="4 3"
          pointerEvents="none"
        />
      )}

      {/* Active selection ring + front heading chevron */}
      {isSelected && (
        <g pointerEvents="none">
          <rect
            x={-halfW - 5}
            y={-halfL - 5}
            width={def.width + 10}
            height={def.length + 10}
            rx={8}
            fill="none"
            stroke="#38bdf8"
            strokeWidth="2.5"
            strokeDasharray="6 3"
          />
          <polygon
            points={`0,${-halfL - 14} -5,${-halfL - 6} 5,${-halfL - 6}`}
            fill="#38bdf8"
          />
        </g>
      )}
    </g>
  );
};
