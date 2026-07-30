import React from 'react';
import { ROAD_COLORS } from '../utils/constants';

export const SVGDefs: React.FC = () => {
  return (
    <defs id="road-svg-defs">
      {/* Asphalt noise texture pattern */}
      <pattern
        id="asphaltPattern"
        width="32"
        height="32"
        patternUnits="userSpaceOnUse"
      >
        <rect width="32" height="32" fill={ROAD_COLORS.asphalt} />
        {/* Subtle noise grains */}
        <circle cx="4" cy="4" r="0.8" fill="#18191c" opacity="0.6" />
        <circle cx="12" cy="8" r="1.1" fill="#383c44" opacity="0.4" />
        <circle cx="20" cy="3" r="0.7" fill="#141517" opacity="0.7" />
        <circle cx="28" cy="10" r="1.0" fill="#3a3e46" opacity="0.5" />
        <circle cx="8" cy="18" r="0.9" fill="#18191c" opacity="0.6" />
        <circle cx="16" cy="24" r="1.2" fill="#363a42" opacity="0.4" />
        <circle cx="24" cy="19" r="0.8" fill="#141518" opacity="0.6" />
        <circle cx="30" cy="28" r="1.0" fill="#3a3e46" opacity="0.5" />
        <circle cx="2" cy="28" r="0.7" fill="#161719" opacity="0.7" />
        <circle cx="14" cy="14" r="0.8" fill="#1c1e22" opacity="0.5" />
        <circle cx="26" cy="14" r="1.1" fill="#32353c" opacity="0.4" />
      </pattern>

      {/* Dirt texture pattern */}
      <pattern
        id="dirtPattern"
        width="32"
        height="32"
        patternUnits="userSpaceOnUse"
      >
        <rect width="32" height="32" fill={ROAD_COLORS.dirt} />
        <circle cx="6" cy="6" r="1.5" fill={ROAD_COLORS.dirtDark} opacity="0.6" />
        <circle cx="22" cy="10" r="2.0" fill="#8c6d4a" opacity="0.4" />
        <circle cx="12" cy="22" r="1.2" fill={ROAD_COLORS.dirtDark} opacity="0.7" />
        <circle cx="26" cy="26" r="1.8" fill="#503a22" opacity="0.5" />
      </pattern>

      {/* Concrete curb pattern */}
      <pattern
        id="concreteCurb"
        width="16"
        height="16"
        patternUnits="userSpaceOnUse"
      >
        <rect width="16" height="16" fill={ROAD_COLORS.concrete} />
        <line x1="0" y1="16" x2="16" y2="16" stroke={ROAD_COLORS.concreteDark} strokeWidth="1" />
      </pattern>

      {/* Red-White Rumble strip pattern */}
      <pattern
        id="rumbleStrip"
        width="12"
        height="12"
        patternUnits="userSpaceOnUse"
      >
        <rect width="6" height="12" fill="#ef4444" />
        <rect x="6" width="6" height="12" fill="#ffffff" />
      </pattern>

      <pattern id="hazardStripe" width="16" height="16" patternUnits="userSpaceOnUse" patternTransform="rotate(35)">
        <rect width="8" height="16" fill="#ffffff" />
        <rect x="8" width="8" height="16" fill="#ef4444" />
      </pattern>

      {/* Drop shadow for overpasses / bridges */}
      <filter id="bridgeShadow" x="-20%" y="-20%" width="140%" height="140%">
        <feGaussianBlur in="SourceAlpha" stdDeviation="6" />
        <feOffset dx="4" dy="8" result="offsetblur" />
        <feComponentTransfer>
          <feFuncA type="linear" slope="0.5" />
        </feComponentTransfer>
        <feMerge>
          <feMergeNode />
          <feMergeNode in="SourceGraphic" />
        </feMerge>
      </filter>

      {/* Soft glow for selected tiles */}
      <filter id="selectGlow" x="-20%" y="-20%" width="140%" height="140%">
        <feGaussianBlur in="SourceAlpha" stdDeviation="4" />
        <feOffset dx="0" dy="0" result="offsetblur" />
        <feFlood floodColor="#38bdf8" floodOpacity="0.8" />
        <feComposite in2="offsetblur" operator="in" />
        <feMerge>
          <feMergeNode />
          <feMergeNode in="SourceGraphic" />
        </feMerge>
      </filter>

      {/* Tunnel Entrance Shadow Gradient */}
      <linearGradient id="tunnelFade" x1="0%" y1="0%" x2="0%" y2="100%">
        <stop offset="0%" stopColor="#000000" stopOpacity="0.95" />
        <stop offset="50%" stopColor="#181a20" stopOpacity="0.8" />
        <stop offset="100%" stopColor="#25282d" stopOpacity="0" />
      </linearGradient>

      {/* Connection snap point indicator pattern */}
      <radialGradient id="portGradient" cx="50%" cy="50%" r="50%">
        <stop offset="0%" stopColor="#22c55e" stopOpacity="0.9" />
        <stop offset="70%" stopColor="#16a34a" stopOpacity="0.7" />
        <stop offset="100%" stopColor="#15803d" stopOpacity="0" />
      </radialGradient>

      {/* Tile clipPaths to bound tiles within cell dimensions */}
      <clipPath id="tileClip_1x1">
        <rect x="0" y="0" width="160" height="160" />
      </clipPath>
      <clipPath id="tileClip_1x2">
        <rect x="0" y="0" width="160" height="320" />
      </clipPath>
      <clipPath id="tileClip_2x2">
        <rect x="0" y="0" width="320" height="320" />
      </clipPath>
      <clipPath id="tileClip_3x3">
        <rect x="0" y="0" width="480" height="480" />
      </clipPath>
    </defs>
  );
};
