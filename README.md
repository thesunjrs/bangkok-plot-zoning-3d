# Bangkok Plot Zoning 3D Tool

- **Live URL:** https://general-machines.vercel.app
- **Repository:** https://github.com/thesunjrs/bangkok-plot-zoning-3d

An interactive Vite + vanilla JavaScript web application for drawing or editing a land plot in Bangkok, computing illustrative zoning limits in real time, and comparing three fitting 3D massing designs side by side.

## Features

- **Interactive Leaflet Map (OpenStreetMap)**: Centered near Sukhumvit (`13.737°N, 100.560°E`) with a default rectangular sample plot (`~40 m × 30 m`) loaded immediately on startup.
  - **Draw new plot** mode: click anywhere on the map to add polygon vertices with live updates.
  - **Drag markers** to reshape the plot in real time; area, envelope, design cards, and 3D massing update continuously.
  - **Right-click marker** to delete a vertex (enforces minimum 3 points for a valid plot).
  - **Undo point**, **Clear**, and **Reset sample** toolbar controls.
- **Live Zoning Inputs**:
  - Zone preset selector (`Low-rise preset`, `Mid-rise preset`, `High-rise preset`, `Custom`) setting illustrative FAR/OSR defaults. Editing FAR or OSR automatically switches the preset to `Custom`.
  - Road width (`m`, default `12`), Building type (`Residential` 3.0 m, `Commercial` 3.6 m, `Mixed use` 3.3 m), FAR (default `4`), OSR `%` (default `10`), Setbacks front/side/rear (`m`, defaults `6 / 3 / 3`), and optional max height (`m`, blank = none).
- **Comparative Design Cards**:
  - Generates three options directly from the live zoning numbers: **A Tower** (`45%` of max footprint), **B Balanced** (`70%`), and **C Low-rise** (`95%`).
  - Displays footprint, floors, GFA, height, open space left, GFA utilisation `%`, and a live pass/fail checklist (GFA within max, footprint within envelope, open space meets OSR, height within limit) with explicit failure reasons.
  - Clicking a card highlights it and updates the 3D scene.
- **Interactive Three.js 3D Viewport**:
  - `OrbitControls` (drag to orbit, scroll to zoom).
  - Plot ground polygon, approximate setback envelope outline, front (south) road strip matching the entered road width, extruded selected design massing with horizontal floor lines, soft shadows with hemisphere + directional light, and 10 deterministic grey surrounding context boxes.
  - Properly disposes previous Three.js geometries and materials on every redraw.
- **Clean Responsive Light UI**: Professional flat design (no gradients) suitable for laptop and narrower screens.

## Architecture & Modules

- **`src/calc.js`** — Pure zoning engine and 2D/geographic geometry helpers (zero DOM, zero Leaflet/Three.js imports). Exports `calcZoning(state)` as the single source of truth returning plot metrics, height rule, warnings, and `designs[]` with pre-scaled `buildingPts` and live pass/fail `checks[]`.
- **`src/map.js`** — Interactive Leaflet map (`leaflet/dist/leaflet.css` imported in code), live draw/drag/right-click-delete editing, and self-intersecting plot visual warning styling.
- **`src/scene3d.js`** — Three.js + `OrbitControls` viewport rendering directly from `calcZoning(state)` outputs with full geometry/material disposal on redraw.
- **`src/main.js`** — Owns the single `state` object and unidirectional `state → calcZoning(state) → render()` loop across inputs, results, design cards, map overlays, and 3D scene.
- **`index.html` & `src/style.css`** — Clean, flat, light responsive UI (no gradients) with inline warning banners and alert states.

## How to Run

```bash
npm install
npm run dev
```

Open the local URL printed by Vite (typically `http://localhost:5173`).

To build for production:

```bash
npm run build
npm run preview
```

## Calculation Formulas

### 1. Local Projection & Plot Area
Each vertex `(lat, lng)` is projected to local meters relative to the plot centroid `(cLat, cLng)`:

```text
x = (lng - cLng) * 111320 * cos(cLat * pi / 180)   // East (+x)
y = (lat - cLat) * 110540                          // North (+y)
```

Plot area is computed using the **shoelace formula**:

```text
area = 0.5 * |sum(x_i * y_{i+1} - x_{i+1} * y_i)|
```

### 2. Core Zoning Limits
```text
Max GFA              = plotArea * FAR
Required Open Space  = maxGFA * (OSR / 100)     // % of floor area, NOT plot area
Average Setback      = (front + 2 * side + rear) / 4
Effective Inradius   = (2 * plotArea) / plotPerimeter
Envelope Scale       = clamp(1 - averageSetback / effectiveInradius, 0, 1)
Envelope Area        = area(scalePolygon(plotPolygon, envelopeScale))
Max Footprint        = max(0, min(envelopeArea, plotArea - requiredOpenSpace))
```

### 3. Height Limit & Max Floors
```text
Road/Setback Limit   = 2 * (roadWidth + frontSetback)
Narrow Road Cap      = 23 m    (applied if roadWidth < 10 m)
User Max Height      = userMaxHeight (optional)
Height Limit         = min(all active height rules)
Max Floors           = floor(heightLimit / floorHeight)
```

Floor heights by building type:
- Residential: `3.0 m`
- Commercial: `3.6 m`
- Mixed use: `3.3 m`

### 4. Design Massing Options
For each ratio `r` (`0.45` Tower, `0.70` Balanced, `0.95` Low-rise):

```text
footprint      = maxFootprint * r
floors         = min(maxFloors, ceil(maxGFA / footprint))
GFA            = min(maxGFA, footprint * floors)
height         = floors * floorHeight
openSpaceLeft  = plotArea - footprint
utilisation %  = (GFA / maxGFA) * 100
```

In 3D, the selected building is extruded from the approximate envelope polygon scaled around its centroid by `sqrt(footprint / envelopeArea)` up to `height`.

## Assumptions & Limitations

- Assumes the **2013 Bangkok comprehensive plan** is still in force.
- **OSR** is modelled as a percentage of **max floor area (GFA)**, not plot area.
- **Height limit** follows `2 × distance to opposite road boundary` (`road width + front setback`).
- Roads narrower than **10 m** apply an additional **23 m** height cap.
- Exact subzone FAR/OSR values are **unverified**; presets are illustrative defaults only, fully editable, and not claimed as exact law.
- The setback envelope is **approximate**, computed by scaling the plot polygon uniformly toward its centroid using the average setback rather than exact per-edge inward offsetting.
- Surrounding grey boxes in the 3D view are deterministic context massings only (not real building footprints).
