# Narendra Modi Stadium · IPL 2026 3D Ticket Booking System

Interactive 3D cricket stadium seat-picker and full-stack booking platform built with **Three.js** (ES modules, no bundler) and **Node.js + SQLite** (`node:sqlite`).

## Features
- **131,968 Individual GPU-Instanced Seats** across 64 blocks (32 sectors × 2 tiers) mapped onto Narendra Modi Stadium's lower and upper bowls (`Blocks A–H`, `Blocks J–R`, `South Premium`, `President Gallery`, `VIP Gallery`, and `Birla Estates Suites 4F/5F`).
- **9 IPL 2026 Ahmedabad Fixtures** (Gujarat Titans home schedule) with live seat holds, conflict protection, skybox upgrades, and QR e-ticket confirmation persisted in SQLite.
- **Photoreal Environment:** Poly Haven CC0 HDRI sky + aligned sun shadows, 64 cantilever roof trusses, surrounding Motera park (paving, asphalt avenues, grass), and 2,800 multi-angle impostor trees.
- **Live 3D Screens:** 2 giant 3-panel overhead pitch screens + 8 hospitality-ring portrait screens via `CSS3DRenderer` behind transparent canvas holes with nearest-screen audio toggle.
- **Desktop & Mobile Presets:** Auto-detects laptop vs. phone (`?mobile`, `?desktop`, `?hq`), tap-to-preview mobile UX, safe-area support, render-on-demand loop, cached shadows, cadence-aware dynamic resolution, animated cricket-ball preloader, and shader-level colour grading.

## Running Locally
```bash
npm install
npm start
# Open http://localhost:4173
# Optional modes: ?mobile, ?desktop, ?hq
```

## Testing & Static Build
```bash
npm test          # Runs database, device preset, performance & static build checks
npm run build     # Copies minimal static assets + Cloudflare _headers into dist/
```

## Deploying Static Assets to Cloudflare & Private GitHub
```bash
# 1. Create a strictly private GitHub repo (requires authenticated gh CLI)
gh repo create narendra-modi-stadium-booking --private --source=. --remote=origin --push

# 2. Build & deploy static assets to Cloudflare
npm run build
npx wrangler pages deploy dist --project-name narendra-modi-stadium-booking
```
> Note: Full dynamic booking persistence (`/api/*`) requires running the Node.js + SQLite server (`src/server/server.js`) on a Node host or backing the `/api/*` routes with Cloudflare D1/Workers.
