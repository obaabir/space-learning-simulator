// Rocket assembly state, validation and derived (never hand-edited) data.
// Masses here are bookkeeping from the catalog; performance numbers (TWR,
// Δv, flight) come from the Rust physics core via lib/game/flight.ts.

import {
  BODY_DIAMETER_M,
  bulkDensity,
  engineById,
  finsById,
  type FinsId,
  MAX_STAGES,
  MAX_TANKS_PER_STAGE,
  noseById,
  payloadById,
  PROPELLANTS,
  type PropellantId,
  REFERENCE_AREA_M2,
  STAGE_STRUCTURE,
  tankById,
  type TankPart,
} from "./catalog";

export interface StageDesign {
  engineId: string | null;
  propellantId: PropellantId;
  tankIds: TankPart["id"][];
  /** Fraction of tank capacity loaded (liquid stages). */
  fuelLoad: number;
}

export interface RocketDesign {
  stages: StageDesign[];
  payloadId: string | null;
  noseId: string | null;
  finsId: FinsId;
  /** Commanded throttle for all stages (clamped to each engine's range). */
  throttle: number;
}

export const DEFAULT_DESIGN: RocketDesign = {
  stages: [{ engineId: "talon-k30", propellantId: "kerolox", tankIds: ["tank-m"], fuelLoad: 1 }],
  payloadId: "test",
  noseId: "ogive",
  finsId: "small",
  throttle: 1,
};

export const emptyStage = (): StageDesign => ({ engineId: null, propellantId: "kerolox", tankIds: [], fuelLoad: 1 });

export interface Issue {
  level: "error" | "warning";
  message: string;
  /** Part key to highlight, e.g. "s0-engine", "s1-tank-0", "nose". */
  part?: string;
}

/** Loaded propellant split for one stage [kg]. */
export interface StagePropellant {
  total: number;
  fuel: number;
  oxidizer: number;
  capacity: number;
}

export function stagePropellant(s: StageDesign): StagePropellant {
  const engine = engineById(s.engineId);
  const prop = PROPELLANTS[s.propellantId];
  if (engine?.integralPropellantKg) {
    return { total: engine.integralPropellantKg, fuel: 0, oxidizer: 0, capacity: engine.integralPropellantKg };
  }
  if (!prop.liquid) return { total: 0, fuel: 0, oxidizer: 0, capacity: 0 };
  const volume = s.tankIds.reduce((v, id) => v + (tankById(id)?.volumeM3 ?? 0), 0);
  const capacity = volume * bulkDensity(prop);
  const total = capacity * s.fuelLoad;
  const r = prop.mixtureRatio;
  return { total, fuel: total / (1 + r), oxidizer: (total * r) / (1 + r), capacity };
}

export function validate(d: RocketDesign): Issue[] {
  const out: Issue[] = [];
  if (d.stages.length === 0) out.push({ level: "error", message: "Add at least one stage." });
  if (d.stages.length > MAX_STAGES) out.push({ level: "error", message: `At most ${MAX_STAGES} stages are supported.` });
  d.stages.forEach((s, k) => {
    const name = `Stage ${k + 1}`;
    const engine = engineById(s.engineId);
    const prop = PROPELLANTS[s.propellantId];
    if (!engine) {
      out.push({ level: "error", message: `${name}: no engine installed.`, part: `s${k}-engine` });
      return;
    }
    if (engine.propellant !== s.propellantId) {
      out.push({
        level: "error",
        message: `${name}: ${engine.name} burns ${PROPELLANTS[engine.propellant].name}, but the stage is set up for ${prop.name}. Selected engine is incompatible with the propellant.`,
        part: `s${k}-engine`,
      });
    }
    if (engine.propellant === "solid") {
      if (s.tankIds.length > 0) {
        out.push({ level: "error", message: `${name}: solid motors carry their own propellant. Remove the liquid tanks.`, part: `s${k}-tank-0` });
      }
    } else {
      if (s.tankIds.length === 0) out.push({ level: "error", message: `${name}: a liquid engine needs at least one tank.`, part: `s${k}-engine` });
      if (s.fuelLoad <= 0) out.push({ level: "error", message: `${name}: tanks are empty (fuel load 0 %).`, part: `s${k}-tank-0` });
    }
    if (s.tankIds.length > MAX_TANKS_PER_STAGE) out.push({ level: "error", message: `${name}: at most ${MAX_TANKS_PER_STAGE} tanks per stage.` });
    if (k === 0 && engine.vacuumOptimised) {
      out.push({
        level: "warning",
        message: `${name}: ${engine.name} has a vacuum nozzle and only ${engine.thrustSlN / 1000} kN at sea level.`,
        part: `s${k}-engine`,
      });
    }
    if (d.throttle < engine.minThrottle) {
      out.push({
        level: "warning",
        message: `${name}: ${engine.name} cannot throttle below ${Math.round(engine.minThrottle * 100)} %; it will run at that minimum.`,
      });
    }
  });
  if (!noseById(d.noseId)) out.push({ level: "error", message: "Install a nose cone.", part: "nose" });
  if (!payloadById(d.payloadId)) out.push({ level: "warning", message: "No payload installed: the flight carries no mission hardware.", part: "payload" });
  return out;
}

export const hasErrors = (issues: Issue[]) => issues.some((i) => i.level === "error");

/** Rust `VehicleSpec` for the physics core. */
export function toVehicleSpec(d: RocketDesign) {
  const stages = d.stages
    .map((s, k) => {
      const engine = engineById(s.engineId);
      if (!engine) return null;
      const tankMass = s.tankIds.reduce((m, id) => m + (tankById(id)?.dryMassKg ?? 0), 0);
      return {
        name: `Stage ${k + 1}`,
        engine: {
          thrust_sl_n: engine.thrustSlN,
          thrust_vac_n: engine.thrustVacN,
          isp_sl_s: engine.ispSlS,
          isp_vac_s: engine.ispVacS,
          mass_kg: engine.dryMassKg,
          min_throttle: engine.minThrottle,
        },
        structure_mass_kg: tankMass + STAGE_STRUCTURE.massKg + (k > 0 ? STAGE_STRUCTURE.interstageMassKg : 0),
        propellant_kg: stagePropellant(s).total,
        length_m: stageLength(s),
        diameter_m: BODY_DIAMETER_M,
      };
    })
    .filter((s) => s !== null);
  const nose = noseById(d.noseId);
  const payload = payloadById(d.payloadId);
  const fins = finsById(d.finsId);
  return {
    stages,
    top_mass_kg: (payload?.massKg ?? 0) + (nose?.massKg ?? 0),
    fin_mass_kg: fins.massKg,
    cd0: (nose?.cd ?? 0.5) + fins.cdAdd + 0.02 * Math.max(0, d.stages.length - 1),
    reference_area_m2: REFERENCE_AREA_M2,
  };
}

/** Throttle actually used: the commanded value, but not below the first-stage engine's minimum. */
export function effectiveThrottle(d: RocketDesign): number {
  const e = engineById(d.stages[0]?.engineId ?? null);
  return Math.max(d.throttle, e?.minThrottle ?? 0);
}

// ------------------------------------------------------------------ 3D layout

const TANK_DOME_M = 0.12;

export function tankLength(t: TankPart): number {
  return t.volumeM3 / (Math.PI * (BODY_DIAMETER_M / 2) ** 2) + TANK_DOME_M;
}

export function stageLength(s: StageDesign): number {
  const engine = engineById(s.engineId);
  const tanks = s.tankIds.reduce((l, id) => l + (tankById(id) ? tankLength(tankById(id)!) : 0), 0);
  return (engine?.lengthM ?? 0.6) + tanks + STAGE_STRUCTURE.lengthM;
}

export interface LayoutPart {
  key: string;
  kind: "engine" | "solid" | "tank" | "structure" | "payload" | "nose" | "fins";
  stage: number; // −1 = top assembly (payload, nose)
  y0: number;
  length: number;
  radius: number;
  shape?: "ogive" | "cone" | "blunt";
  propellant?: PropellantId;
  fins?: FinsId;
  label: string;
}

/** Bottom-to-top stack of parts (metres above the launch mount). */
export function layout(d: RocketDesign): { parts: LayoutPart[]; height: number } {
  const r = BODY_DIAMETER_M / 2;
  const parts: LayoutPart[] = [];
  let y = 0;
  d.stages.forEach((s, k) => {
    const engine = engineById(s.engineId);
    const engLen = engine?.lengthM ?? 0.6;
    const solid = engine?.propellant === "solid";
    parts.push({
      key: `s${k}-engine`,
      kind: solid ? "solid" : "engine",
      stage: k,
      y0: y,
      length: engLen,
      radius: r,
      propellant: s.propellantId,
      label: engine?.name ?? "Engine slot (empty)",
    });
    if (k === 0 && d.finsId !== "none") {
      parts.push({ key: "fins", kind: "fins", stage: 0, y0: y, length: Math.min(1.0, engLen + 0.4), radius: r, fins: d.finsId, label: finsById(d.finsId).name });
    }
    y += engLen;
    s.tankIds.forEach((id, i) => {
      const t = tankById(id)!;
      const len = tankLength(t);
      parts.push({ key: `s${k}-tank-${i}`, kind: "tank", stage: k, y0: y, length: len, radius: r, propellant: s.propellantId, label: `${t.name}` });
      y += len;
    });
    parts.push({ key: `s${k}-structure`, kind: "structure", stage: k, y0: y, length: STAGE_STRUCTURE.lengthM, radius: r, label: k > 0 ? "Interstage & avionics" : "Avionics bay" });
    y += STAGE_STRUCTURE.lengthM;
  });
  const payload = payloadById(d.payloadId);
  if (payload) {
    parts.push({ key: "payload", kind: "payload", stage: -1, y0: y, length: payload.lengthM, radius: r, label: payload.name });
    y += payload.lengthM;
  }
  const nose = noseById(d.noseId);
  if (nose) {
    parts.push({ key: "nose", kind: "nose", stage: -1, y0: y, length: nose.lengthM, radius: r, shape: nose.shape, label: `${nose.name} nose cone` });
    y += nose.lengthM;
  }
  return { parts, height: y };
}
