# Space Learning Simulator

Learning-first space and Earth-observation simulator: a Rust physics core (compiled to WebAssembly), a FastAPI data backend, and a Next.js + CesiumJS / Three.js frontend. See `CLAUDE.md` for the project's standards and mandates.

| Page | What it is |
|---|---|
| `/` | Mission designer: "Watch Over Bangladesh" Earth-observation satellite |
| `/story` | Story campaign "The Thaw" |
| `/launch-site` | Fictional Texas launch complex with a walkable character |
| `/rocket-game` | **Prototype 1: Rocket Builder & launch game** (below) |

## Running

```bash
# Physics core → WebAssembly (needs Rust; run once, and after Rust changes)
cd frontend && npm install && npm run build:wasm

# Backend (Python 3.11+)
cd backend && python -m venv .venv && .venv/Scripts/pip install -r requirements.txt   # POSIX: .venv/bin/pip
.venv/Scripts/python -m uvicorn main:app --port 8000                                  # from backend/

# Frontend
cd frontend && npm run dev        # http://localhost:3000  (proxies /api/* to :8000)
```

Then open **http://localhost:3000/rocket-game**.

## Tests

```bash
cd crates/space_core && cargo test --release      # physics incl. rocket flight model
cd backend && .venv/Scripts/python -m pytest      # APIs, caching/fallback, weather + price adapters
cd frontend && npm test                            # game logic acceptance tests (Vitest)
cd frontend && npm run lint && npm run typecheck
```

---

## Prototype 1 — Rocket Builder (`/rocket-game`)

Mission: **build a rocket and fly it to 10 km.** An educational simulation, not a certified engineering calculation or a flight prediction. All parts and the facility are fictional, original placeholder designs.

### How to play

1. Walk with **W A S D** (mouse to look, **Shift** sprint, **Space** jump; **Esc** releases the mouse). Click the view to capture the mouse; if the browser refuses pointer lock, click-and-drag to look.
2. Go to the glowing console by the pad: **Press E to Open Rocket Builder**.
3. In the **Rocket Parts Library** (left), pick per stage an engine, propellant system, tanks and fuel load; add or remove stages (up to 3), a payload, nose cone and fins. Every change rebuilds the 3D rocket and recalculates mass, TWR and price.
4. The right panel always shows **Approximate Price**, the launch location and local time, weather, and **LAUNCH READINESS**. Change the location by search, coordinates or (with permission) device location.
5. **RUN READINESS CHECK**, then **START COUNTDOWN** (allowed for GO or CAUTION). NO-GO/UNKNOWN can only fly through an explicit sandbox **TEST OVERRIDE**, which is labelled everywhere.
6. Watch the flight (rocket camera, time ×1–×10) and read the mission report with learning feedback.

Camera modes: **Character** (third person), **Orbit** (assembly; opens with the builder), **Rocket** (tracking during flight). Switch with **V** or the buttons; mouse wheel zooms. In Rocket view, drag to orbit 360°, right-drag (or Shift-drag) to pan, double-click to recentre.

### Architecture

| Concern | File |
|---|---|
| Parts catalog (engines, tanks, propellants, payloads, noses, fins, costs) | `frontend/lib/game/catalog.ts` |
| Assembly state, validation, 3D layout | `frontend/lib/game/assembly.ts` |
| Mass, TWR, Δv and 3D flight physics (Rust, f64) | `crates/space_core/src/rocket_flight.rs` |
| WASM bridge | `frontend/lib/game/flight.ts` |
| Weather & location client | `frontend/lib/game/weather.ts` → backend `routers/game.py` |
| Material-price adapter | backend `routers/game.py` + `backend/config/material_prices.json`; estimate in `frontend/lib/game/pricing.ts` |
| Launch rules (all thresholds) | `frontend/lib/game/launchRules.ts` |
| Readiness evaluation | `frontend/lib/game/readiness.ts` |
| Character, cameras, world, weather visuals, flight playback (Three.js) | `frontend/lib/game/scene.ts` |
| Detailed rocket, fairing and payload models (procedural; drawn 2.5× larger, display only) | `frontend/lib/game/rocketModel.ts` |
| Ascent to space: globe (NASA GIBS Blue Marble via backend proxy), clouds, limb glow, stars | `frontend/lib/game/earth.ts` |
| Flight audio (Web Audio synthesis: countdown, engine, vacuum acoustics) | `frontend/lib/game/audio.ts` |
| UI | `frontend/components/game/*` |
| Mission report / learning feedback | `frontend/lib/game/feedback.ts` |

### Physics (educational model)

- Launch Mass = Dry Mass + Loaded Propellant Mass; TWR = Thrust / (Launch Mass × local g), with g from WGS84 normal gravity at the site latitude.
- Liquid stages load fuel and oxidiser at the engine's mixture ratio from tank volume × bulk density; solid motors carry an integral grain.
- 3D point-mass flight: thrust (pressure-dependent between sea-level and vacuum ratings), gravity (latitude and altitude), drag ½ρC_D(M)A|v−w|² on the **wind-relative** airspeed. Mass falls as propellant burns; spent stages separate and fly ballistic tracks.
- Atmosphere: ISA-shaped profile anchored to the site's temperature and surface pressure (dry air). Guidance holds thrust vertical; drift comes from crosswind drag.
- A rocket whose thrust never exceeds its weight within a 3 s hold-down is aborted on the pad.
- Above 100 km the payload fairing separates and the payload is released after engine cutoff. The flight is vertical, so this is a **suborbital** release: the banner compares the horizontal speed with the circular orbital speed v = √(μ/r).

### Weather (Open-Meteo)

- Endpoints: `https://geocoding-api.open-meteo.com/v1/search`, `https://api.open-meteo.com/v1/forecast` (proxied and cached by the backend).
- Surface values are Open-Meteo **model "current" conditions**, labelled as such (not station measurements). Winds aloft are hourly **forecast** values at 80/120/180 m and pressure levels (1000–200 hPa) converted to height above the site with geopotential height. Between levels the flight model **interpolates** (labelled "estimated").
- Missing fields stay missing (e.g. lightning potential is only available from some models). Data older than 1 h, or served from the backup cache after a provider failure, is marked **stale** and makes readiness **UNKNOWN**.
- Licence: data CC BY 4.0. The free API is for **non-commercial use**; commercial use needs an Open-Meteo subscription (and an API key in the backend URL).

### Cost estimation model ("Approximate Price")

- Engines, solid motors and payloads: catalog price **includes** their materials, so they are never re-costed (no double counting).
- Tanks, stage structures, nose cones and fins: fabrication price + raw-material cost (mass × composition × USD/kg).
- Material prices: **Metals.Dev** for aluminium, copper and nickel when `SLS_METALS_DEV_API_KEY` is set (requested in troy ounces and converted with 1 toz = 0.0311034768 kg); everything else from `backend/config/material_prices.json`.
- Propellant: fuel and oxidiser priced per kg.
- Manufacturing & assembly: $25k per stage + 8 % of hardware cost.
- Status label: `LIVE` (fresh provider data), `DELAYED` (last live data during an outage, with its original timestamp), `ESTIMATED` (key set but provider failed), `DEMO ESTIMATE` (no key). Currency: USD.

### Configuration

Copy `.env.example` to `.env` (see comments there). Without `SLS_METALS_DEV_API_KEY` the game still runs with clearly labelled demo prices. Launch-rule thresholds are in `frontend/lib/game/launchRules.ts`; prices of non-live materials in `backend/config/material_prices.json`.

### Known limitations

- Flat local frame and vertical-hold guidance: fine for a 10 km sounding rocket, not for orbital trajectories. Very powerful designs can overshoot to hundreds of km, where the flat-Earth model is only indicative.
- No attitude dynamics: fins change drag, mass and the readiness rules (gust tolerance), not simulated stability.
- Humidity is ignored in air density; the transonic drag rise is an approximate curve.
- The visible ground is 8 km across; from high altitude its edge can show in clear weather.
- Weather visuals (clouds, rain, fog) are approximations driven by the reported values.
- Character collision uses simple boxes; there is no advanced animation or multiplayer.
- Pointer lock may be refused inside embedded browsers; drag-to-look still works.
