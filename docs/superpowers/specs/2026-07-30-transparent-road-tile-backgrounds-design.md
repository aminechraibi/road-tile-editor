# Transparent Road Tile Backgrounds

## Goal

Remove decorative exterior concrete/sidewalk fills from every road tile so the canvas background remains visible around asphalt. Retain clean white road-edge borders.

## Scope

- Straight roads: remove exterior concrete curb strips; keep asphalt and both white edge lines.
- Curves: remove inner and outer concrete corner fills; keep asphalt and curved white edge lines.
- Junctions: remove concrete corner and non-road block fills; keep asphalt and white perimeter lines.
- Roundabouts: remove the full rectangular concrete base; keep asphalt approaches, ring, and white perimeter lines.
- Dead-ends: remove the exterior concrete shell; keep asphalt, white outline, center marking, and terminal marking.
- Preserve intentional divided-road medians and the roundabout center-island curb because they are road features rather than tile backgrounds.

## Verification

- Render every tile category with a transparent exterior.
- Confirm white road-edge borders remain continuous at all ports.
- Confirm TypeScript checking, automated tests, and production build pass.
