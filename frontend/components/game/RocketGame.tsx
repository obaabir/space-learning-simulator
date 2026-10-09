"use client";

// Prototype 1 — playable rocket-building and launch simulation.
// Physics: Rust core (WASM). Weather/prices: backend proxy. Rendering: Three.js.

import Link from "next/link";
import { useEffect, useMemo, useRef, useState } from "react";

import { DEFAULT_DESIGN, layout, type RocketDesign, validate } from "@/lib/game/assembly";
import { FlightAudio } from "@/lib/game/audio";
import { missionReport, type MissionReport } from "@/lib/game/feedback";
import { type DesignSummary, type FlightConditions, type FlightResult, type FlightSample, simulateFlight, summarizeDesign } from "@/lib/game/flight";
import { estimatePrice, type PriceFeed } from "@/lib/game/pricing";
import { evaluateReadiness, type Readiness } from "@/lib/game/readiness";
import { type CameraMode, type FlightEvent, GameScene } from "@/lib/game/scene";
import { sunPosition } from "@/lib/game/sun";
import { DEFAULT_LOCATION, fetchWeather, type GameLocation, val, WEATHER_REFRESH_MS, type WeatherState, windToward } from "@/lib/game/weather";

import { LocationPicker, OverrideDialog, ReportDialog } from "./Dialogs";
import InfoPanel, { PriceBadge, statusKey } from "./InfoPanel";
import PartsLibrary from "./PartsLibrary";
import TelemetryBar, { type TelemetryValues } from "./TelemetryBar";

type Phase = "explore" | "countdown" | "flight" | "report";
const COUNTDOWN_S = 5;
const PRICE_REFRESH_MS = 30 * 60 * 1000;

interface FlightRun {
  result: FlightResult;
  conditions: FlightConditions;
  summary: DesignSummary;
  overridden: string[] | null;
}

export default function RocketGame() {
  const container = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<GameScene | null>(null);

  const [design, setDesign] = useState<RocketDesign>(DEFAULT_DESIGN);
  const [stageIdx, setStageIdx] = useState(0);
  const [highlight, setHighlight] = useState<string | null>(null);
  const [builderOpen, setBuilderOpen] = useState(false);
  const [cameraMode, setCameraMode] = useState<CameraMode>("third");
  const [near, setNear] = useState(false);
  const [locked, setLocked] = useState(false);
  const [location, setLocation] = useState<GameLocation>(DEFAULT_LOCATION);
  const [weather, setWeather] = useState<WeatherState>({ kind: "loading" });
  const [priceFeed, setPriceFeed] = useState<PriceFeed | null>(null);
  const [priceError, setPriceError] = useState<string | null>(null);
  const [summary, setSummary] = useState<DesignSummary | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [checked, setChecked] = useState<Readiness | null>(null);
  const [weatherOn, setWeatherOn] = useState(false);
  const [phase, setPhase] = useState<Phase>("explore");
  const [countdown, setCountdown] = useState(0);
  const [run, setRun] = useState<FlightRun | null>(null);
  const [telemetry, setTelemetry] = useState<FlightSample | null>(null);
  const [report, setReport] = useState<MissionReport | null>(null);
  const [timeScale, setTimeScale] = useState(1);
  const [panelOpen, setPanelOpen] = useState(true);
  const [picker, setPicker] = useState(false);
  const [overrideOpen, setOverrideOpen] = useState(false);
  const [flightEvent, setFlightEvent] = useState<FlightEvent | null>(null);
  const audioRef = useRef<FlightAudio | null>(null);
  const eventTimer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const issues = useMemo(() => validate(design), [design]);
  const price = useMemo(() => estimatePrice(design, priceFeed), [design, priceFeed]);
  const readiness = useMemo(
    () => evaluateReadiness({ issues, twr: summary?.twr ?? null, propellantKg: summary?.propellant_kg ?? 0, finsId: design.finsId, weather, now, weatherEnabled: weatherOn }),
    [issues, summary, design.finsId, weather, now, weatherOn],
  );

  // Latest handlers for the scene callbacks (scene is created once).
  const handlers = useRef({
    interact: () => {},
    cycle: () => {},
    flightEnd: () => {},
    event: (() => {}) as (e: FlightEvent) => void,
  });

  // ---------------------------------------------------------------- scene lifecycle
  useEffect(() => {
    if (!container.current) return;
    const scene = new GameScene(container.current, {
      onNearStation: setNear,
      onInteract: () => handlers.current.interact(),
      onCycleMode: () => handlers.current.cycle(),
      onTelemetry: (s) => {
        setTelemetry(s);
        audioRef.current?.update(s);
      },
      onFlightEnd: () => handlers.current.flightEnd(),
      onPointerLock: setLocked,
      onEvent: (e) => handlers.current.event(e),
    });
    sceneRef.current = scene;
    if (process.env.NODE_ENV === "development") (window as unknown as { __game?: GameScene }).__game = scene;
    const ro = new ResizeObserver(() => scene.resize());
    ro.observe(container.current);
    return () => {
      ro.disconnect();
      scene.dispose();
      sceneRef.current = null;
      audioRef.current?.dispose();
      audioRef.current = null;
    };
  }, []);

  // Globe under the launch site (ascent-to-space view).
  useEffect(() => {
    sceneRef.current?.setLocation(location.latitude, location.longitude);
  }, [location]);

  // Rocket geometry follows the design (not while it is flying).
  useEffect(() => {
    if (phase !== "explore") return;
    const l = layout(design);
    sceneRef.current?.setRocket(l.parts, l.height);
  }, [design, phase]);

  useEffect(() => {
    sceneRef.current?.setHighlight(highlight);
  }, [highlight]);

  // Derived performance from the physics core.
  useEffect(() => {
    let live = true;
    summarizeDesign(design, location.latitude)
      .then((s) => live && setSummary(s))
      .catch(() => live && setSummary(null));
    return () => {
      live = false;
    };
  }, [design, location.latitude]);

  // Weather: on location change and at a fixed refresh interval.
  useEffect(() => {
    let live = true;
    const load = () =>
      fetchWeather(location)
        .then((report) => live && setWeather({ kind: "ok", report, receivedAt: Date.now() }))
        .catch(
          (e: unknown) =>
            live &&
            setWeather((prev) => ({
              kind: "error",
              message: e instanceof Error ? e.message : String(e),
              last: prev.kind === "ok" ? prev.report : prev.kind === "error" ? prev.last : null,
              receivedAt: prev.kind === "ok" ? prev.receivedAt : prev.kind === "error" ? prev.receivedAt : null,
            })),
        );
    load();
    const id = setInterval(load, WEATHER_REFRESH_MS);
    return () => {
      live = false;
      clearInterval(id);
    };
  }, [location]);

  // Material prices.
  useEffect(() => {
    const load = () =>
      fetch("/api/game/prices")
        .then((r) => (r.ok ? r.json() : Promise.reject(new Error(`HTTP ${r.status}`))))
        .then((p: PriceFeed) => {
          setPriceFeed(p);
          setPriceError(null);
        })
        .catch((e: unknown) => setPriceError(e instanceof Error ? e.message : String(e)));
    load();
    const id = setInterval(load, PRICE_REFRESH_MS);
    return () => clearInterval(id);
  }, []);

  // Game clock.
  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(id);
  }, []);

  // Weather visuals when new weather arrives; sun position every minute.
  const wx = weather.kind === "ok" ? weather.report : weather.kind === "error" ? weather.last : null;
  useEffect(() => {
    const t = Date.now();
    const sun = sunPosition(t, location.latitude, location.longitude);
    const ws = val(wx, "wind_speed_10m");
    const wd = val(wx, "wind_direction_10m");
    const w = ws !== null && wd !== null ? windToward(ws, wd) : { east: 0, north: 0 };
    const cc = val(wx, "cloud_cover");
    sceneRef.current?.setEnvironment({
      sunElevationDeg: sun.elevation,
      sunAzimuthDeg: sun.azimuth,
      cloudCover: cc === null ? null : cc / 100,
      precipitationMm: val(wx, "precipitation"),
      visibilityM: val(wx, "visibility"),
      windEast: w.east,
      windNorth: w.north,
    });
  }, [wx, location]);
  const minute = Math.floor(now / 60_000);
  useEffect(() => {
    const sun = sunPosition(minute * 60_000, location.latitude, location.longitude);
    sceneRef.current?.setSun(sun.elevation, sun.azimuth);
  }, [minute, location]);

  // ---------------------------------------------------------------- actions
  const updateDesign = (d: RocketDesign) => {
    setDesign(d);
    setChecked(null); // a design change invalidates the previous readiness check
  };

  const openBuilder = () => {
    if (phase !== "explore") return;
    setBuilderOpen(true);
    sceneRef.current?.setMovementEnabled(false);
    sceneRef.current?.setMode("orbit");
    setCameraMode("orbit");
  };

  const closeBuilder = () => {
    setBuilderOpen(false);
    setHighlight(null);
    sceneRef.current?.setMovementEnabled(true);
    sceneRef.current?.setMode("third");
    setCameraMode("third");
  };

  const switchMode = (m: CameraMode) => {
    if (m === "rocket" && !run) return;
    sceneRef.current?.setMode(m);
    setCameraMode(m);
  };

  const cycleMode = () => {
    const order: CameraMode[] = run ? ["third", "orbit", "rocket"] : ["third", "orbit"];
    switchMode(order[(order.indexOf(cameraMode) + 1) % order.length]);
  };

  const pickLocation = (l: GameLocation) => {
    setPicker(false);
    setLocation(l);
    setWeather({ kind: "loading" });
    setChecked(null);
  };

  const runCheck = () => setChecked(evaluateReadiness({ issues, twr: summary?.twr ?? null, propellantKg: summary?.propellant_kg ?? 0, finsId: design.finsId, weather, now: Date.now(), weatherEnabled: weatherOn }));

  const toggleWeather = () => {
    setWeatherOn(!weatherOn);
    setChecked(null); // the check depends on whether weather is used
  };

  const launch = async (overridden: string[] | null) => {
    if (!summary) return;
    // Audio must start inside the click (browser autoplay policy).
    const audio = audioRef.current ?? (audioRef.current = new FlightAudio());
    audio.start();
    setOverrideOpen(false);
    setBuilderOpen(false);
    setHighlight(null);
    setReport(null);
    setPhase("countdown");
    const scene = sceneRef.current;
    scene?.setMovementEnabled(false);
    const freshWeather = weatherOn && weather.kind === "ok" && weather.report.status === "fresh" ? weather.report : null;
    const { result, conditions } = await simulateFlight(design, location.latitude, freshWeather);
    const flightSummary = summary;
    let n = COUNTDOWN_S;
    setCountdown(n);
    audio.countdown(n);
    const id = setInterval(() => {
      n -= 1;
      setCountdown(n);
      if (n > 0) audio.countdown(n);
      if (n <= 0) {
        clearInterval(id);
        audio.ignition();
        setRun({ result, conditions, summary: flightSummary, overridden });
        scene?.setTimeScale(1);
        setTimeScale(1);
        scene?.startFlight(result);
        scene?.setMode("rocket");
        setCameraMode("rocket");
        setPhase("flight");
      }
    }, 1000);
  };

  const showEvent = (e: FlightEvent) => {
    const audio = audioRef.current;
    if (e.kind === "stage" || e.kind === "fairing") audio?.pyro();
    if (e.kind === "fairing" || e.kind === "deploy") audio?.rcs(0.3);
    if (e.kind === "stage") return;
    setFlightEvent(e);
    if (eventTimer.current) clearTimeout(eventTimer.current);
    eventTimer.current = setTimeout(() => setFlightEvent(null), e.kind === "deploy" ? 14000 : 8000);
  };

  const finishFlight = () => {
    if (!run) return;
    audioRef.current?.stop();
    setFlightEvent(null);
    if (document.pointerLockElement) document.exitPointerLock();
    setReport(missionReport(run.result, run.summary, run.conditions, run.overridden));
    setPhase("report");
  };

  const backToSite = (rebuild: boolean) => {
    audioRef.current?.stop();
    setFlightEvent(null);
    sceneRef.current?.resetRocket();
    setTelemetry(null);
    setReport(null);
    setRun(null);
    setPhase("explore");
    setChecked(null);
    if (rebuild) {
      setBuilderOpen(true);
      sceneRef.current?.setMode("orbit");
      setCameraMode("orbit");
      sceneRef.current?.setMovementEnabled(false);
    } else {
      sceneRef.current?.setMode("third");
      setCameraMode("third");
      sceneRef.current?.setMovementEnabled(true);
    }
  };

  useEffect(() => {
    handlers.current = { interact: openBuilder, cycle: cycleMode, flightEnd: finishFlight, event: showEvent };
  });

  // ---------------------------------------------------------------- telemetry
  const t: TelemetryValues = (() => {
    const g = summary?.local_gravity_ms2 ?? 9.81;
    if ((phase === "flight" || phase === "report") && telemetry) {
      const status =
        phase === "report"
          ? report?.success
            ? "Objective achieved"
            : "Objective not achieved"
          : !run?.result.lifted_off
            ? "Engines at full thrust · holding"
            : telemetry.thrust > 0
              ? `Powered ascent · stage ${telemetry.stage}`
              : telemetry.v_up > 0
                ? "Coasting to apogee"
                : "Descending";
      return {
        totalMassKg: telemetry.mass,
        fuelKg: telemetry.propellant_remaining,
        thrustN: telemetry.thrust,
        twr: telemetry.thrust / (telemetry.mass * g),
        altitudeM: telemetry.up,
        vVertical: telemetry.v_up,
        driftM: Math.hypot(telemetry.east, telemetry.north),
        accel: telemetry.accel,
        stage: telemetry.stage > 0 ? `${telemetry.stage} / ${run?.summary.stages.length ?? "?"}` : "spent",
        flightTimeS: telemetry.t,
        status,
      };
    }
    return {
      totalMassKg: summary?.launch_mass_kg ?? null,
      fuelKg: summary?.propellant_kg ?? null,
      thrustN: summary?.liftoff_thrust_n ?? null,
      twr: summary?.twr ?? null,
      altitudeM: 0,
      vVertical: 0,
      driftM: 0,
      accel: 0,
      stage: summary ? `1 / ${summary.stages.length}` : "—",
      flightTimeS: 0,
      status: phase === "countdown" ? `Countdown T−${countdown}` : builderOpen ? "Building" : `Pre-launch · ${statusKey((checked ?? readiness).status)}`,
    };
  })();

  const blockingReasons = (checked ?? readiness).items.filter((i) => i.level === "nogo" || i.level === "unknown").map((i) => i.message);

  return (
    <div className="relative h-dvh w-full select-none overflow-hidden bg-black text-slate-100">
      <div ref={container} className="absolute inset-0" />

      {/* Top-left: title, camera modes, controls */}
      <div className="pointer-events-none absolute left-2 top-2 z-10 flex flex-col gap-1.5">
        <div className="pointer-events-auto rounded-lg border border-slate-700/70 bg-slate-950/80 px-3 py-1.5 backdrop-blur">
          <div className="text-xs font-bold">ROCKET BUILDER · PROTOTYPE 1</div>
          <div className="text-[10px] text-slate-400">Mission: reach 10 km · educational simulation, not certified engineering</div>
          <div className="mt-1 flex items-center gap-1">
            {(["third", "orbit", "rocket"] as CameraMode[]).map((m) => (
              <button
                key={m}
                type="button"
                disabled={m === "rocket" && !run}
                onClick={() => switchMode(m)}
                className={`rounded px-2 py-0.5 text-[10px] ${cameraMode === m ? "bg-sky-600 text-white" : "bg-slate-800 text-slate-300 hover:bg-slate-700"} disabled:opacity-30`}
              >
                {m === "third" ? "Character" : m === "orbit" ? "Orbit" : "Rocket"}
              </button>
            ))}
            <span className="ml-1 text-[10px] text-slate-500">V: switch</span>
            <Link href="/" className="ml-2 text-[10px] text-slate-400 hover:text-slate-200">
              Exit ▸
            </Link>
          </div>
        </div>
        {!builderOpen && phase === "explore" && (
          <div className="pointer-events-auto max-w-[17rem] rounded-lg border border-slate-700/70 bg-slate-950/70 px-3 py-1.5 text-[10px] text-slate-300 backdrop-blur">
            <b>W A S D</b> move · <b>Mouse</b> look · <b>Shift</b> sprint · <b>Space</b> jump · <b>E</b> interact · <b>Esc</b> release mouse · <b>Wheel</b> zoom
            <div className="mt-1 text-slate-400">Rocket Parts Library: walk to the glowing console by the pad and press E.</div>
          </div>
        )}
      </div>

      {/* Left: parts library */}
      {builderOpen && (
        <div className="absolute bottom-[6.75rem] left-2 top-[5.2rem] z-10 w-[18.5rem] lg:bottom-[4.5rem]">
          <PartsLibrary
            design={design}
            onChange={updateDesign}
            stageIdx={Math.min(stageIdx, design.stages.length - 1)}
            onStageIdx={setStageIdx}
            highlight={highlight}
            onHighlight={setHighlight}
            issues={issues}
            onClose={closeBuilder}
          />
        </div>
      )}

      {/* Right: persistent information panel (or compact price dock) */}
      <div className="absolute bottom-[6.75rem] right-2 top-2 z-10 w-[17.5rem] lg:bottom-[4.5rem]">
        {panelOpen ? (
          <InfoPanel
            price={price}
            priceFeed={priceFeed}
            priceError={priceError}
            location={location}
            onChangeLocation={() => setPicker(true)}
            weather={weather}
            weatherOn={weatherOn}
            onToggleWeather={toggleWeather}
            now={now}
            readiness={readiness}
            checked={checked}
            onRunCheck={runCheck}
            onLaunch={() => launch(null)}
            onOverride={() => setOverrideOpen(true)}
            launchBusy={phase !== "explore"}
            onCollapse={() => setPanelOpen(false)}
          />
        ) : (
          <div className="flex justify-end">
            <PriceBadge price={price} onExpand={() => setPanelOpen(true)} />
          </div>
        )}
      </div>

      {/* Bottom: telemetry */}
      <div className="absolute inset-x-2 bottom-2 z-10">
        <TelemetryBar t={t} />
      </div>

      {/* Center overlays */}
      {phase === "explore" && near && !builderOpen && (
        <div className="pointer-events-none absolute left-1/2 top-[60%] z-10 -translate-x-1/2 rounded-lg bg-slate-950/85 px-4 py-2 text-sm font-semibold text-sky-200 shadow-lg">
          Press <kbd className="rounded bg-slate-700 px-1.5">E</kbd> to Open Rocket Builder
        </div>
      )}
      {phase === "explore" && cameraMode === "third" && !locked && !builderOpen && (
        <div className="pointer-events-none absolute bottom-[7.25rem] left-2 z-10 rounded bg-slate-950/70 px-3 py-1 text-[11px] text-slate-300 lg:bottom-[5rem]">
          Click the view to look around with the mouse · Esc releases the pointer
        </div>
      )}
      {phase === "countdown" && (
        <div className="pointer-events-none absolute left-1/2 top-[30%] z-10 -translate-x-1/2 text-center">
          <div className="text-6xl font-black tabular-nums text-white drop-shadow">T−{countdown}</div>
          {run === null && <div className="text-xs text-slate-300">Flight computed by the physics core · engines arming</div>}
        </div>
      )}
      {phase === "flight" && (
        <div className="absolute left-1/2 top-3 z-10 flex -translate-x-1/2 items-center gap-1 rounded-lg bg-slate-950/80 px-2 py-1 text-[11px]">
          {run?.overridden && <span className="mr-1 rounded bg-amber-500 px-1.5 font-bold text-black">TEST OVERRIDE</span>}
          <span className="text-slate-400">Time ×</span>
          {[1, 2, 5, 10].map((s) => (
            <button
              key={s}
              type="button"
              onClick={() => {
                setTimeScale(s);
                sceneRef.current?.setTimeScale(s);
              }}
              className={`rounded px-2 py-0.5 ${timeScale === s ? "bg-sky-600" : "bg-slate-800 hover:bg-slate-700"}`}
            >
              {s}
            </button>
          ))}
          <button type="button" onClick={finishFlight} className="ml-1 rounded bg-slate-800 px-2 py-0.5 hover:bg-slate-700">
            Skip to report
          </button>
        </div>
      )}

      {phase === "flight" && flightEvent && (
        <div className="pointer-events-none absolute left-1/2 top-14 z-10 w-[min(30rem,calc(100%-2rem))] -translate-x-1/2 rounded-2xl border border-white/15 bg-white/[0.06] px-4 py-2.5 text-center shadow-[0_8px_32px_rgba(0,0,0,0.35)] backdrop-blur-xl">
          <div className="text-[11px] font-semibold tracking-[0.25em] text-white">{flightEvent.title}</div>
          {flightEvent.detail && <div className="mt-1 text-[11px] leading-snug text-white/70">{flightEvent.detail}</div>}
        </div>
      )}

      {picker && <LocationPicker onPick={pickLocation} onClose={() => setPicker(false)} />}
      {overrideOpen && <OverrideDialog reasons={blockingReasons} onConfirm={() => launch(blockingReasons)} onCancel={() => setOverrideOpen(false)} />}
      {report && phase === "report" && <ReportDialog report={report} onClose={() => backToSite(false)} onRebuild={() => backToSite(true)} />}
    </div>
  );
}
