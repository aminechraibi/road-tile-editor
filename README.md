# 2D Road Editor

Modular 2D drag-and-drop SVG road editor for driving simulations and game maps. Build road loops, junctions, curves, and roundabouts directly in the browser, validate port connectivity and tile overlaps, and export clean SVG, high-resolution PNG, or Tiled-compatible JSON maps.

![React 19](https://img.shields.io/badge/React-19-0284c7?logo=react&logoColor=white)
![Vite 6](https://img.shields.io/badge/Vite-6-646cff?logo=vite&logoColor=white)
![TypeScript](https://img.shields.io/badge/TypeScript-5.8-3178c6?logo=typescript&logoColor=white)
![Node.js 22 LTS](https://img.shields.io/badge/Node.js-22%20LTS-339933?logo=node.js&logoColor=white)
![CI](https://github.com/aminechraibi/road-tile-editor/actions/workflows/ci.yml/badge.svg)
![GitHub Pages](https://github.com/aminechraibi/road-tile-editor/actions/workflows/deploy.yml/badge.svg)
![Local-First](https://img.shields.io/badge/Privacy-Local--First-059669)

## Features

- **Drag-and-drop SVG road builder**: Place straight roads, curves, T-junctions, four-way intersections, and 3×3 roundabouts on a snap-enabled blueprint grid.
- **Road customization**: Toggle middle line styles (dashed, solid, double yellow, divided median), lane modes (standard, one-way, two-way), narrow road width, Bézier curvature offsets, and dead-end barricades per port.
- **Network connectivity diagnostics**: Inspect connected ports, open endpoints, isolated tiles, and tile collisions with one-click auto-alignment.
- **Preset routes**: Load built-in sample maps (`City Outer Loop & Roundabout`, `Divided Highway Strip`, `Dead-End T-Junction`).
- **Multi-format export**: Download clean standalone SVG (editor overlays stripped), 2× DPI PNG, road network JSON, or Tiled `.tmj` object maps for game engines.
- **Settings & themes**: Switch between **Light** (default), **Dark**, and **System** themes with pre-paint theme application to prevent startup flashes.
- **JSON backup & restore**: Export and import workspace backups with strict schema validation, duplicate-ID handling, and confirmation before overwriting existing work.
- **Local error diagnostics**: Optional in-app diagnostics log capped at 500 KB with error deduplication, occurrence counters, basic secret redaction, copy, JSON download, and Web Share fallback.
- **Accessible & responsive**: Semantic theme tokens, keyboard shortcuts (`R`, `D`, `Del`, `Ctrl/Cmd+A/C/V`), visible focus outlines, `Escape` dismissal for dialogs, and `prefers-reduced-motion` support.

## Technology Stack

- **UI**: React 19, TypeScript, Tailwind CSS v4, Lucide icons
- **Build tool**: Vite 6 (static SPA bundle with relative/subpath asset support)
- **Testing**: Vitest with `jsdom`
- **Hosting**: Static deployment via GitHub Pages (no backend server required)

## Getting Started

### Prerequisites

- **Node.js** `>=22.0.0` (Node.js 22 LTS recommended)
- **npm** (bundled with Node.js)

### Local Development

```bash
npm install
npm run dev
```

Open `http://localhost:3000` in your browser.

### Scripts

```bash
npm run lint     # Type-check with TypeScript (tsc --noEmit)
npm test         # Run unit tests with Vitest
npm run build    # Build production bundle into dist/
npm run preview  # Preview the production build locally
```

To test the production build under the GitHub Pages subpath:

```bash
VITE_BASE_PATH=/road-tile-editor/ npm run build
npm run preview
```

## Deployment (GitHub Pages)

This repository includes two GitHub Actions workflows:

1. **CI** (`.github/workflows/ci.yml`): Runs type-checking, unit tests, production build, and static output checks on pushes/PRs to `main` and manual dispatch.
2. **Deploy GitHub Pages** (`.github/workflows/deploy.yml`): Builds with `VITE_BASE_PATH=/<repo>/` and publishes `dist/` automatically to GitHub Pages on pushes to `main` (requires **Settings → Pages → Build and deployment → Source: GitHub Actions**).

- **Repository**: <https://github.com/aminechraibi/road-tile-editor>
- **Releases**: <https://github.com/aminechraibi/road-tile-editor/releases>
- **Expected GitHub Pages URL**: `https://aminechraibi.github.io/road-tile-editor/` *(active once Pages is enabled and the deploy workflow succeeds)*

## Privacy & Security

- **100% client-side**: All map editing, validation, rendering, and exports happen locally in your browser.
- **No accounts or API keys**: No backend servers, developer credentials, or tracking analytics are bundled.
- **Local storage only**: Workspace state, theme preference, and the rolling 500 KB diagnostics log are stored exclusively in browser `localStorage` and can be cleared anytime from **Settings → Data & Backup**.
- **Strict production CSP**: Production builds inject a `<meta http-equiv="Content-Security-Policy">` limiting scripts to `'self'`, disallowing objects/frames via `object-src 'none'`, and disabling source maps. Note that HTTP-level security headers (such as `HSTS` or `Permissions-Policy`) cannot be customized on static GitHub Pages.
- **External links**: Only user-clicked links (GitHub Repository, Releases, and Support) open in a new tab with `rel="noopener noreferrer"`.

## Suggested GitHub Topics

`road-editor`, `svg-editor`, `driving-simulation`, `level-editor`, `tiled-map`, `react`, `typescript`, `vite`, `tailwindcss`, `github-pages`

## Support

Found this useful? A coffee goes a long way ☕

<a href='https://ko-fi.com/P5P21ZQGK2' target='_blank' rel='noopener noreferrer'><img height='72' style='border:0px;height:72px;' src='https://storage.ko-fi.com/cdn/kofi6.png?v=6' border='0' alt='Buy Me a Coffee at ko-fi.com' /></a>
