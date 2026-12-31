import React from 'react';
import { CELL_SIZE, NARROW_ROAD_WIDTH, ROAD_COLORS, ROAD_WIDTH } from '../utils/constants';
import { MiddleLineType, LaneMode } from '../types/road';

interface RoadTileRendererProps {
  typeId: string;
  rotation?: number;
  bezierOffset?: number;
  isPreview?: boolean;

  hasMiddleLine?: boolean;
  middleLineType?: MiddleLineType;
  laneMode?: LaneMode;
  isNarrow?: boolean;
  startBlocked?: boolean;
  endBlocked?: boolean;
  port3Blocked?: boolean;
  port4Blocked?: boolean;
}

const C = CELL_SIZE; // 160
const HALF = C / 2; // 80
const STANDARD_RW = ROAD_WIDTH;
const NARROW_RW = NARROW_ROAD_WIDTH;

const evalCubic = (t: number, p0: { x: number; y: number }, p1: { x: number; y: number }, p2: { x: number; y: number }, p3: { x: number; y: number }) => {
  const u = 1 - t;
  const tt = t * t;
  const uu = u * u;
  const uuu = uu * u;
  const ttt = tt * t;
  const x = uuu * p0.x + 3 * uu * t * p1.x + 3 * u * tt * p2.x + ttt * p3.x;
  const y = uuu * p0.y + 3 * uu * t * p1.y + 3 * u * tt * p2.y + ttt * p3.y;
  const dx = 3 * uu * (p1.x - p0.x) + 6 * u * t * (p2.x - p1.x) + 3 * tt * (p3.x - p2.x);
  const dy = 3 * uu * (p1.y - p0.y) + 6 * u * t * (p2.y - p1.y) + 3 * tt * (p3.y - p2.y);
  const angleDeg = (Math.atan2(-dy, -dx) * 180) / Math.PI + 90;
  return { x, y, angleDeg };
};

const getBezierPointAndAngle = (t: number, offset: number) => {
  const midX = HALF + offset;
  const halfC = C * 0.5;
  if (t <= 0.5) {
    const localT = t * 2;
    return evalCubic(
      localT,
      { x: HALF, y: 0 },
      { x: HALF, y: C * 0.25 },
      { x: midX, y: C * 0.25 },
      { x: midX, y: halfC }
    );
  }
  const localT = (t - 0.5) * 2;
  return evalCubic(
    localT,
    { x: midX, y: halfC },
    { x: midX, y: C * 0.75 },
    { x: HALF, y: C * 0.75 },
    { x: HALF, y: C }
  );
};

// Hazard barricade component for dead-ends
const renderBarricade = (yPos: number, roadWidth: number) => {
  const halfWidth = roadWidth / 2;
  const startX = HALF - halfWidth - 4;
  const barWidth = roadWidth + 8;
  const height = 14;

  return (
    <g transform={`translate(0, ${yPos})`}>
      {/* Heavy Jersey base */}
      <rect x={startX} y={0} width={barWidth} height={height} fill="#334155" stroke="#64748b" strokeWidth="2" rx="2" />
      {/* Red & White diagonal hazard stripes */}
      <rect x={startX + 2} y={2} width={barWidth - 4} height={height - 4} rx="1" fill="url(#hazardStripe)" />
      {/* Warning lights */}
      <rect x={startX - 3} y={-2} width={6} height={18} fill="#f59e0b" rx="2" />
      <rect x={startX + barWidth - 3} y={-2} width={6} height={18} fill="#f59e0b" rx="2" />
      <circle cx={startX} cy={2} r={3} fill="#fbbf24" />
      <circle cx={startX + barWidth} cy={2} r={3} fill="#fbbf24" />
    </g>
  );
};

const renderBarricadePos = (xCenter: number, yPos: number, rotationDeg: number, roadWidth: number) => {
  const halfWidth = roadWidth / 2;
  const startX = -halfWidth - 4;
  const barWidth = roadWidth + 8;
  const height = 14;

  return (
    <g transform={`translate(${xCenter}, ${yPos}) rotate(${rotationDeg})`}>
      {/* Heavy Jersey base */}
      <rect x={startX} y={0} width={barWidth} height={height} fill="#334155" stroke="#64748b" strokeWidth="2" rx="2" />
      <rect x={startX + 2} y={2} width={barWidth - 4} height={height - 4} rx="1" fill="url(#hazardStripe)" />
      {/* Warning lights */}
      <rect x={startX - 3} y={-2} width={6} height={18} fill="#f59e0b" rx="2" />
      <rect x={startX + barWidth - 3} y={-2} width={6} height={18} fill="#f59e0b" rx="2" />
      <circle cx={startX} cy={2} r={3} fill="#fbbf24" />
      <circle cx={startX + barWidth} cy={2} r={3} fill="#fbbf24" />
    </g>
  );
};

const renderPortBarricade = (portDir: 'N' | 'S' | 'E' | 'W', roadWidth: number) => {
  switch (portDir) {
    case 'N':
      return renderBarricade(0, roadWidth);
    case 'S':
      return renderBarricade(C - 14, roadWidth);
    case 'E':
      return (
        <g transform={`translate(${C - 14}, ${HALF}) rotate(90) translate(${-HALF}, 0)`}>
          {renderBarricade(0, roadWidth)}
        </g>
      );
    case 'W':
      return (
        <g transform={`translate(0, ${HALF}) rotate(270) translate(${-HALF}, 0)`}>
          {renderBarricade(0, roadWidth)}
        </g>
      );
  }
};

export const RoadTileRenderer: React.FC<RoadTileRendererProps> = ({
  typeId,
  bezierOffset = 0,
  hasMiddleLine = true,
  middleLineType = 'dashed',
  laneMode = 'standard',
  isNarrow = false,
  startBlocked = false,
  endBlocked = false,
  port3Blocked = false,
  port4Blocked = false,
}) => {
  const roadWidth = isNarrow ? NARROW_RW : STANDARD_RW;
  const halfWidth = roadWidth / 2;

  // Unified Straight Road Renderer
  const renderStraightRoad = () => {
    if (bezierOffset && bezierOffset !== 0) {
      // C1-continuous two-half Bezier with vertical tangents at y=0, y=C/2, and y=C
      // so adjacent tiles always join flush without flared wedges or gaps.
      const getBezierPath = (xOff: number) => {
        const x = HALF + xOff;
        const midX = x + bezierOffset;
        return [
          `M ${x} 0`,
          `C ${x} ${C * 0.25}, ${midX} ${C * 0.25}, ${midX} ${C * 0.5}`,
          `C ${midX} ${C * 0.75}, ${x} ${C * 0.75}, ${x} ${C}`,
        ].join(' ');
      };

      const mainPath = getBezierPath(0);

      return (
        <g clipPath="url(#tileClip_1x1)">
          {/* Uniform Outer White Shoulder Borders (matches 3px edge lines on straight tiles) */}
          <path d={mainPath} stroke={ROAD_COLORS.whiteLine} strokeWidth={roadWidth + 3} fill="none" strokeLinecap="butt" />

          {/* Asphalt Road Body */}
          <path d={mainPath} stroke="url(#asphaltPattern)" strokeWidth={roadWidth - 3} fill="none" strokeLinecap="butt" />

          {/* Middle Line Markings */}
          {hasMiddleLine && (
            <>
              {middleLineType === 'dashed' && (
                <path d={mainPath} stroke={ROAD_COLORS.whiteLine} strokeWidth="3" strokeDasharray="16 16" fill="none" />
              )}
              {middleLineType === 'solid' && (
                <path d={mainPath} stroke={ROAD_COLORS.whiteLine} strokeWidth="3" fill="none" />
              )}
              {middleLineType === 'double_yellow' && (
                <>
                  <path d={getBezierPath(-3)} stroke={ROAD_COLORS.yellowLine} strokeWidth="2.5" fill="none" />
                  <path d={getBezierPath(3)} stroke={ROAD_COLORS.yellowLine} strokeWidth="2.5" fill="none" />
                </>
              )}
              {middleLineType === 'divided' && (
                <>
                  <path d={mainPath} stroke={ROAD_COLORS.yellowLine} strokeWidth="26" fill="none" strokeLinecap="butt" />
                  <path d={mainPath} stroke="url(#concreteCurb)" strokeWidth="22" fill="none" strokeLinecap="butt" />
                  <path d={mainPath} stroke={ROAD_COLORS.grass} strokeWidth="16" fill="none" strokeLinecap="butt" />
                </>
              )}
            </>
          )}

          {/* One Way Directional Arrows */}
          {laneMode === 'one_way' && (() => {
            const arrow1 = getBezierPointAndAngle(0.3, bezierOffset);
            const arrow2 = getBezierPointAndAngle(0.7, bezierOffset);
            return (
              <>
                {(!hasMiddleLine || middleLineType === 'none') && (
                  <path d={mainPath} stroke={ROAD_COLORS.whiteLine} strokeWidth="2" strokeDasharray="10 10" opacity="0.6" fill="none" />
                )}
                <g transform={`translate(${arrow1.x}, ${arrow1.y}) rotate(${arrow1.angleDeg})`}>
                  <path d="M -8 10 L 0 -10 L 8 10 M 0 -10 L 0 15" stroke={ROAD_COLORS.whiteLine} strokeWidth="3.5" fill="none" strokeLinecap="round" strokeLinejoin="round" />
                </g>
                <g transform={`translate(${arrow2.x}, ${arrow2.y}) rotate(${arrow2.angleDeg})`}>
                  <path d="M -8 10 L 0 -10 L 8 10 M 0 -10 L 0 15" stroke={ROAD_COLORS.whiteLine} strokeWidth="3.5" fill="none" strokeLinecap="round" strokeLinejoin="round" />
                </g>
              </>
            );
          })()}

          {/* Barricades */}
          {startBlocked && renderBarricade(0, roadWidth)}
          {endBlocked && renderBarricade(C - 14, roadWidth)}
        </g>
      );
    }

    // Standard Straight Segment
    const leftLine = HALF - halfWidth;
    const rightLine = HALF + halfWidth;

    return (
      <g clipPath="url(#tileClip_1x1)">

        {/* Asphalt */}
        <rect x={leftLine} y={0} width={roadWidth} height={C} fill="url(#asphaltPattern)" />

        {/* Outer White Edge Lines */}
        <line x1={leftLine} y1={0} x2={leftLine} y2={C} stroke={ROAD_COLORS.whiteLine} strokeWidth="3" />
        <line x1={rightLine} y1={0} x2={rightLine} y2={C} stroke={ROAD_COLORS.whiteLine} strokeWidth="3" />

        {/* Center Lines */}
        {hasMiddleLine && (
          <>
            {middleLineType === 'dashed' && (
              <line x1={HALF} y1={0} x2={HALF} y2={C} stroke={ROAD_COLORS.whiteLine} strokeWidth="3" strokeDasharray="16 16" />
            )}
            {middleLineType === 'solid' && (
              <line x1={HALF} y1={0} x2={HALF} y2={C} stroke={ROAD_COLORS.whiteLine} strokeWidth="3" />
            )}
            {middleLineType === 'double_yellow' && (
              <g>
                <line x1={HALF - 3} y1={0} x2={HALF - 3} y2={C} stroke={ROAD_COLORS.yellowLine} strokeWidth="2.5" />
                <line x1={HALF + 3} y1={0} x2={HALF + 3} y2={C} stroke={ROAD_COLORS.yellowLine} strokeWidth="2.5" />
              </g>
            )}
            {middleLineType === 'divided' && (
              <g>
                <rect x={HALF - 12} y={0} width={24} height={C} fill="url(#concreteCurb)" />
                <line x1={HALF - 12} y1={0} x2={HALF - 12} y2={C} stroke={ROAD_COLORS.yellowLine} strokeWidth="2" />
                <line x1={HALF + 12} y1={0} x2={HALF + 12} y2={C} stroke={ROAD_COLORS.yellowLine} strokeWidth="2" />
                <rect x={HALF - 8} y={0} width={16} height={C} fill={ROAD_COLORS.grass} />
              </g>
            )}
          </>
        )}

        {/* One-Way Arrow Overlay */}
        {laneMode === 'one_way' && (
          <g>
            {(!hasMiddleLine || middleLineType === 'none') && (
              <line x1={HALF} y1={0} x2={HALF} y2={C} stroke={ROAD_COLORS.whiteLine} strokeWidth="2" strokeDasharray="10 10" opacity="0.6" />
            )}
            <path d={`M ${HALF - 8} 50 L ${HALF} 30 L ${HALF + 8} 50 M ${HALF} 30 L ${HALF} 65`} stroke={ROAD_COLORS.whiteLine} strokeWidth="3.5" fill="none" strokeLinecap="round" strokeLinejoin="round" />
            <path d={`M ${HALF - 8} 130 L ${HALF} 110 L ${HALF + 8} 130 M ${HALF} 110 L ${HALF} 145`} stroke={ROAD_COLORS.whiteLine} strokeWidth="3.5" fill="none" strokeLinecap="round" strokeLinejoin="round" />
          </g>
        )}

        {/* Dead End Barricades */}
        {startBlocked && renderBarricade(0, roadWidth)}
        {endBlocked && renderBarricade(C - 14, roadWidth)}
      </g>
    );
  };

  if (typeId === 'straight' || typeId.startsWith('straight')) {
    return renderStraightRoad();
  }


  switch (typeId) {
    // --- CURVES ---
    case 'curve_standard': {
      const getPathD = (off: number) => {
        const r = HALF + off;
        return `M ${C - r} 0 A ${r} ${r} 0 0 0 ${C} ${r}`;
      };

      return (
        <g clipPath="url(#tileClip_1x1)">

          {/* Asphalt Road Surface */}
          <path d={getPathD(0)} stroke="url(#asphaltPattern)" strokeWidth={roadWidth} fill="none" strokeLinecap="square" />

          {/* Outer & Inner White Shoulder Lines */}
          <path d={getPathD(halfWidth)} stroke={ROAD_COLORS.whiteLine} strokeWidth="3" fill="none" />
          <path d={getPathD(-halfWidth)} stroke={ROAD_COLORS.whiteLine} strokeWidth="3" fill="none" />

          {/* Middle Line Markings */}
          {hasMiddleLine && (
            <>
              {middleLineType === 'dashed' && (
                <path d={getPathD(0)} stroke={ROAD_COLORS.whiteLine} strokeWidth="3" strokeDasharray="16 16" fill="none" />
              )}
              {middleLineType === 'solid' && (
                <path d={getPathD(0)} stroke={ROAD_COLORS.whiteLine} strokeWidth="3" fill="none" />
              )}
              {middleLineType === 'double_yellow' && (
                <>
                  <path d={getPathD(-3)} stroke={ROAD_COLORS.yellowLine} strokeWidth="2.5" fill="none" />
                  <path d={getPathD(3)} stroke={ROAD_COLORS.yellowLine} strokeWidth="2.5" fill="none" />
                </>
              )}
              {middleLineType === 'divided' && (
                <>
                  <path d={getPathD(0)} stroke="url(#concreteCurb)" strokeWidth="24" fill="none" />
                  <path d={getPathD(-12)} stroke={ROAD_COLORS.yellowLine} strokeWidth="2" fill="none" />
                  <path d={getPathD(12)} stroke={ROAD_COLORS.yellowLine} strokeWidth="2" fill="none" />
                  <path d={getPathD(0)} stroke={ROAD_COLORS.grass} strokeWidth="16" fill="none" />
                </>
              )}
            </>
          )}

          {/* One-Way Directional Arrows */}
          {laneMode === 'one_way' && (() => {
            const rad210 = (210 * Math.PI) / 180;
            const rad240 = (240 * Math.PI) / 180;
            const x1 = 160 + 80 * Math.cos(rad210);
            const y1 = -80 * Math.sin(rad210);
            const x2 = 160 + 80 * Math.cos(rad240);
            const y2 = -80 * Math.sin(rad240);

            return (
              <>
                {(!hasMiddleLine || middleLineType === 'none') && (
                  <path d={getPathD(0)} stroke={ROAD_COLORS.whiteLine} strokeWidth="2" strokeDasharray="12 12" opacity="0.6" fill="none" />
                )}
                <g transform={`translate(${x1}, ${y1}) rotate(120)`}>
                  <path d="M -8 10 L 0 -10 L 8 10 M 0 -10 L 0 15" stroke={ROAD_COLORS.whiteLine} strokeWidth="3.5" fill="none" strokeLinecap="round" strokeLinejoin="round" />
                </g>
                <g transform={`translate(${x2}, ${y2}) rotate(150)`}>
                  <path d="M -8 10 L 0 -10 L 8 10 M 0 -10 L 0 15" stroke={ROAD_COLORS.whiteLine} strokeWidth="3.5" fill="none" strokeLinecap="round" strokeLinejoin="round" />
                </g>
              </>
            );
          })()}

          {/* North Port (x=80, y=0) & East Port (x=160, y=80) Barricades */}
          {startBlocked && renderPortBarricade('N', roadWidth)}
          {endBlocked && renderPortBarricade('E', roadWidth)}
        </g>
      );
    }

    // --- JUNCTIONS ---
    case 'junction_t': {
      const leftLine = HALF - halfWidth;
      const rightLine = HALF + halfWidth;
      const topLine = HALF - halfWidth;
      const bottomLine = HALF + halfWidth;
      const cornerR = 20;

      // Asphalt Path covering N, S, E arms and NE/SE corner fillets
      const asphaltD = `
        M ${leftLine} 0
        L ${leftLine} ${C}
        L ${rightLine} ${C}
        L ${rightLine} ${bottomLine + cornerR}
        A ${cornerR} ${cornerR} 0 0 1 ${rightLine + cornerR} ${bottomLine}
        L ${C} ${bottomLine}
        L ${C} ${topLine}
        L ${rightLine + cornerR} ${topLine}
        A ${cornerR} ${cornerR} 0 0 1 ${rightLine} ${topLine - cornerR}
        L ${rightLine} 0
        Z
      `;

      return (
        <g clipPath="url(#tileClip_1x1)">

          {/* Asphalt Body */}
          <path d={asphaltD} fill="url(#asphaltPattern)" />

          {/* Outer White Shoulder Lines */}
          <line x1={leftLine} y1={0} x2={leftLine} y2={C} stroke={ROAD_COLORS.whiteLine} strokeWidth="3" />
          <path
            d={`M ${rightLine} 0 L ${rightLine} ${topLine - cornerR} A ${cornerR} ${cornerR} 0 0 0 ${rightLine + cornerR} ${topLine} L ${C} ${topLine}`}
            stroke={ROAD_COLORS.whiteLine}
            strokeWidth="3"
            fill="none"
          />
          <path
            d={`M ${C} ${bottomLine} L ${rightLine + cornerR} ${bottomLine} A ${cornerR} ${cornerR} 0 0 0 ${rightLine} ${bottomLine + cornerR} L ${rightLine} ${C}`}
            stroke={ROAD_COLORS.whiteLine}
            strokeWidth="3"
            fill="none"
          />

          {/* Center Lines */}
          {hasMiddleLine && (
            <>
              {middleLineType === 'dashed' && (
                <>
                  <line x1={HALF} y1={0} x2={HALF} y2={C} stroke={ROAD_COLORS.whiteLine} strokeWidth="3" strokeDasharray="10 10" />
                  <line x1={HALF} y1={HALF} x2={C} y2={HALF} stroke={ROAD_COLORS.whiteLine} strokeWidth="3" strokeDasharray="10 10" />
                </>
              )}
              {middleLineType === 'solid' && (
                <>
                  <line x1={HALF} y1={0} x2={HALF} y2={C} stroke={ROAD_COLORS.whiteLine} strokeWidth="3" />
                  <line x1={HALF} y1={HALF} x2={C} y2={HALF} stroke={ROAD_COLORS.whiteLine} strokeWidth="3" />
                </>
              )}
              {middleLineType === 'double_yellow' && (
                <>
                  <line x1={HALF - 3} y1={0} x2={HALF - 3} y2={C} stroke={ROAD_COLORS.yellowLine} strokeWidth="2.5" />
                  <line x1={HALF + 3} y1={0} x2={HALF + 3} y2={C} stroke={ROAD_COLORS.yellowLine} strokeWidth="2.5" />
                  <line x1={HALF + 3} y1={HALF} x2={C} y2={HALF} stroke={ROAD_COLORS.yellowLine} strokeWidth="2.5" />
                </>
              )}
              {middleLineType === 'divided' && (
                <>
                  <rect x={HALF - 12} y={0} width={24} height={topLine} fill="url(#concreteCurb)" />
                  <rect x={HALF - 8} y={0} width={16} height={topLine} fill={ROAD_COLORS.grass} />
                  <rect x={HALF - 12} y={bottomLine} width={24} height={C - bottomLine} fill="url(#concreteCurb)" />
                  <rect x={HALF - 8} y={bottomLine} width={16} height={C - bottomLine} fill={ROAD_COLORS.grass} />
                  <rect x={rightLine} y={HALF - 12} width={C - rightLine} height={24} fill="url(#concreteCurb)" />
                  <rect x={rightLine} y={HALF - 8} width={C - rightLine} height={16} fill={ROAD_COLORS.grass} />
                </>
              )}
            </>
          )}

          {/* One-Way Directional Arrows */}
          {laneMode === 'one_way' && (
            <>
              {(!hasMiddleLine || middleLineType === 'none') && (
                <path d={`M ${HALF} 0 L ${HALF} ${C} M ${HALF} ${HALF} L ${C} ${HALF}`} stroke={ROAD_COLORS.whiteLine} strokeWidth="2" strokeDasharray="10 10" opacity="0.6" />
              )}
              <g transform="translate(80, 40) rotate(180)">
                <path d="M -8 10 L 0 -10 L 8 10 M 0 -10 L 0 15" stroke={ROAD_COLORS.whiteLine} strokeWidth="3.5" fill="none" strokeLinecap="round" strokeLinejoin="round" />
              </g>
              <g transform="translate(120, 80) rotate(90)">
                <path d="M -8 10 L 0 -10 L 8 10 M 0 -10 L 0 15" stroke={ROAD_COLORS.whiteLine} strokeWidth="3.5" fill="none" strokeLinecap="round" strokeLinejoin="round" />
              </g>
            </>
          )}

          {/* Barricades */}
          {startBlocked && renderPortBarricade('N', roadWidth)}
          {endBlocked && renderPortBarricade('E', roadWidth)}
          {port3Blocked && renderPortBarricade('S', roadWidth)}
        </g>
      );
    }

    case 'junction_four_way': {
      const leftLine = HALF - halfWidth;
      const rightLine = HALF + halfWidth;
      const topLine = HALF - halfWidth;
      const bottomLine = HALF + halfWidth;
      const cornerR = 20;

      // Asphalt Path connecting N, S, E, W arms with 4 corner fillets
      const asphaltD = `
        M 0 ${topLine}
        L ${leftLine - cornerR} ${topLine}
        A ${cornerR} ${cornerR} 0 0 0 ${leftLine} ${topLine - cornerR}
        L ${leftLine} 0
        L ${rightLine} 0
        L ${rightLine} ${topLine - cornerR}
        A ${cornerR} ${cornerR} 0 0 0 ${rightLine + cornerR} ${topLine}
        L ${C} ${topLine}
        L ${C} ${bottomLine}
        L ${rightLine + cornerR} ${bottomLine}
        A ${cornerR} ${cornerR} 0 0 0 ${rightLine} ${bottomLine + cornerR}
        L ${rightLine} ${C}
        L ${leftLine} ${C}
        L ${leftLine} ${bottomLine + cornerR}
        A ${cornerR} ${cornerR} 0 0 0 ${leftLine - cornerR} ${bottomLine}
        L 0 ${bottomLine}
        Z
      `;

      return (
        <g clipPath="url(#tileClip_1x1)">

          {/* Asphalt Body */}
          <path d={asphaltD} fill="url(#asphaltPattern)" />

          {/* Outer White Shoulder Lines */}
          <path
            d={`M 0 ${topLine} L ${leftLine - cornerR} ${topLine} A ${cornerR} ${cornerR} 0 0 0 ${leftLine} ${topLine - cornerR} L ${leftLine} 0`}
            stroke={ROAD_COLORS.whiteLine}
            strokeWidth="3"
            fill="none"
          />
          <path
            d={`M ${rightLine} 0 L ${rightLine} ${topLine - cornerR} A ${cornerR} ${cornerR} 0 0 0 ${rightLine + cornerR} ${topLine} L ${C} ${topLine}`}
            stroke={ROAD_COLORS.whiteLine}
            strokeWidth="3"
            fill="none"
          />
          <path
            d={`M ${C} ${bottomLine} L ${rightLine + cornerR} ${bottomLine} A ${cornerR} ${cornerR} 0 0 0 ${rightLine} ${bottomLine + cornerR} L ${rightLine} ${C}`}
            stroke={ROAD_COLORS.whiteLine}
            strokeWidth="3"
            fill="none"
          />
          <path
            d={`M ${leftLine} ${C} L ${leftLine} ${bottomLine + cornerR} A ${cornerR} ${cornerR} 0 0 0 ${leftLine - cornerR} ${bottomLine} L 0 ${bottomLine}`}
            stroke={ROAD_COLORS.whiteLine}
            strokeWidth="3"
            fill="none"
          />


          {/* Middle Line Markings */}
          {hasMiddleLine && (
            <>
              {middleLineType === 'dashed' && (
                <>
                  <line x1={HALF} y1={0} x2={HALF} y2={C} stroke={ROAD_COLORS.whiteLine} strokeWidth="3" strokeDasharray="10 10" />
                  <line x1={0} y1={HALF} x2={C} y2={HALF} stroke={ROAD_COLORS.whiteLine} strokeWidth="3" strokeDasharray="10 10" />
                </>
              )}
              {middleLineType === 'solid' && (
                <>
                  <line x1={HALF} y1={0} x2={HALF} y2={C} stroke={ROAD_COLORS.whiteLine} strokeWidth="3" />
                  <line x1={0} y1={HALF} x2={C} y2={HALF} stroke={ROAD_COLORS.whiteLine} strokeWidth="3" />
                </>
              )}
              {middleLineType === 'double_yellow' && (
                <>
                  <line x1={HALF - 3} y1={0} x2={HALF - 3} y2={C} stroke={ROAD_COLORS.yellowLine} strokeWidth="2.5" />
                  <line x1={HALF + 3} y1={0} x2={HALF + 3} y2={C} stroke={ROAD_COLORS.yellowLine} strokeWidth="2.5" />
                  <line x1={0} y1={HALF - 3} x2={C} y2={HALF - 3} stroke={ROAD_COLORS.yellowLine} strokeWidth="2.5" />
                  <line x1={0} y1={HALF + 3} x2={C} y2={HALF + 3} stroke={ROAD_COLORS.yellowLine} strokeWidth="2.5" />
                </>
              )}
              {middleLineType === 'divided' && (
                <>
                  <rect x={HALF - 12} y={0} width={24} height={topLine} fill="url(#concreteCurb)" />
                  <rect x={HALF - 8} y={0} width={16} height={topLine} fill={ROAD_COLORS.grass} />
                  <rect x={HALF - 12} y={bottomLine} width={24} height={C - bottomLine} fill="url(#concreteCurb)" />
                  <rect x={HALF - 8} y={bottomLine} width={16} height={C - bottomLine} fill={ROAD_COLORS.grass} />
                  <rect x={0} y={HALF - 12} width={leftLine} height={24} fill="url(#concreteCurb)" />
                  <rect x={0} y={HALF - 8} width={leftLine} height={16} fill={ROAD_COLORS.grass} />
                  <rect x={rightLine} y={HALF - 12} width={C - rightLine} height={24} fill="url(#concreteCurb)" />
                  <rect x={rightLine} y={HALF - 8} width={C - rightLine} height={16} fill={ROAD_COLORS.grass} />
                </>
              )}
            </>
          )}

          {/* One-Way Directional Arrows */}
          {laneMode === 'one_way' && (
            <>
              {(!hasMiddleLine || middleLineType === 'none') && (
                <>
                  <line x1={HALF} y1={0} x2={HALF} y2={C} stroke={ROAD_COLORS.whiteLine} strokeWidth="2" strokeDasharray="10 10" opacity="0.6" />
                  <line x1={0} y1={HALF} x2={C} y2={HALF} stroke={ROAD_COLORS.whiteLine} strokeWidth="2" strokeDasharray="10 10" opacity="0.6" />
                </>
              )}
              <g transform="translate(80, 35) rotate(180)">
                <path d="M -8 10 L 0 -10 L 8 10 M 0 -10 L 0 15" stroke={ROAD_COLORS.whiteLine} strokeWidth="3.5" fill="none" strokeLinecap="round" strokeLinejoin="round" />
              </g>
              <g transform="translate(125, 80) rotate(90)">
                <path d="M -8 10 L 0 -10 L 8 10 M 0 -10 L 0 15" stroke={ROAD_COLORS.whiteLine} strokeWidth="3.5" fill="none" strokeLinecap="round" strokeLinejoin="round" />
              </g>
            </>
          )}

          {/* Barricades */}
          {startBlocked && renderPortBarricade('N', roadWidth)}
          {endBlocked && renderPortBarricade('E', roadWidth)}
          {port3Blocked && renderPortBarricade('S', roadWidth)}
          {port4Blocked && renderPortBarricade('W', roadWidth)}
        </g>
      );
    }


    // --- ROUNDABOUTS ---
    case 'roundabout_standard': {
      const C3 = C * 3; // 480
      const center = C * 1.5; // 240
      const rOuter = 185;
      const rInnerIslandCurb = 100;
      const rInnerIslandGrass = 88;
      const rRingLane = 142.5;

      const legStart = center - halfWidth;
      const legEnd = center + halfWidth;

      return (
        <g clipPath="url(#tileClip_3x3)">

          {/* Central Asphalt Ring */}
          <circle cx={center} cy={center} r={rOuter} fill="url(#asphaltPattern)" />

          {/* 4 Straight Entry Legs into Ring */}
          <rect x={legStart} y={0} width={roadWidth} height={center - rOuter + 8} fill="url(#asphaltPattern)" />
          <rect x={center + rOuter - 8} y={legStart} width={center - rOuter + 8} height={roadWidth} fill="url(#asphaltPattern)" />
          <rect x={legStart} y={center + rOuter - 8} width={roadWidth} height={center - rOuter + 8} fill="url(#asphaltPattern)" />
          <rect x={0} y={legStart} width={center - rOuter + 8} height={roadWidth} fill="url(#asphaltPattern)" />

          {/* 8 Flared Asphalt Corner Wedges */}
          <path d={`M ${legStart} ${center - rOuter + 8} L ${legStart - 20} ${center - rOuter + 8} A 25 25 0 0 0 ${legStart} ${center - rOuter - 12} Z`} fill="url(#asphaltPattern)" />
          <path d={`M ${legEnd} ${center - rOuter + 8} L ${legEnd + 20} ${center - rOuter + 8} A 25 25 0 0 1 ${legEnd} ${center - rOuter - 12} Z`} fill="url(#asphaltPattern)" />
          <path d={`M ${center + rOuter - 8} ${legStart} L ${center + rOuter - 8} ${legStart - 20} A 25 25 0 0 1 ${center + rOuter + 12} ${legStart} Z`} fill="url(#asphaltPattern)" />
          <path d={`M ${center + rOuter - 8} ${legEnd} L ${center + rOuter - 8} ${legEnd + 20} A 25 25 0 0 0 ${center + rOuter + 12} ${legEnd} Z`} fill="url(#asphaltPattern)" />
          <path d={`M ${legEnd} ${center + rOuter - 8} L ${legEnd + 20} ${center + rOuter - 8} A 25 25 0 0 0 ${legEnd} ${center + rOuter + 12} Z`} fill="url(#asphaltPattern)" />
          <path d={`M ${legStart} ${center + rOuter - 8} L ${legStart - 20} ${center + rOuter - 8} A 25 25 0 0 1 ${legStart} ${center + rOuter + 12} Z`} fill="url(#asphaltPattern)" />
          <path d={`M ${center - rOuter + 8} ${legEnd} L ${center - rOuter + 8} ${legEnd + 20} A 25 25 0 0 1 ${center - rOuter - 12} ${legEnd} Z`} fill="url(#asphaltPattern)" />
          <path d={`M ${center - rOuter + 8} ${legStart} L ${center - rOuter + 8} ${legStart - 20} A 25 25 0 0 0 ${center - rOuter - 12} ${legStart} Z`} fill="url(#asphaltPattern)" />


          {/* Outer Shoulder White Lines */}
          <line x1={legStart} y1={0} x2={legStart} y2={center - rOuter} stroke={ROAD_COLORS.whiteLine} strokeWidth="3" />
          <line x1={legEnd} y1={0} x2={legEnd} y2={center - rOuter} stroke={ROAD_COLORS.whiteLine} strokeWidth="3" />
          <line x1={C3} y1={legStart} x2={center + rOuter} y2={legStart} stroke={ROAD_COLORS.whiteLine} strokeWidth="3" />
          <line x1={C3} y1={legEnd} x2={center + rOuter} y2={legEnd} stroke={ROAD_COLORS.whiteLine} strokeWidth="3" />
          <line x1={legStart} y1={C3} x2={legStart} y2={center + rOuter} stroke={ROAD_COLORS.whiteLine} strokeWidth="3" />
          <line x1={legEnd} y1={C3} x2={legEnd} y2={center + rOuter} stroke={ROAD_COLORS.whiteLine} strokeWidth="3" />
          <line x1={0} y1={legStart} x2={center - rOuter} y2={legStart} stroke={ROAD_COLORS.whiteLine} strokeWidth="3" />
          <line x1={0} y1={legEnd} x2={center - rOuter} y2={legEnd} stroke={ROAD_COLORS.whiteLine} strokeWidth="3" />

          {/* Outer Ring Sector Edge Arcs */}
          <path d={`M ${legEnd} ${center - rOuter} A ${rOuter} ${rOuter} 0 0 1 ${center + rOuter} ${legStart}`} stroke={ROAD_COLORS.whiteLine} strokeWidth="3" fill="none" />
          <path d={`M ${center + rOuter} ${legEnd} A ${rOuter} ${rOuter} 0 0 1 ${legEnd} ${center + rOuter}`} stroke={ROAD_COLORS.whiteLine} strokeWidth="3" fill="none" />
          <path d={`M ${legStart} ${center + rOuter} A ${rOuter} ${rOuter} 0 0 1 ${center - rOuter} ${legEnd}`} stroke={ROAD_COLORS.whiteLine} strokeWidth="3" fill="none" />
          <path d={`M ${center - rOuter} ${legStart} A ${rOuter} ${rOuter} 0 0 1 ${legStart} ${center - rOuter}`} stroke={ROAD_COLORS.whiteLine} strokeWidth="3" fill="none" />

          {/* Central Island (Concrete Curb + Grass Center) */}
          <circle cx={center} cy={center} r={rInnerIslandCurb} fill="url(#concreteCurb)" />
          <circle cx={center} cy={center} r={rInnerIslandCurb} stroke={ROAD_COLORS.curbBorder} strokeWidth="1.5" fill="none" />
          <circle cx={center} cy={center} r={rInnerIslandGrass} fill={ROAD_COLORS.grass} />
          <circle cx={center} cy={center} r={rInnerIslandGrass} stroke="#15803d" strokeWidth="1.5" fill="none" />

          {/* Entry Leg Center Lines */}
          {hasMiddleLine && (
            <>
              {middleLineType === 'dashed' && (
                <>
                  <line x1={center} y1={0} x2={center} y2={center - rOuter} stroke={ROAD_COLORS.whiteLine} strokeWidth="3" strokeDasharray="12 12" />
                  <line x1={C3} y1={center} x2={center + rOuter} y2={center} stroke={ROAD_COLORS.whiteLine} strokeWidth="3" strokeDasharray="12 12" />
                  <line x1={center} y1={C3} x2={center} y2={center + rOuter} stroke={ROAD_COLORS.whiteLine} strokeWidth="3" strokeDasharray="12 12" />
                  <line x1={0} y1={center} x2={center - rOuter} y2={center} stroke={ROAD_COLORS.whiteLine} strokeWidth="3" strokeDasharray="12 12" />
                </>
              )}
              {middleLineType === 'solid' && (
                <>
                  <line x1={center} y1={0} x2={center} y2={center - rOuter} stroke={ROAD_COLORS.whiteLine} strokeWidth="3" />
                  <line x1={C3} y1={center} x2={center + rOuter} y2={center} stroke={ROAD_COLORS.whiteLine} strokeWidth="3" />
                  <line x1={center} y1={C3} x2={center} y2={center + rOuter} stroke={ROAD_COLORS.whiteLine} strokeWidth="3" />
                  <line x1={0} y1={center} x2={center - rOuter} y2={center} stroke={ROAD_COLORS.whiteLine} strokeWidth="3" />
                </>
              )}
              {middleLineType === 'double_yellow' && (
                <>
                  <line x1={center - 3} y1={0} x2={center - 3} y2={center - rOuter} stroke={ROAD_COLORS.yellowLine} strokeWidth="2.5" />
                  <line x1={center + 3} y1={0} x2={center + 3} y2={center - rOuter} stroke={ROAD_COLORS.yellowLine} strokeWidth="2.5" />
                  <line x1={C3} y1={center - 3} x2={center + rOuter} y2={center - 3} stroke={ROAD_COLORS.yellowLine} strokeWidth="2.5" />
                  <line x1={C3} y1={center + 3} x2={center + rOuter} y2={center + 3} stroke={ROAD_COLORS.yellowLine} strokeWidth="2.5" />
                  <line x1={center - 3} y1={C3} x2={center - 3} y2={center + rOuter} stroke={ROAD_COLORS.yellowLine} strokeWidth="2.5" />
                  <line x1={center + 3} y1={C3} x2={center + 3} y2={center + rOuter} stroke={ROAD_COLORS.yellowLine} strokeWidth="2.5" />
                  <line x1={0} y1={center - 3} x2={center - rOuter} y2={center - 3} stroke={ROAD_COLORS.yellowLine} strokeWidth="2.5" />
                  <line x1={0} y1={center + 3} x2={center - rOuter} y2={center + 3} stroke={ROAD_COLORS.yellowLine} strokeWidth="2.5" />
                </>
              )}
              {middleLineType === 'divided' && (
                <>
                  <rect x={center - 10} y={0} width={20} height={center - rOuter} fill="url(#concreteCurb)" />
                  <rect x={center - 6} y={0} width={12} height={center - rOuter} fill={ROAD_COLORS.grass} />
                  <rect x={center + rOuter} y={center - 10} width={center - rOuter} height={20} fill="url(#concreteCurb)" />
                  <rect x={center + rOuter} y={center - 6} width={center - rOuter} height={12} fill={ROAD_COLORS.grass} />
                  <rect x={center - 10} y={center + rOuter} width={20} height={center - rOuter} fill="url(#concreteCurb)" />
                  <rect x={center - 6} y={center + rOuter} width={12} height={center - rOuter} fill={ROAD_COLORS.grass} />
                  <rect x={0} y={center - 10} width={center - rOuter} height={20} fill="url(#concreteCurb)" />
                  <rect x={0} y={center - 6} width={center - rOuter} height={12} fill={ROAD_COLORS.grass} />
                </>
              )}
            </>
          )}

          {/* Transverse Yield Lines at Entry Points */}
          <line x1={center} y1={center - rOuter} x2={legEnd} y2={center - rOuter} stroke={ROAD_COLORS.whiteLine} strokeWidth="3" strokeDasharray="6 6" />
          <line x1={center + rOuter} y1={center} x2={center + rOuter} y2={legEnd} stroke={ROAD_COLORS.whiteLine} strokeWidth="3" strokeDasharray="6 6" />
          <line x1={legStart} y1={center + rOuter} x2={center} y2={center + rOuter} stroke={ROAD_COLORS.whiteLine} strokeWidth="3" strokeDasharray="6 6" />
          <line x1={center - rOuter} y1={legStart} x2={center - rOuter} y2={center} stroke={ROAD_COLORS.whiteLine} strokeWidth="3" strokeDasharray="6 6" />

          {/* Circulating Ring Lane Markings */}
          {hasMiddleLine && (
            <>
              {middleLineType === 'dashed' && (
                <circle cx={center} cy={center} r={rRingLane} stroke={ROAD_COLORS.whiteLine} strokeWidth="3" strokeDasharray="14 14" fill="none" />
              )}
              {middleLineType === 'solid' && (
                <circle cx={center} cy={center} r={rRingLane} stroke={ROAD_COLORS.whiteLine} strokeWidth="3" fill="none" />
              )}
              {middleLineType === 'double_yellow' && (
                <>
                  <circle cx={center} cy={center} r={rRingLane - 3} stroke={ROAD_COLORS.yellowLine} strokeWidth="2.5" fill="none" />
                  <circle cx={center} cy={center} r={rRingLane + 3} stroke={ROAD_COLORS.yellowLine} strokeWidth="2.5" fill="none" />
                </>
              )}
              {middleLineType === 'divided' && (
                <>
                  <circle cx={center} cy={center} r={rRingLane} stroke="url(#concreteCurb)" strokeWidth="14" fill="none" />
                  <circle cx={center} cy={center} r={rRingLane} stroke={ROAD_COLORS.grass} strokeWidth="8" fill="none" />
                  <circle cx={center} cy={center} r={rRingLane - 8} stroke={ROAD_COLORS.yellowLine} strokeWidth="2" fill="none" />
                  <circle cx={center} cy={center} r={rRingLane + 8} stroke={ROAD_COLORS.yellowLine} strokeWidth="2" fill="none" />
                </>
              )}
            </>
          )}

          {/* Counter-Clockwise Circulating Flow Arrows */}
          <g transform={`translate(${center + 101}, ${center - 101}) rotate(-45)`}>
            <path d="M -7 8 L 0 -8 L 7 8 M 0 -8 L 0 12" stroke={ROAD_COLORS.whiteLine} strokeWidth="3" fill="none" strokeLinecap="round" strokeLinejoin="round" opacity="0.85" />
          </g>
          <g transform={`translate(${center - 101}, ${center - 101}) rotate(-135)`}>
            <path d="M -7 8 L 0 -8 L 7 8 M 0 -8 L 0 12" stroke={ROAD_COLORS.whiteLine} strokeWidth="3" fill="none" strokeLinecap="round" strokeLinejoin="round" opacity="0.85" />
          </g>
          <g transform={`translate(${center - 101}, ${center + 101}) rotate(135)`}>
            <path d="M -7 8 L 0 -8 L 7 8 M 0 -8 L 0 12" stroke={ROAD_COLORS.whiteLine} strokeWidth="3" fill="none" strokeLinecap="round" strokeLinejoin="round" opacity="0.85" />
          </g>
          <g transform={`translate(${center + 101}, ${center + 101}) rotate(45)`}>
            <path d="M -7 8 L 0 -8 L 7 8 M 0 -8 L 0 12" stroke={ROAD_COLORS.whiteLine} strokeWidth="3" fill="none" strokeLinecap="round" strokeLinejoin="round" opacity="0.85" />
          </g>

          {/* Port Barricades */}
          {startBlocked && renderBarricadePos(center, 0, 0, roadWidth)}
          {endBlocked && renderBarricadePos(C3, center, 90, roadWidth)}
          {port3Blocked && renderBarricadePos(center, C3, 180, roadWidth)}
          {port4Blocked && renderBarricadePos(0, center, 270, roadWidth)}
        </g>
      );
    }

    // --- PARKING ---
    case 'parking_bay': {
      const apronLeft = HALF - halfWidth;
      const apronRight = HALF + halfWidth;
      return (
        <g clipPath="url(#tileClip_1x1)">
          {/* Parking Lot Asphalt Base */}
          <rect x="10" y="10" width={C - 20} height={C - 24} rx="8" fill="url(#asphaltPattern)" />
          {/* South Entry Road Apron */}
          <rect x={apronLeft} y={C - 26} width={roadWidth} height={26} fill="url(#asphaltPattern)" />

          {/* Perimeter White Border */}
          <path
            d={`M ${apronLeft} ${C} L ${apronLeft} ${C - 14} L 18 ${C - 14} Q 10 ${C - 14} 10 ${C - 22} L 10 18 Q 10 10 18 10 L ${C - 18} 10 Q ${C - 10} 10 ${C - 10} 18 L ${C - 10} ${C - 22} Q ${C - 10} ${C - 14} ${C - 18} ${C - 14} L ${apronRight} ${C - 14} L ${apronRight} ${C}`}
            fill="none"
            stroke={ROAD_COLORS.whiteLine}
            strokeWidth="3"
          />

          {/* Three Top Parking Stall Lines */}
          <line x1="20" y1="16" x2={C - 20} y2="16" stroke={ROAD_COLORS.whiteLine} strokeWidth="2.5" opacity="0.85" />
          <line x1="20" y1="16" x2="20" y2="72" stroke={ROAD_COLORS.whiteLine} strokeWidth="2.5" opacity="0.85" />
          <line x1="60" y1="16" x2="60" y2="72" stroke={ROAD_COLORS.whiteLine} strokeWidth="2.5" opacity="0.85" />
          <line x1="100" y1="16" x2="100" y2="72" stroke={ROAD_COLORS.whiteLine} strokeWidth="2.5" opacity="0.85" />
          <line x1="140" y1="16" x2="140" y2="72" stroke={ROAD_COLORS.whiteLine} strokeWidth="2.5" opacity="0.85" />

          {/* Subtle Parking Bay Marker */}
          <text
            x={HALF}
            y="118"
            textAnchor="middle"
            fill={ROAD_COLORS.whiteLine}
            opacity="0.32"
            fontSize="28"
            fontWeight="700"
            fontFamily="sans-serif"
          >
            P
          </text>

          {/* Optional Entry Barricade */}
          {startBlocked && renderPortBarricade('S', roadWidth)}
        </g>
      );
    }

    default:
      return renderStraightRoad();
  }
};
