"use client";

export interface TelemetryValues {
  totalMassKg: number | null;
  fuelKg: number | null;
  thrustN: number | null;
  twr: number | null;
  altitudeM: number;
  vVertical: number;
  driftM: number;
  accel: number;
  stage: string;
  flightTimeS: number;
  status: string;
}

const dash = <span className="text-white/30">—</span>;

/** Splits "434 kg" into a bright number and a dim unit; other values pass through. */
function Value({ v }: { v: React.ReactNode }) {
  if (typeof v !== "string") return <>{v}</>;
  const m = /^(\S+)\s([A-Za-z/²%]+)$/.exec(v);
  if (!m) return <>{v}</>;
  return (
    <>
      {m[1]}
      <span className="ml-1 text-[10px] font-normal text-white/45">{m[2]}</span>
    </>
  );
}

function Cell({ label, value, wide }: { label: string; value: React.ReactNode; wide?: boolean }) {
  return (
    <div className={`min-w-0 ${wide ? "col-span-2" : ""}`}>
      <div className="truncate text-[9px] font-medium uppercase tracking-[0.2em] text-white/45">{label}</div>
      <div className="truncate font-mono text-[14px] font-light tabular-nums text-white">
        <Value v={value} />
      </div>
    </div>
  );
}

export default function TelemetryBar({ t }: { t: TelemetryValues }) {
  const alt = t.altitudeM >= 1000 ? `${(t.altitudeM / 1000).toFixed(2)} km` : `${t.altitudeM.toFixed(0)} m`;
  return (
    <div className="grid grid-cols-6 gap-x-4 gap-y-1.5 rounded-2xl border border-white/10 bg-gradient-to-b from-white/[0.08] to-white/[0.02] px-4 py-2 shadow-[0_8px_32px_rgba(0,0,0,0.35)] backdrop-blur-xl lg:grid-cols-12">
      <Cell label="Total mass" value={t.totalMassKg === null ? dash : `${t.totalMassKg.toFixed(0)} kg`} />
      <Cell label="Fuel remaining" value={t.fuelKg === null ? dash : `${t.fuelKg.toFixed(0)} kg`} />
      <Cell label="Engine thrust" value={t.thrustN === null ? dash : `${(t.thrustN / 1000).toFixed(1)} kN`} />
      <Cell label="TWR" value={t.twr === null ? dash : t.twr.toFixed(2)} />
      <Cell label="Altitude" value={alt} />
      <Cell label="Vertical vel." value={`${t.vVertical.toFixed(0)} m/s`} />
      <Cell label="Horiz. drift" value={`${t.driftM.toFixed(0)} m`} />
      <Cell label="Acceleration" value={`${t.accel.toFixed(1)} m/s²`} />
      <Cell label="Stage" value={t.stage} />
      <Cell label="Flight time" value={`T+${t.flightTimeS.toFixed(1)} s`} />
      <Cell
        label="Mission status"
        wide
        value={
          <span className="inline-flex items-center gap-1.5 text-[11px] font-normal">
            <span className="h-1.5 w-1.5 shrink-0 rounded-full bg-sky-400 shadow-[0_0_6px_rgba(56,189,248,0.9)]" />
            {t.status}
          </span>
        }
      />
    </div>
  );
}
