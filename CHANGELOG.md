# Changelog

All notable changes to this project will be documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [0.1.0] - 2026-12-30

### Added
- Settings modal with Appearance, Data & Backup, Diagnostics, and About & Support tabs.
- Light (default), Dark, and System theme selector with pre-paint initialization script and semantic CSS tokens.
- Schema-validated JSON workspace backup export/import with confirmation before overwriting and clear-data confirmation.
- Lightweight local diagnostics logger with a 500 KB rolling cap, error deduplication, sensitive-pattern redaction, copy/download/share, and clear actions.
- React error boundary, global unhandled error/rejection capture, accessible confirmation dialogs, and toast notifications.
- Minimalist SVG favicon, PNG app icons (192×192, 512×512, apple-touch-icon), and Web App Manifest.
- Automated GitHub Pages deployment workflow and hardened CI checks targeting Node.js 22 LTS.
- Production-only Content Security Policy meta tag and disabled source maps in production builds.

### Changed
- Upgraded CI to Node.js 22 LTS with retry handling, `workflow_dispatch`, and static output verification.
- Updated Vite config to support portable relative/subpath builds (`VITE_BASE_PATH`) and inject authoritative app version metadata from `package.json`.
- Replaced native browser `alert()` and `confirm()` calls with accessible in-app dialogs and notifications.
- Improved keyboard navigation, focus-visible outlines, ARIA labeling, and `prefers-reduced-motion` support.

### Fixed
- Fixed preset dropdown options in the toolbar to match the actual defined presets (`city_loop`, `divided_highway`, `dead_end_route`).
- Fixed missing `URL.revokeObjectURL()` cleanup after downloading map JSON files.
- Guarded numeric tile coordinate inputs against `NaN` values in the Property Panel.
