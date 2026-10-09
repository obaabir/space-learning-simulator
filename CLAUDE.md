# CLAUDE.md - Space Learning Simulator

## 1. Project Overview & Philosophy
The **Space Learning Simulator** is a learning-first space and Earth-observation simulator designed to bridge game-based intuitive play and real-world scientific rigor.

- **Pedagogical Foundations**:
  - *Productive Failure* (Manu Kapur): Fail → Understand → Modify → Retry.
  - *Constructionism* (Seymour Papert): Build with real constraints and verifiable rules.
  - *Stealth Assessment & Evidence-Centered Design*: Measure conceptual mastery through gameplay decisions rather than academic testing.
- **Core Market Differentiator**:
  - Combining real-time Earth-observation data (live weather, rain rates, historical satellite archives) with engineering verified against rigorous science models (habitats, power, life support, and orbital mechanics).
- **Dual-Layer Architecture**:
  - A single, validated **Science Core** powers both:
    1. *Learning Layer*: Intuitive UI, mission scenarios, interactive sliders, and Socratic feedback for students.
    2. *Research Layer*: Unmasked equations, quantitative inputs/outputs, error bounds, and standard telemetry exports (CCSDS OEM) for researchers.

---

## 2. Research & Domain Standards ("Science Bible" References)

All simulation models implemented in this project must adhere to and validate against these authoritative sources:

| Domain | Authoritative Standards / Sources | Validation Tools & References |
|---|---|---|
| **Orbital Mechanics** | Bate, Mueller, & White (*Fundamentals of Astrodynamics*); Curtis; Vallado; JPL Horizons (DE440 ephemerides) | NASA GMAT, Orekit, Skyfield, AGI/Ansys STK |
| **Space Systems Engineering** | *Space Mission Engineering: The New SMAD* (Wertz et al.); NASA Systems Engineering Handbook | Baseline mass, link budget, and $\Delta v$ tables |
| **Life Support & Habitats** | NASA Life Support Baseline Values and Assumptions Document (**BVAD**); NASA-STD-3001 | ISS Veggie/APH experiments; UA Lunar Greenhouse |
| **Radiation & Environment** | ESA SPENVIS; NASA OLTARIS; Mars Climate Database (LMD/ESA); LRO LOLA / MRO HiRISE | Standard dose thresholds ($mSv/day$) |
| **Earth Observation & Climate** | NASA GIBS / Worldview (WMTS); GPM IMERG (Precipitation); Copernicus Sentinel-1 (C-Band SAR) & Sentinel-2; Landsat archive; NASA Black Marble | NASA ARSET remote-sensing workflows; CEOS standards |
| **Simulation Credibility** | **NASA-STD-7009** (Standard for Models and Simulations) | Verification & Validation (V&V) test logs |

---

## 3. First Vertical Slice: "Watch Over Bangladesh"

The initial 6–12 month milestone focuses on an end-to-end, high-impact satellite mission design challenge:

- **Scenario Objective**: Design, insert, and operate an Earth-observation satellite to track seasonal monsoonal inundation over the **Sylhet Basin, Bangladesh** ($24.0^\circ\text{N} - 25.3^\circ\text{N}$, $91.0^\circ\text{E} - 92.6^\circ\text{E}$).
- **Core Flight Mechanics**:
  - Ascent and orbital insertion: Achieving circular LEO velocity ($\approx 7.6 - 7.8\text{ km/s}$) vs. suborbital ballistic re-entry.
  - Orbital selection trade-offs:
    - *Equatorial/Inclined LEO*: Short orbital period ($\approx 90\text{ min}$), irregular local solar illumination, variable ground-track revisit.
    - *Sun-Synchronous Orbit (SSO)* ($i \approx 97^\circ - 98^\circ$): Consistent sun angle, fixed local equator crossing time.
- **Payload & Engineering Trade-Offs**:
  - **Fixed Resource Envelope**: Total mass $\le 350\text{ kg}$, max solar array area $\le 2.5\text{ m}^2$, battery capacity $\le 1200\text{ Wh}$.
  - **Sensor Physics Challenge**:
    - *Optical Multispectral*: Light ($30\text{ kg}$), low power ($50\text{ W}$). **Fails** when cloud fraction $> 70\%$ or GPM IMERG rain rate $> 2.0\text{ mm/hr}$ (cloud tops reflect white, zero surface flood visibility).
    - *Synthetic Aperture Radar (SAR)*: Heavy ($220\text{ kg}$), high peak power ($850\text{ W}$). Penetrates clouds/monsoons, but drains battery during eclipse phases without solar array re-dimensioning and duty cycle management.
- **Historical Comparison**:
  - Historical replay of the **May–June 2022 Sylhet Floods** using real Sentinel-1 SAR water-mask data alongside current live GPM IMERG weather streams.

### Story Campaign: "The Thaw" (`/story`)

A narrative campaign that wraps real physics in fiction: two aliens trapped under mountain ice since ancient times are freed by future global warming, call their home world, and an invasion follows; humanity fights back with an interceptor rocket and a counter-agent probe.

- **Rule:** the story is fiction, the mechanics are not. Every interactive chapter runs on tested `space_core` physics and shows its equation. Chapters about alien biology (DNA study, counter-agent) are **narrative only**; never model biology or weapons mechanics.
- **Chapters → physics:**
  | Chapter | Physics (module) | Reference |
  |---|---|---|
  | 1 The Thaw | Positive-degree-day glacier melt (`climate.rs`) | Hock 2003; IPCC AR6 SPM scenarios |
  | 2 The Signal | Friis link budget, Eb/N0, light time (`comms.rs`) | SMAD ch. 16 |
  | 3 The Thirst | Sea-level change Δh = −V/A_ocean (`climate.rs`) | Eakins & Sharman 2010 |
  | 5 Intercept | Hohmann transfer, Clohessy–Wiltshire rendezvous in curvilinear LVLH, two-impulse targeting (`rendezvous.rs`) | Vallado §6.3, §6.8 |
- **V&V:** `crates/space_core/tests/story.rs`. The CW plan is checked against full two-body propagation (4.0 m miss for a 10 km → 1.5 km approach).

### Launch Site Explorer (`/launch-site`)

Earth globe with a marker on the Texas Gulf coast; clicking it flies down to the **Corvane Gulf Launch Complex**, a launch site for **Corvane Aerospace**, a fictional SpaceX-class company (26.724°N, 97.48°W, undeveloped grassland in Kenedy County). `?view=site&focus=<id>` opens directly at the site.

- **Never use real company names, logos or vehicle names** (SpaceX, Starship, Falcon, …). Vehicles are original designs (Halcyon super-heavy, Meridian medium-lift) with realistic dimensions; `launch_vehicle.rs` checks their T/W and Δv to LEO from the site latitude.
- **Models are procedural:** `frontend/lib/launchsite/gltf.ts` writes GLB (lathe/box/beam + PBR materials) in the browser; `models.ts` defines each asset (metres, +Y up). No third-party 3D assets.
- **Imagery:** NASA GIBS Blue Marble for the globe, USGS National Map orthoimagery (public domain, max z16 here) via `/api/usgs/imagery`. Missing USGS zoom levels return 404 so Cesium upsamples the parent tile.
- **Model orientation:** CesiumJS treats glTF +Z as forward, so at heading 0 a model's +X points north. Models are authored with +X = east, +Z = south; `LaunchSiteView.tsx` adds `MODEL_HEADING_OFFSET` (90°) to every placement and the character. Collision rects in `character.ts` use the same east = x, north = −z mapping.
- **Walk mode:** "Walk around" spawns an animated crew member (`lib/launchsite/character.ts`: procedural multi-node glTF with "walk"/"idle" animations, collision rects/circles, apron heights, jump under g = 9.81 m/s²). Controls: on-screen joystick (`Joystick.tsx`), WASD/arrows, Shift run, Space jump, drag to look, wheel to zoom.
- **GPU caveat (Intel UHD / ANGLE D3D11):** globe shaders that receive shadows or use `enableLighting` fail silently and the Earth renders black. Keep `globe.shadows = ShadowMode.DISABLED`; models may cast and receive shadows among themselves.

---

## 4. Tech Stack & Directory Structure

```text
├── crates/
│   └── space_core/          # Pure Rust physics engine (f64, no_std compatible, compiled to WASM)
├── backend/                 # FastAPI (Python 3.11+) proxy & processing pipeline
│   ├── routers/             # Endpoints: GIBS tiles, IMERG precipitation, Sentinel-1 flood GeoJSON
│   └── tests/               # Skyfield cross-validation tests
├── frontend/                # Next.js 14+ (App Router), TypeScript, CesiumJS, Tailwind CSS
│   ├── components/          # Cesium viewer, Mission HUD, telemetry charts, Socratic Tutor panel; story/ chapters
│   └── public/wasm/         # Compiled WebAssembly binary & JS bindings
├── data/                    # Static boundaries, Sylhet 2022 flood polygons, benchmark ephemerides
├── docker-compose.yml       # Orchestrates FastAPI backend and Redis tile cache
└── CLAUDE.md
```

### Stack Components

- **Physics Core**: **Rust** (`crates/space_core`) compiled to **WebAssembly (WASM)** via `wasm-pack`. Zero runtime garbage collection, native speed, double-precision math.
- **Globe & Render Pipeline**: **CesiumJS** (WebGL/WebGPU) with local floating origin and WGS84 ellipsoid support.
- **Frontend App Shell**: **Next.js 14+ / React / TypeScript / Tailwind CSS**.
- **Data & Caching Engine**: **FastAPI (Python)** with `httpx`, `rasterio`, `shapely`, and **Redis** for tile and weather caching.
- **Socratic AI Engine**: LLM endpoint with structured JSON telemetry streaming (inspects live altitude, power budget, cloud cover, and sensor state).

---

## 5. Non-Negotiable Implementation Mandates

1. **Precision & Coordinates**:
   - All spatial, state vector, and physics calculations **MUST use `f64`**. Never downscale to `f32` in the math pipeline.
   - Physical constants:
     - Earth gravitational parameter $\mu = 3.986004418 \times 10^{14} \text{ m}^3/\text{s}^2$
     - WGS84 Semi-major axis $a = 6378137.0 \text{ m}$, Flattening $1/f = 298.257223563$
     - Earth rotation rate $\omega_E = 7.292115 \times 10^{-5} \text{ rad/s}$
     - Second zonal harmonic $J_2 = 1.08262668 \times 10^{-3}$

2. **Deterministic & Headless Physics**:
   - The Rust physics core must remain decoupled from rendering and browser DOM. It calculates state vectors and polygon intersections; CesiumJS only displays them.

3. **Transparent Equations**:
   - Every failure or limit state must expose its underlying equation in the UI telemetry drawer (e.g., $P_{\text{net}} = P_{\text{solar}} - P_{\text{payload}} - P_{\text{bus}} < 0$).

4. **Socratic AI Rule**:
   - The AI tutor must **never** give direct numerical answers (e.g., never say *"Change inclination to 97.8 degrees"*). It must inspect the telemetry vector and prompt the user to reason about the underlying physics.

5. **No Commercial Imagery Dependencies**:
   - Use only public domain or open-access data (NASA GIBS, Copernicus Data Space Ecosystem, USGS, OpenStreetMap). Never embed proprietary map keys (e.g., Google Maps API).

---

## 6. Common Development Commands

### Physics Core (Rust / WASM)

```bash
cd crates/space_core
cargo test --release                                # Validation + cross-validation tests (§7)
cargo clippy --all-targets --features wasm          # Lint, including the wasm bindings
cargo rustc --profile check --lib --crate-type rlib --no-default-features   # Verify no_std
```

WASM is built through the frontend, which ships a prebuilt `wasm-pack` (the GNU Rust toolchain cannot compile wasm-pack itself):

```bash
cd frontend
npm run build:wasm                                  # → frontend/public/wasm (gitignored)
```

Cross-validation reference data (`data/benchmarks/`) comes from an independent SciPy + Skyfield implementation:

```bash
backend/.venv/Scripts/python backend/tools/generate_benchmarks.py   # POSIX: backend/.venv/bin/python
```

### Backend (FastAPI & Redis)

```bash
docker compose up -d                                # Launch FastAPI and Redis
# Or run locally (Redis optional; falls back to an in-memory cache):
cd backend
python -m venv .venv
source .venv/bin/activate                           # Windows PowerShell: .venv\Scripts\Activate.ps1
pip install -r requirements.txt
uvicorn main:app --reload --port 8000
python -m pytest                                    # Fallback-reliability + reference-model tests
```

### Frontend (Next.js & CesiumJS)

```bash
cd frontend
npm install
npm run build:wasm                                  # Required once before dev/build
npm run dev                                         # http://localhost:3000, proxies /api/* to :8000
npm run lint && npm run typecheck                   # Quality gate
```

The frontend uses Next.js 16 (see `frontend/AGENTS.md`: read `node_modules/next/dist/docs/` before changing Next APIs).

### Implementation notes

- **Frames:** propagation runs in a mean-of-date frame fixed at the mission epoch; ECEF = R3(GMST)·r. Nutation, polar motion and UT1−UTC are neglected (error bounds in `crates/space_core/src/frames.rs`). OEM export rotates to EME2000.
- **Weather:** NASA POWER hourly (CERES cloud amount, MERRA-2 precipitation) stands in for GPM IMERG, which needs an Earthdata Login token. GIBS IMERG tiles are used for the visual overlay.
- **Flood polygons:** `data/floods/sylhet_2022_s1_watermask.geojson` must come from real Sentinel-1 scenes; never synthesise it. The endpoint returns 404 until it exists.

---

## 7. Verification Targets

- **72h Orbit Propagation**: A $420\text{ km}$, $51.6^\circ$ orbit must match GMAT/Skyfield ground tracks to within $<0.1\%$ positional divergence.
- **SSO Precession Rate**: At $h = 600\text{ km}, i = 97.79^\circ$, calculated nodal precession must equal $\Delta\Omega \approx 0.9856^\circ/\text{day}$.
- **Fallback Reliability**: When NASA GIBS or IMERG APIs rate-limit or experience downtime, FastAPI must transparently serve cached local rasters without failing the client.
