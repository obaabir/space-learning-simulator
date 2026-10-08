"use client";

import type { DesignInputs } from "@/lib/types";

interface SliderProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  unit: string;
  limit?: number;
  onChange: (v: number) => void;
}

function Slider({ label, value, min, max, step, unit, limit, onChange }: SliderProps) {
  const over = limit !== undefined && value > limit;
  return (
    <label className="block">
      <div className="flex justify-between text-xs">
        <span className="text-slate-300">{label}</span>
        <span className={over ? "font-semibold text-red-400" : "text-slate-100"}>
          {value.toLocaleString(undefined, { maximumFractionDigits: 2 })} {unit}
          {limit !== undefined && <span className="text-slate-500"> / {limit}</span>}
        </span>
      </div>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(e) => onChange(Number(e.target.value))}
        className="w-full accent-sky-400"
      />
    </label>
  );
}

function Segmented<T extends string>({
  value,
  options,
  onChange,
}: {
  value: T;
  options: { value: T; label: string }[];
  onChange: (v: T) => void;
}) {
  return (
    <div className="grid grid-flow-col rounded-md border border-slate-700 text-xs">
      {options.map((o) => (
        <button
          key={o.value}
          type="button"
          onClick={() => onChange(o.value)}
          className={`px-2 py-1.5 ${value === o.value ? "bg-sky-600 text-white" : "text-slate-300 hover:bg-slate-800"}`}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}

export default function DesignPanel({
  inputs,
  onChange,
  weatherSource,
}: {
  inputs: DesignInputs;
  onChange: (d: DesignInputs) => void;
  weatherSource: string | null;
}) {
  const set = <K extends keyof DesignInputs>(k: K, v: DesignInputs[K]) => onChange({ ...inputs, [k]: v });

  return (
    <div className="space-y-5 text-sm">
      <section className="space-y-3">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-400">Orbit</h2>
        <Slider label="Altitude" value={inputs.altitudeKm} min={80} max={1200} step={5} unit="km" onChange={(v) => set("altitudeKm", v)} />
        <Slider label="Inclination" value={inputs.inclinationDeg} min={0} max={180} step={0.05} unit="°" onChange={(v) => set("inclinationDeg", v)} />
        <Slider label="Right ascension of node" value={inputs.raanDeg} min={0} max={360} step={1} unit="°" onChange={(v) => set("raanDeg", v)} />
      </section>

      <section className="space-y-3">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-400">Payload</h2>
        <Segmented
          value={inputs.payload}
          onChange={(v) => set("payload", v)}
          options={[
            { value: "optical", label: "Optical · 30 kg · 50 W" },
            { value: "sar", label: "SAR · 220 kg · 850 W" },
          ]}
        />
        <Segmented
          value={inputs.opsMode}
          onChange={(v) => set("opsMode", v)}
          options={[
            { value: "target_only", label: "Image over target" },
            { value: "duty_cycle", label: "Fixed duty cycle" },
          ]}
        />
        {inputs.opsMode === "duty_cycle" && (
          <Slider label="Duty cycle" value={inputs.dutyCycle} min={0} max={1} step={0.05} unit="" onChange={(v) => set("dutyCycle", v)} />
        )}
      </section>

      <section className="space-y-3">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-400">Power</h2>
        <Slider label="Solar array area" value={inputs.arrayArea} min={0.25} max={4} step={0.05} unit="m²" limit={2.5} onChange={(v) => set("arrayArea", v)} />
        <Slider label="Battery capacity" value={inputs.batteryWh} min={100} max={2000} step={20} unit="Wh" limit={1200} onChange={(v) => set("batteryWh", v)} />
      </section>

      <section className="space-y-3">
        <h2 className="text-xs font-semibold uppercase tracking-wider text-slate-400">Scenario</h2>
        <Slider label="Duration" value={inputs.durationDays} min={1} max={7} step={1} unit="days" onChange={(v) => set("durationDays", v)} />
        <label className="flex items-center gap-2 text-xs text-slate-300">
          <input type="checkbox" checked={inputs.realWeather} onChange={(e) => set("realWeather", e.target.checked)} className="accent-sky-400" />
          Real June 2022 weather over Sylhet
        </label>
        {inputs.realWeather && weatherSource && (
          <p className="text-[11px] leading-snug text-slate-500">
            NASA POWER hourly cloud amount and precipitation · served from <span className="text-slate-300">{weatherSource}</span>
          </p>
        )}
      </section>
    </div>
  );
}
