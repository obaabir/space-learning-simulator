"use client";

import { useState } from "react";

import type { MissionReport } from "@/lib/game/feedback";
import { type GameLocation, type GeoResult, searchLocation } from "@/lib/game/weather";

function Modal({ title, children, onClose }: { title: string; children: React.ReactNode; onClose?: () => void }) {
  return (
    <div className="absolute inset-0 z-30 grid place-items-center bg-black/55 p-4">
      <div className="max-h-full w-full max-w-lg overflow-y-auto rounded-xl border border-slate-700 bg-slate-950 p-4 shadow-2xl">
        <div className="mb-2 flex items-center justify-between">
          <h2 className="text-sm font-bold">{title}</h2>
          {onClose && (
            <button type="button" onClick={onClose} className="rounded bg-slate-800 px-2 py-0.5 text-xs hover:bg-slate-700">
              ✕
            </button>
          )}
        </div>
        {children}
      </div>
    </div>
  );
}

export function LocationPicker({ onPick, onClose }: { onPick: (l: GameLocation) => void; onClose: () => void }) {
  const [q, setQ] = useState("");
  const [results, setResults] = useState<GeoResult[]>([]);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lat, setLat] = useState("");
  const [lon, setLon] = useState("");

  const search = async () => {
    if (q.trim().length < 2) return;
    setBusy(true);
    setError(null);
    try {
      const r = await searchLocation(q.trim());
      setResults(r);
      if (r.length === 0) setError("No places found.");
    } catch (e) {
      setError(String(e));
    } finally {
      setBusy(false);
    }
  };

  const manual = () => {
    const la = Number(lat);
    const lo = Number(lon);
    if (!Number.isFinite(la) || !Number.isFinite(lo) || Math.abs(la) > 90 || Math.abs(lo) > 180) {
      setError("Latitude must be −90…90 and longitude −180…180.");
      return;
    }
    onPick({ name: `Custom (${la.toFixed(3)}, ${lo.toFixed(3)})`, latitude: la, longitude: lo, timezone: null });
  };

  const device = () => {
    if (!navigator.geolocation) {
      setError("This browser does not support geolocation.");
      return;
    }
    setBusy(true);
    navigator.geolocation.getCurrentPosition(
      (p) => {
        setBusy(false);
        onPick({ name: "Device location", latitude: p.coords.latitude, longitude: p.coords.longitude, timezone: null });
      },
      (err) => {
        setBusy(false);
        setError(`Location permission/lookup failed: ${err.message}`);
      },
      { timeout: 10_000 },
    );
  };

  return (
    <Modal title="Select launch location" onClose={onClose}>
      <div className="space-y-3 text-xs">
        <div className="flex gap-2">
          <input
            autoFocus
            value={q}
            onChange={(e) => setQ(e.target.value)}
            onKeyDown={(e) => e.key === "Enter" && search()}
            placeholder="City or country, e.g. Dhaka"
            className="flex-1 rounded border border-slate-700 bg-slate-900 px-2 py-1.5"
          />
          <button type="button" onClick={search} disabled={busy} className="rounded bg-sky-600 px-3 font-semibold hover:bg-sky-500 disabled:opacity-40">
            Search
          </button>
        </div>
        <div className="space-y-1">
          {results.map((r, i) => (
            <button
              key={i}
              type="button"
              onClick={() => onPick({ name: [r.name, r.admin1, r.country].filter(Boolean).join(", "), latitude: r.latitude, longitude: r.longitude, timezone: r.timezone })}
              className="block w-full rounded border border-slate-800 bg-slate-900 px-2 py-1.5 text-left hover:border-sky-500"
            >
              <span className="font-semibold">{r.name}</span> <span className="text-slate-400">{[r.admin1, r.country].filter(Boolean).join(", ")}</span>
              <span className="float-right font-mono text-slate-500">
                {r.latitude.toFixed(2)}, {r.longitude.toFixed(2)} · {r.timezone}
              </span>
            </button>
          ))}
        </div>
        <div className="border-t border-slate-800 pt-2">
          <div className="mb-1 font-semibold text-slate-300">Manual coordinates</div>
          <div className="flex gap-2">
            <input value={lat} onChange={(e) => setLat(e.target.value)} placeholder="Latitude" className="w-28 rounded border border-slate-700 bg-slate-900 px-2 py-1.5" />
            <input value={lon} onChange={(e) => setLon(e.target.value)} placeholder="Longitude" className="w-28 rounded border border-slate-700 bg-slate-900 px-2 py-1.5" />
            <button type="button" onClick={manual} className="rounded bg-slate-700 px-3 hover:bg-slate-600">
              Use coordinates
            </button>
          </div>
        </div>
        <button type="button" onClick={device} disabled={busy} className="rounded bg-slate-800 px-3 py-1.5 hover:bg-slate-700 disabled:opacity-40">
          📍 Use my device location (asks permission)
        </button>
        {error && <p className="text-red-300">{error}</p>}
        <p className="text-[10px] text-slate-500">Search by Open-Meteo Geocoding (data © GeoNames, CC BY 4.0).</p>
      </div>
    </Modal>
  );
}

export function OverrideDialog({ reasons, onConfirm, onCancel }: { reasons: string[]; onConfirm: () => void; onCancel: () => void }) {
  const [ack, setAck] = useState(false);
  return (
    <Modal title="Sandbox TEST OVERRIDE" onClose={onCancel}>
      <div className="space-y-2 text-xs">
        <p className="text-amber-300">The configured simulation rules block a normal launch:</p>
        <ul className="list-disc space-y-0.5 pl-5 text-slate-300">
          {reasons.map((r, i) => (
            <li key={i}>{r}</li>
          ))}
        </ul>
        <label className="flex items-start gap-2">
          <input type="checkbox" checked={ack} onChange={(e) => setAck(e.target.checked)} className="mt-0.5" />
          <span>I understand this is a sandbox test that ignores the launch rules. It is not a safety approval of any kind.</span>
        </label>
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onCancel} className="rounded bg-slate-800 px-3 py-1.5 hover:bg-slate-700">
            Cancel
          </button>
          <button type="button" disabled={!ack} onClick={onConfirm} className="rounded bg-amber-600 px-3 py-1.5 font-bold text-black hover:bg-amber-500 disabled:opacity-40">
            Launch with TEST OVERRIDE
          </button>
        </div>
      </div>
    </Modal>
  );
}

export function ReportDialog({ report, onClose, onRebuild }: { report: MissionReport; onClose: () => void; onRebuild: () => void }) {
  return (
    <Modal title="Mission report">
      <div className="space-y-3 text-xs">
        <div className={`rounded px-3 py-2 text-sm font-bold ${report.success ? "bg-emerald-700" : "bg-red-800"}`}>{report.headline}</div>
        {report.overrideNote && <div className="rounded border border-amber-600 bg-amber-950/50 px-2 py-1 text-amber-200">{report.overrideNote}</div>}
        <table className="w-full">
          <tbody>
            {report.stats.map(([k, v]) => (
              <tr key={k} className="border-t border-slate-800">
                <td className="py-1 text-slate-400">{k}</td>
                <td className="py-1 text-right font-mono">{v}</td>
              </tr>
            ))}
          </tbody>
        </table>
        <div>
          <div className="mb-1 font-bold text-slate-300">What shaped this flight</div>
          <ul className="list-disc space-y-0.5 pl-5 text-slate-300">
            {report.factors.map((f, i) => (
              <li key={i}>{f}</li>
            ))}
          </ul>
        </div>
        <div>
          <div className="mb-1 font-bold text-slate-300">Ideas for the next attempt</div>
          <ul className="list-disc space-y-0.5 pl-5 text-sky-200">
            {report.improvements.map((f, i) => (
              <li key={i}>{f}</li>
            ))}
          </ul>
        </div>
        <p className="text-[10px] text-slate-500">Educational simulation — not a certified engineering calculation or a flight prediction.</p>
        <div className="flex justify-end gap-2">
          <button type="button" onClick={onRebuild} className="rounded bg-sky-600 px-3 py-1.5 font-semibold hover:bg-sky-500">
            Improve the design
          </button>
          <button type="button" onClick={onClose} className="rounded bg-slate-800 px-3 py-1.5 hover:bg-slate-700">
            Back to launch site
          </button>
        </div>
      </div>
    </Modal>
  );
}
