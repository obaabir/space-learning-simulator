"use client";

import { emptyStage, type Issue, type RocketDesign, stagePropellant } from "@/lib/game/assembly";
import { ENGINES, FINS, MAX_STAGES, MAX_TANKS_PER_STAGE, NOSES, PAYLOADS, PROPELLANTS, type PropellantId, TANKS } from "@/lib/game/catalog";

const kN = (n: number) => `${(n / 1000).toFixed(n < 10_000 ? 1 : 0)} kN`;
const usdK = (n: number) => `$${Math.round(n / 1000).toLocaleString()}k`;

function Card({
  title,
  lines,
  installed,
  action,
  onAction,
  onSelect,
  selected,
  disabled,
}: {
  title: string;
  lines: string[];
  installed?: boolean;
  action: string;
  onAction: () => void;
  onSelect?: () => void;
  selected?: boolean;
  disabled?: boolean;
}) {
  return (
    <div
      className={`rounded-md border p-2 text-[11px] ${selected ? "border-sky-400 bg-sky-950/60" : installed ? "border-emerald-700 bg-emerald-950/30" : "border-slate-700 bg-slate-900/60"}`}
      onClick={onSelect}
    >
      <div className="flex items-start justify-between gap-2">
        <div className="font-semibold text-slate-100">{title}</div>
        <button
          type="button"
          disabled={disabled}
          onClick={(e) => {
            e.stopPropagation();
            onAction();
          }}
          className={`shrink-0 rounded px-1.5 py-0.5 text-[10px] font-bold ${installed ? "bg-emerald-700 text-white" : "bg-sky-600 text-white hover:bg-sky-500"} disabled:opacity-40`}
        >
          {action}
        </button>
      </div>
      {lines.map((l) => (
        <div key={l} className="text-slate-400">
          {l}
        </div>
      ))}
    </div>
  );
}

function Section({ title, children }: { title: string; children: React.ReactNode }) {
  return (
    <section className="space-y-1.5">
      <h3 className="text-[10px] font-bold uppercase tracking-wider text-slate-400">{title}</h3>
      {children}
    </section>
  );
}

export default function PartsLibrary({
  design,
  onChange,
  stageIdx,
  onStageIdx,
  highlight,
  onHighlight,
  issues,
  onClose,
}: {
  design: RocketDesign;
  onChange: (d: RocketDesign) => void;
  stageIdx: number;
  onStageIdx: (k: number) => void;
  highlight: string | null;
  onHighlight: (key: string | null) => void;
  issues: Issue[];
  onClose: () => void;
}) {
  const stage = design.stages[stageIdx];
  const setStage = (patch: Partial<typeof stage>) =>
    onChange({ ...design, stages: design.stages.map((s, k) => (k === stageIdx ? { ...s, ...patch } : s)) });
  const prop = stage ? stagePropellant(stage) : null;

  return (
    <div className="flex h-full flex-col rounded-lg border border-slate-700/70 bg-slate-950/85 backdrop-blur">
      <div className="flex items-center justify-between border-b border-slate-800 px-3 py-2">
        <div>
          <div className="text-xs font-bold tracking-wide">ROCKET PARTS LIBRARY</div>
          <div className="text-[10px] text-slate-400">Snap-fit assembly · changes update the 3D rocket instantly</div>
        </div>
        <button type="button" onClick={onClose} className="rounded bg-slate-800 px-2 py-1 text-[10px] hover:bg-slate-700">
          Close ✕
        </button>
      </div>

      <div className="flex gap-1 border-b border-slate-800 px-2 py-1.5">
        {design.stages.map((_, k) => (
          <button
            key={k}
            type="button"
            onClick={() => onStageIdx(k)}
            className={`rounded px-2 py-1 text-[11px] ${k === stageIdx ? "bg-sky-600 text-white" : "bg-slate-800 text-slate-300 hover:bg-slate-700"}`}
          >
            Stage {k + 1}
          </button>
        ))}
        <button
          type="button"
          disabled={design.stages.length >= MAX_STAGES}
          onClick={() => {
            onChange({ ...design, stages: [...design.stages, emptyStage()] });
            onStageIdx(design.stages.length);
          }}
          className="rounded bg-slate-800 px-2 py-1 text-[11px] text-emerald-300 hover:bg-slate-700 disabled:opacity-30"
        >
          + Stage
        </button>
        <button
          type="button"
          disabled={design.stages.length <= 1}
          onClick={() => {
            onChange({ ...design, stages: design.stages.filter((_, k) => k !== stageIdx) });
            onStageIdx(Math.max(0, stageIdx - 1));
          }}
          className="ml-auto rounded bg-slate-800 px-2 py-1 text-[11px] text-red-300 hover:bg-slate-700 disabled:opacity-30"
        >
          − Remove stage
        </button>
      </div>

      <div className="min-h-0 flex-1 space-y-3 overflow-y-auto p-2.5">
        {stage && (
          <>
            <Section title={`Stage ${stageIdx + 1} · Engine`}>
              {ENGINES.map((e) => {
                const installed = stage.engineId === e.id;
                return (
                  <Card
                    key={e.id}
                    title={e.name}
                    lines={[
                      `${e.type} · ${PROPELLANTS[e.propellant].name}`,
                      `Thrust ${kN(e.thrustSlN)} SL / ${kN(e.thrustVacN)} vac · Isp ${e.ispSlS}/${e.ispVacS} s`,
                      `Dry ${e.dryMassKg} kg · throttle ${e.minThrottle >= 1 ? "fixed 100 %" : `${Math.round(e.minThrottle * 100)}–100 %`} · ${usdK(e.costUsd)}`,
                      ...(e.integralPropellantKg ? [`Integral grain ${e.integralPropellantKg} kg`] : []),
                    ]}
                    installed={installed}
                    selected={installed && highlight === `s${stageIdx}-engine`}
                    action={installed ? "REMOVE" : stage.engineId ? "REPLACE" : "ADD TO ROCKET"}
                    onSelect={() => installed && onHighlight(`s${stageIdx}-engine`)}
                    onAction={() => {
                      if (installed) {
                        setStage({ engineId: null });
                        onHighlight(null);
                        return;
                      }
                      setStage({
                        engineId: e.id,
                        ...(e.propellant === "solid"
                          ? { propellantId: "solid" as PropellantId, tankIds: [] }
                          : stage.propellantId === "solid"
                            ? { propellantId: e.propellant }
                            : {}),
                      });
                      onHighlight(`s${stageIdx}-engine`);
                    }}
                  />
                );
              })}
            </Section>

            <Section title="Propellant system">
              <div className="grid grid-cols-2 gap-1">
                {(Object.keys(PROPELLANTS) as PropellantId[]).map((id) => (
                  <button
                    key={id}
                    type="button"
                    onClick={() => setStage({ propellantId: id })}
                    className={`rounded border px-1.5 py-1 text-left text-[10px] ${stage.propellantId === id ? "border-sky-400 bg-sky-950/60" : "border-slate-700 bg-slate-900/60 hover:border-slate-500"}`}
                  >
                    {PROPELLANTS[id].name}
                  </button>
                ))}
              </div>
              <p className="text-[10px] text-slate-500">{PROPELLANTS[stage.propellantId].note}</p>
            </Section>

            <Section title={`Fuel tanks (${stage.tankIds.length}/${MAX_TANKS_PER_STAGE})`}>
              {TANKS.map((t) => (
                <Card
                  key={t.id}
                  title={`${t.size} tank`}
                  lines={[
                    `${t.volumeM3} m³ · dry ${t.dryMassKg} kg · Al-alloy 80 % / CFRP 15 % / Ti 5 %`,
                    `Fabrication ${usdK(t.fabricationUsd)} + materials`,
                  ]}
                  action="ADD TO ROCKET"
                  disabled={stage.tankIds.length >= MAX_TANKS_PER_STAGE}
                  onAction={() => {
                    setStage({ tankIds: [...stage.tankIds, t.id] });
                    onHighlight(`s${stageIdx}-tank-${stage.tankIds.length}`);
                  }}
                />
              ))}
              {stage.tankIds.map((id, i) => (
                <div
                  key={i}
                  className={`flex items-center justify-between rounded px-2 py-1 text-[11px] ${highlight === `s${stageIdx}-tank-${i}` ? "bg-sky-900/70" : "bg-slate-800/70"}`}
                  onClick={() => onHighlight(`s${stageIdx}-tank-${i}`)}
                >
                  <span>
                    Installed: {TANKS.find((t) => t.id === id)?.size} tank #{i + 1}
                  </span>
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setStage({ tankIds: stage.tankIds.filter((_, j) => j !== i) });
                      onHighlight(null);
                    }}
                    className="text-red-300 hover:text-red-200"
                  >
                    Remove ✕
                  </button>
                </div>
              ))}
              <label className="block pt-1 text-[11px]">
                <div className="flex justify-between">
                  <span className="text-slate-300">Fuel load</span>
                  <span className="font-mono">{Math.round(stage.fuelLoad * 100)} %</span>
                </div>
                <input
                  type="range"
                  min={0}
                  max={100}
                  value={Math.round(stage.fuelLoad * 100)}
                  disabled={stage.propellantId === "solid"}
                  onChange={(e) => setStage({ fuelLoad: Number(e.target.value) / 100 })}
                  className="w-full accent-sky-400 disabled:opacity-40"
                />
              </label>
              {prop && (
                <p className="text-[10px] text-slate-400">
                  Loaded {prop.total.toFixed(0)} kg
                  {prop.fuel > 0 && ` (fuel ${prop.fuel.toFixed(0)} kg + oxidiser ${prop.oxidizer.toFixed(0)} kg, O/F ${PROPELLANTS[stage.propellantId].mixtureRatio})`} of{" "}
                  {prop.capacity.toFixed(0)} kg capacity
                </p>
              )}
            </Section>
          </>
        )}

        <Section title="Payload">
          {PAYLOADS.map((p) => {
            const installed = design.payloadId === p.id;
            return (
              <Card
                key={p.id}
                title={p.name}
                lines={[`${p.massKg} kg · ${usdK(p.costUsd)} · ${p.description}`]}
                installed={installed}
                selected={installed && highlight === "payload"}
                action={installed ? "REMOVE" : design.payloadId ? "REPLACE" : "ADD TO ROCKET"}
                onSelect={() => installed && onHighlight("payload")}
                onAction={() => {
                  onChange({ ...design, payloadId: installed ? null : p.id });
                  onHighlight(installed ? null : "payload");
                }}
              />
            );
          })}
        </Section>

        <Section title="Nose cone">
          {NOSES.map((n) => {
            const installed = design.noseId === n.id;
            return (
              <Card
                key={n.id}
                title={n.name}
                lines={[`Cd ${n.cd} · ${n.massKg} kg · ${n.lengthM} m`]}
                installed={installed}
                selected={installed && highlight === "nose"}
                action={installed ? "REMOVE" : design.noseId ? "REPLACE" : "ADD TO ROCKET"}
                onSelect={() => installed && onHighlight("nose")}
                onAction={() => {
                  onChange({ ...design, noseId: installed ? null : n.id });
                  onHighlight(installed ? null : "nose");
                }}
              />
            );
          })}
        </Section>

        <Section title="Fins">
          {FINS.map((f) => {
            const installed = design.finsId === f.id;
            return (
              <Card
                key={f.id}
                title={f.name}
                lines={[f.id === "none" ? "No drag or mass penalty; low passive stability in gusts." : `+Cd ${f.cdAdd} · ${f.massKg} kg · stability ${f.stability}`]}
                installed={installed}
                selected={installed && highlight === "fins"}
                action={installed ? "INSTALLED" : "SELECT"}
                onSelect={() => installed && f.id !== "none" && onHighlight("fins")}
                onAction={() => {
                  onChange({ ...design, finsId: f.id });
                  onHighlight(f.id === "none" ? null : "fins");
                }}
              />
            );
          })}
        </Section>

        <Section title="Engine throttle (all stages)">
          <label className="block text-[11px]">
            <div className="flex justify-between">
              <span className="text-slate-300">Commanded throttle</span>
              <span className="font-mono">{Math.round(design.throttle * 100)} %</span>
            </div>
            <input
              type="range"
              min={30}
              max={100}
              value={Math.round(design.throttle * 100)}
              onChange={(e) => onChange({ ...design, throttle: Number(e.target.value) / 100 })}
              className="w-full accent-sky-400"
            />
          </label>
        </Section>

        <Section title="Validation">
          {issues.length === 0 && <p className="text-[11px] text-emerald-400">✓ Configuration valid.</p>}
          {issues.map((i, k) => (
            <p
              key={k}
              onClick={() => i.part && onHighlight(i.part)}
              className={`cursor-default rounded px-2 py-1 text-[11px] ${i.level === "error" ? "bg-red-950/70 text-red-200" : "bg-amber-950/60 text-amber-200"}`}
            >
              {i.level === "error" ? "✖ " : "⚠ "}
              {i.message}
            </p>
          ))}
        </Section>
      </div>
    </div>
  );
}
