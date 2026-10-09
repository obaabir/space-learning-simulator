// "Approximate Price" estimate. Material prices come from /api/game/prices
// (Metals.Dev when configured, otherwise baseline config labelled DEMO
// ESTIMATE). Catalog items whose price already includes materials are never
// re-costed (no double counting).

import { type RocketDesign, stagePropellant } from "./assembly";
import {
  type Composition,
  engineById,
  finsById,
  INTEGRATION,
  type MaterialId,
  noseById,
  payloadById,
  PROPELLANTS,
  STAGE_STRUCTURE,
  tankById,
} from "./catalog";

export interface MaterialPrice {
  usd_per_kg: number;
  source: "live" | "baseline";
  provider: string;
  timestamp: string | null;
  note?: string;
}

export interface PriceFeed {
  currency: "USD";
  status: "LIVE" | "DELAYED" | "ESTIMATED" | "DEMO ESTIMATE";
  provider: string;
  metal_timestamp: string | null;
  fetched_at: string | null;
  setup_hint: string | null;
  materials: Record<MaterialId, MaterialPrice>;
}

export interface PriceBreakdown {
  engines: number;
  structureFabrication: number;
  rawMaterials: number;
  propellant: number;
  payload: number;
  integration: number;
  total: number;
  /** Raw-material mass priced from live data vs baseline [kg]. */
  liveMaterialKg: number;
  baselineMaterialKg: number;
  status: PriceFeed["status"] | "UNAVAILABLE";
  provider: string;
  timestamp: string | null;
}

function materialCost(massKg: number, comp: Composition, feed: PriceFeed | null, tally: { live: number; base: number }): number {
  let usd = 0;
  for (const [mat, frac] of Object.entries(comp) as [MaterialId, number][]) {
    const p = feed?.materials[mat];
    if (!p) continue;
    usd += massKg * frac * p.usd_per_kg;
    if (p.source === "live") tally.live += massKg * frac;
    else tally.base += massKg * frac;
  }
  return usd;
}

export function estimatePrice(d: RocketDesign, feed: PriceFeed | null): PriceBreakdown {
  const tally = { live: 0, base: 0 };
  let engines = 0;
  let fabrication = 0;
  let raw = 0;
  let propellant = 0;

  d.stages.forEach((s, k) => {
    const engine = engineById(s.engineId);
    if (engine) engines += engine.costUsd; // includes materials (and solid grain)
    for (const id of s.tankIds) {
      const t = tankById(id);
      if (!t) continue;
      fabrication += t.fabricationUsd;
      raw += materialCost(t.dryMassKg, t.composition, feed, tally);
    }
    const structMass = STAGE_STRUCTURE.massKg + (k > 0 ? STAGE_STRUCTURE.interstageMassKg : 0);
    fabrication += STAGE_STRUCTURE.fabricationUsd + STAGE_STRUCTURE.avionicsUsd;
    raw += materialCost(structMass, STAGE_STRUCTURE.composition, feed, tally);

    const prop = PROPELLANTS[s.propellantId];
    if (prop.liquid && engine?.propellant !== "solid") {
      const load = stagePropellant(s);
      propellant += load.fuel * (prop.fuel?.usdPerKg ?? 0) + load.oxidizer * (prop.oxidizer?.usdPerKg ?? 0);
    }
  });

  const nose = noseById(d.noseId);
  if (nose) {
    fabrication += nose.fabricationUsd;
    raw += materialCost(nose.massKg, nose.composition, feed, tally);
  }
  const fins = finsById(d.finsId);
  if (fins.massKg > 0) {
    fabrication += fins.fabricationUsd;
    raw += materialCost(fins.massKg, fins.composition, feed, tally);
  }
  const payload = payloadById(d.payloadId)?.costUsd ?? 0;

  const hardware = engines + fabrication + raw;
  const integration = INTEGRATION.perStageUsd * d.stages.length + INTEGRATION.hardwareFraction * hardware;
  return {
    engines,
    structureFabrication: fabrication,
    rawMaterials: raw,
    propellant,
    payload,
    integration,
    total: hardware + propellant + payload + integration,
    liveMaterialKg: tally.live,
    baselineMaterialKg: tally.base,
    status: feed?.status ?? "UNAVAILABLE",
    provider: feed?.provider ?? "—",
    timestamp: feed?.metal_timestamp ?? feed?.fetched_at ?? null,
  };
}

export const usd = (x: number) =>
  x >= 1e6 ? `$${(x / 1e6).toFixed(2)} M` : x >= 1e3 ? `$${Math.round(x / 1e3).toLocaleString()} k` : `$${x.toFixed(0)}`;
