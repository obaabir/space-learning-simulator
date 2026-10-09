"use client";

import dynamic from "next/dynamic";
import Link from "next/link";
import { Fragment, useEffect, useRef, useState } from "react";

import Equation from "@/components/Equation";
import type { WalkInput } from "@/lib/launchsite/character";
import { PLACEMENTS, SITE, VEHICLES, type VehicleSpec } from "@/lib/launchsite/company";
import { loadSpaceCore } from "@/lib/spaceCore";

import Joystick from "./Joystick";
import type { SiteMode } from "./LaunchSiteView";

const MOVE_KEYS = new Set(["w", "a", "s", "d", "arrowup", "arrowdown", "arrowleft", "arrowright", "shift"]);

const LaunchSiteView = dynamic(
  async () => {
    (window as unknown as { CESIUM_BASE_URL: string }).CESIUM_BASE_URL = "/cesium";
    return import("./LaunchSiteView");
  },
  { ssr: false, loading: () => <div className="grid h-full place-items-center text-slate-400">Loading Earth…</div> },
);

interface Performance {
  liftoff_mass_kg: number;
  liftoff_thrust_n: number;
  thrust_to_weight: number;
  stages: { name: string; delta_v: number; isp_s: number }[];
  total_delta_v: number;
  required_delta_v: number;
  margin: number;
  reaches_orbit: boolean;
  equation: string;
}

/** LEO target and loss budget used for every vehicle card. */
const LEO_ALTITUDE_M = 200e3;
const LOSSES_MS = 1600;

const t = (kg: number) => `${(kg / 1000).toLocaleString(undefined, { maximumFractionDigits: 0 })} t`;

function VehicleCard({ v }: { v: VehicleSpec }) {
  const [perf, setPerf] = useState<Performance | null>(null);
  useEffect(() => {
    let live = true;
    loadSpaceCore().then((core) => {
      const p = JSON.parse(
        core.vehicle_performance(JSON.stringify({ stages: v.stages, payload_kg: v.payload_kg }), LEO_ALTITUDE_M, SITE.lat, LOSSES_MS),
      ) as Performance;
      if (live) setPerf(p);
    });
    return () => {
      live = false;
    };
  }, [v]);

  const rows: [string, string][] = [
    ["Height × diameter", `${v.height_m} m × ${v.diameter_m} m`],
    ["Propellants", v.propellants],
    ["Engines", `${v.stages.map((s) => s.engines).join(" + ")} × ${v.engine}`],
    ["Payload to LEO", t(v.payload_kg)],
    ["Reuse", v.reuse],
  ];
  return (
    <div className="space-y-3">
      <div>
        <h3 className="text-lg font-semibold">{v.name}</h3>
        <p className="text-xs text-slate-400">{v.tagline}</p>
      </div>
      <table className="w-full text-xs">
        <tbody>
          {rows.map(([k, val]) => (
            <tr key={k} className="border-t border-slate-800 align-top">
              <td className="py-1 pr-2 text-slate-400">{k}</td>
              <td className="py-1 text-slate-100">{val}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {perf && (
        <div className="space-y-2 rounded-md border border-slate-800 bg-slate-900/60 p-2 text-xs">
          <div className="text-[11px] font-semibold uppercase tracking-wider text-slate-400">Physics check (space_core)</div>
          <div className="grid grid-cols-2 gap-1 font-mono">
            <span className="text-slate-400">Liftoff mass</span>
            <span>{t(perf.liftoff_mass_kg)}</span>
            <span className="text-slate-400">Liftoff thrust</span>
            <span>{(perf.liftoff_thrust_n / 1e6).toFixed(1)} MN</span>
            <span className="text-slate-400">Thrust / weight</span>
            <span>{perf.thrust_to_weight.toFixed(2)}</span>
            {perf.stages.map((s) => (
              <Fragment key={s.name}>
                <span className="text-slate-400">Δv {s.name.replace(v.name + " ", "")}</span>
                <span>{(s.delta_v / 1000).toFixed(2)} km/s</span>
              </Fragment>
            ))}
            <span className="text-slate-400">Needed for LEO</span>
            <span>{(perf.required_delta_v / 1000).toFixed(2)} km/s</span>
            <span className="text-slate-400">Margin</span>
            <span className={perf.margin >= 0 ? "text-lime-400" : "text-red-400"}>{(perf.margin / 1000).toFixed(2)} km/s</span>
          </div>
          <Equation block tex={perf.equation} />
          <p className="text-[10px] text-slate-500">
            Ideal stage Δv with the full payload, 200 km orbit, 1.6 km/s gravity + drag losses, minus Earth&apos;s rotation at {SITE.lat}°N. Reusable
            vehicles spend part of this margin on landing.
          </p>
        </div>
      )}
    </div>
  );
}

export default function LaunchSite({
  initialView = "earth",
  initialFocus = null,
}: {
  initialView?: SiteMode;
  initialFocus?: string | null;
}) {
  const [mode, setMode] = useState<SiteMode>(initialView);
  const [panelOpen, setPanelOpen] = useState(true);
  const [selected, setSelected] = useState<string | null>(
    initialFocus && PLACEMENTS.some((p) => p.id === initialFocus) ? initialFocus : null,
  );
  const [walking, setWalking] = useState(false);
  const [running, setRunning] = useState(false);
  const walkInput = useRef<WalkInput>({ joyX: 0, joyY: 0, keys: new Set(), run: false, jump: false });

  // Keyboard: WASD / arrows to move, Shift to run, Space to jump.
  useEffect(() => {
    if (!walking) return;
    const input = walkInput.current;
    const down = (e: KeyboardEvent) => {
      const k = e.key.toLowerCase();
      if (k === " ") {
        input.jump = true;
        e.preventDefault();
      } else if (MOVE_KEYS.has(k)) {
        input.keys.add(k);
        if (k.startsWith("arrow")) e.preventDefault();
      }
    };
    const up = (e: KeyboardEvent) => input.keys.delete(e.key.toLowerCase());
    const clear = () => input.keys.clear();
    window.addEventListener("keydown", down);
    window.addEventListener("keyup", up);
    window.addEventListener("blur", clear);
    return () => {
      window.removeEventListener("keydown", down);
      window.removeEventListener("keyup", up);
      window.removeEventListener("blur", clear);
      clear();
    };
  }, [walking]);

  const toggleRun = () => {
    walkInput.current.run = !running;
    setRunning(!running);
  };

  const placement = PLACEMENTS.find((p) => p.id === selected);
  const vehicle = selected === "halcyon" || selected === "meridian" ? VEHICLES[selected] : null;

  return (
    <div className="relative h-dvh w-full bg-black text-slate-100">
      <LaunchSiteView
        mode={mode}
        focus={selected}
        onMarkerClick={() => {
          setSelected(null);
          setMode("site");
        }}
        onSelect={setSelected}
        walk={walking && mode === "site"}
        walkInput={walkInput}
      />

      <div className="pointer-events-none absolute inset-x-0 top-0 flex items-start gap-3 p-3">
        <div className="pointer-events-auto rounded-lg bg-slate-950/85 px-4 py-2 backdrop-blur">
          <div className="text-sm font-semibold">{mode === "earth" ? "Find the launch site" : SITE.name}</div>
          <div className="text-xs text-slate-400">
            {mode === "earth" ? "Click the orange marker in Texas" : `${SITE.company} · ${SITE.county} · ${SITE.lat}°N ${Math.abs(SITE.lon)}°W`}
          </div>
        </div>
        <div className="pointer-events-auto ml-auto flex gap-2">
          {mode === "site" && (
            <button
              type="button"
              onClick={() => {
                setWalking(!walking);
                if (!walking) setPanelOpen(false);
              }}
              className={`rounded-md px-3 py-1.5 text-xs font-semibold ${walking ? "bg-amber-600 text-white hover:bg-amber-500" : "bg-blue-700 text-white hover:bg-blue-600"}`}
            >
              {walking ? "■ Stop walking" : "🚶 Walk around"}
            </button>
          )}
          {mode === "site" && (
            <button
              type="button"
              onClick={() => setPanelOpen(!panelOpen)}
              className="rounded-md bg-slate-950/85 px-3 py-1.5 text-xs text-slate-200 hover:bg-slate-800"
            >
              {panelOpen ? "Hide info" : "Show info"}
            </button>
          )}
          {mode === "site" && (
            <button
              type="button"
              onClick={() => {
                setSelected(null);
                setWalking(false);
                setMode("earth");
              }}
              className="rounded-md bg-slate-950/85 px-3 py-1.5 text-xs text-slate-200 hover:bg-slate-800"
            >
              ← Back to Earth
            </button>
          )}
          <Link href="/" className="rounded-md bg-slate-950/85 px-3 py-1.5 text-xs text-slate-200 hover:bg-slate-800">
            Mission designer
          </Link>
        </div>
      </div>

      {mode === "site" && walking && (
        <>
          <div className="absolute bottom-6 left-6">
            <Joystick
              onChange={(x, y) => {
                walkInput.current.joyX = x;
                walkInput.current.joyY = y;
              }}
            />
          </div>
          <div className="absolute bottom-8 right-6 flex items-end gap-3">
            <button
              type="button"
              onClick={toggleRun}
              className={`h-16 w-16 rounded-full border-2 text-xs font-bold ${running ? "border-amber-300 bg-amber-500 text-white" : "border-white/40 bg-slate-950/60 text-white"}`}
            >
              RUN
            </button>
            <button
              type="button"
              onPointerDown={() => (walkInput.current.jump = true)}
              className="h-20 w-20 rounded-full border-2 border-white/40 bg-slate-950/60 text-sm font-bold text-white active:bg-blue-700"
            >
              JUMP
            </button>
          </div>
          <div className="pointer-events-none absolute bottom-2 left-1/2 hidden -translate-x-1/2 rounded-md bg-slate-950/70 px-3 py-1 text-[11px] text-slate-300 md:block">
            Joystick or W A S D / arrows · Shift run · Space jump · drag to look · scroll to zoom
          </div>
        </>
      )}

      {mode === "site" && panelOpen && (
        <aside className="absolute bottom-3 right-3 top-16 w-[22rem] max-w-[calc(100%-1.5rem)] space-y-4 overflow-y-auto rounded-lg bg-slate-950/90 p-4 backdrop-blur">
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <span className="grid h-8 w-8 place-items-center rounded-md bg-blue-800 text-sm font-bold">C</span>
              <div>
                <h2 className="text-base font-semibold leading-tight">{SITE.company}</h2>
                <p className="text-[11px] text-slate-400">Fictional company · launch site and vehicles are original designs</p>
              </div>
            </div>
          </div>

          {vehicle ? (
            <VehicleCard v={vehicle} />
          ) : placement ? (
            <div className="space-y-1">
              <h3 className="text-base font-semibold">{placement.label}</h3>
              <p className="text-sm text-slate-300">{placement.info}</p>
            </div>
          ) : (
            <p className="text-sm text-slate-300">
              A coastal launch complex on the Texas Gulf coast. Rockets launch east over the Laguna Madre and the Gulf of Mexico, so spent stages
              and any failure fall over water, and they borrow Earth&apos;s rotation (about {Math.round(465 * Math.cos((SITE.lat * Math.PI) / 180))}{" "}
              m/s here). Click any rocket or building.
            </p>
          )}

          <div>
            <h4 className="mb-1 text-[11px] font-semibold uppercase tracking-wider text-slate-400">Facilities</h4>
            <ul className="space-y-1">
              {PLACEMENTS.map((p) => (
                <li key={p.id}>
                  <button
                    type="button"
                    onClick={() => setSelected(p.id)}
                    className={`w-full rounded-md px-2 py-1.5 text-left text-xs ${selected === p.id ? "bg-blue-800 text-white" : "text-slate-300 hover:bg-slate-800"}`}
                  >
                    {p.label}
                  </button>
                </li>
              ))}
            </ul>
          </div>
          <p className="text-[10px] text-slate-500">
            Ground imagery: USDA, USGS The National Map (public domain). Globe: NASA Blue Marble via GIBS. All 3D models are generated in the browser.
          </p>
        </aside>
      )}
    </div>
  );
}
