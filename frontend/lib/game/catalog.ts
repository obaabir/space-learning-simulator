// Rocket Builder parts catalog (Prototype 1). All parts are FICTIONAL, sized
// for a small sounding rocket (0.56 m diameter) whose mission is a 10 km
// apogee. Performance figures are plausible for this class but are
// educational placeholders, not data for any real product.
//
// Cost model (documented in README "Cost estimation model"):
// * Engines, solid motors and payloads: catalog prices INCLUDE their
//   materials (`priceIncludesMaterials: true`) and are never re-costed.
// * Tanks, stage structures, nose cones and fins: catalog price is
//   fabrication only; raw-material cost is added from material prices
//   (live where available, else baseline) × mass × composition.
// * Propellant: fuel and oxidiser priced separately per kg (solid grain is
//   included in the motor price).
// * Integration: per-stage assembly cost + a percentage of hardware cost.

export type MaterialId = "aluminum" | "copper" | "nickel" | "titanium" | "stainless_steel" | "carbon_composite";
export type PropellantId = "kerolox" | "methalox" | "hydrolox" | "solid";

/** Mass fraction of each raw material; fractions sum to 1. */
export type Composition = Partial<Record<MaterialId, number>>;

export interface Liquid {
  name: string;
  densityKgM3: number;
  usdPerKg: number;
}

export interface PropellantSystem {
  id: PropellantId;
  name: string;
  liquid: boolean;
  fuel: Liquid | null;
  oxidizer: Liquid | null;
  /** Oxidiser-to-fuel mass ratio (O/F). */
  mixtureRatio: number;
  note: string;
}

export const PROPELLANTS: Record<PropellantId, PropellantSystem> = {
  kerolox: {
    id: "kerolox",
    name: "RP-1 / LOX (kerolox)",
    liquid: true,
    fuel: { name: "RP-1 kerosene", densityKgM3: 810, usdPerKg: 1.3 },
    oxidizer: { name: "Liquid oxygen", densityKgM3: 1141, usdPerKg: 0.22 },
    mixtureRatio: 2.56,
    note: "Dense and storable fuel; common on first stages.",
  },
  methalox: {
    id: "methalox",
    name: "LCH₄ / LOX (methalox)",
    liquid: true,
    fuel: { name: "Liquid methane", densityKgM3: 422, usdPerKg: 0.7 },
    oxidizer: { name: "Liquid oxygen", densityKgM3: 1141, usdPerKg: 0.22 },
    mixtureRatio: 3.6,
    note: "Clean-burning, reusable-friendly cryogenic pair.",
  },
  hydrolox: {
    id: "hydrolox",
    name: "LH₂ / LOX (hydrolox)",
    liquid: true,
    fuel: { name: "Liquid hydrogen", densityKgM3: 70.8, usdPerKg: 5.5 },
    oxidizer: { name: "Liquid oxygen", densityKgM3: 1141, usdPerKg: 0.22 },
    mixtureRatio: 6.0,
    note: "Highest efficiency but very low density: needs big tanks.",
  },
  solid: {
    id: "solid",
    name: "Solid (APCP grain)",
    liquid: false,
    fuel: null,
    oxidizer: null,
    mixtureRatio: 0,
    note: "Fuel and oxidiser cast into the motor case; no tanks, no throttle.",
  },
};

/**
 * Bulk density of a liquid bipropellant loaded at its mixture ratio:
 * ρ = (1 + r) / (1/ρ_f + r/ρ_o).
 */
export function bulkDensity(p: PropellantSystem): number {
  if (!p.fuel || !p.oxidizer) return 0;
  return (1 + p.mixtureRatio) / (1 / p.fuel.densityKgM3 + p.mixtureRatio / p.oxidizer.densityKgM3);
}

export interface EnginePart {
  id: string;
  name: string;
  type: string;
  propellant: PropellantId;
  /** Rated sea-level and vacuum thrust [N]. */
  thrustSlN: number;
  thrustVacN: number;
  ispSlS: number;
  ispVacS: number;
  dryMassKg: number;
  /** Minimum throttle fraction; 1 = not throttleable. */
  minThrottle: number;
  costUsd: number;
  priceIncludesMaterials: true;
  /** Solid motors only: propellant cast into the case [kg]. */
  integralPropellantKg?: number;
  vacuumOptimised?: boolean;
  lengthM: number;
  description: string;
}

export const ENGINES: EnginePart[] = [
  {
    id: "talon-k30",
    name: "Talon K-30",
    type: "Pressure-fed liquid",
    propellant: "kerolox",
    thrustSlN: 30_000,
    thrustVacN: 34_000,
    ispSlS: 255,
    ispVacS: 285,
    dryMassKg: 55,
    minThrottle: 0.6,
    costUsd: 220_000,
    priceIncludesMaterials: true,
    lengthM: 0.9,
    description: "Simple, robust first-stage engine.",
  },
  {
    id: "aurora-m45",
    name: "Aurora M-45",
    type: "Electric-pump-fed liquid",
    propellant: "methalox",
    thrustSlN: 45_000,
    thrustVacN: 50_000,
    ispSlS: 275,
    ispVacS: 305,
    dryMassKg: 78,
    minThrottle: 0.4,
    costUsd: 380_000,
    priceIncludesMaterials: true,
    lengthM: 1.0,
    description: "Powerful and deeply throttleable.",
  },
  {
    id: "zephyr-h12v",
    name: "Zephyr H-12V",
    type: "Expander-cycle liquid (vacuum nozzle)",
    propellant: "hydrolox",
    thrustSlN: 6_000,
    thrustVacN: 14_000,
    ispSlS: 210,
    ispVacS: 430,
    dryMassKg: 40,
    minThrottle: 0.5,
    costUsd: 520_000,
    priceIncludesMaterials: true,
    vacuumOptimised: true,
    lengthM: 1.2,
    description: "Very efficient in thin air; weak at sea level.",
  },
  {
    id: "spark-s20",
    name: "Spark S-20",
    type: "Solid rocket motor",
    propellant: "solid",
    thrustSlN: 20_000,
    thrustVacN: 22_000,
    ispSlS: 225,
    ispVacS: 245,
    dryMassKg: 45,
    minThrottle: 1,
    costUsd: 95_000,
    priceIncludesMaterials: true,
    integralPropellantKg: 210,
    lengthM: 2.1,
    description: "Self-contained motor (210 kg grain). Cannot throttle.",
  },
];

export interface TankPart {
  id: "tank-s" | "tank-m" | "tank-l";
  name: string;
  size: "Small" | "Medium" | "Large";
  volumeM3: number;
  dryMassKg: number;
  composition: Composition;
  /** Fabrication cost excluding raw material [USD]. */
  fabricationUsd: number;
}

const TANK_COMPOSITION: Composition = { aluminum: 0.8, carbon_composite: 0.15, titanium: 0.05 };

export const TANKS: TankPart[] = [
  { id: "tank-s", name: "Small tank", size: "Small", volumeM3: 0.12, dryMassKg: 14, composition: TANK_COMPOSITION, fabricationUsd: 18_000 },
  { id: "tank-m", name: "Medium tank", size: "Medium", volumeM3: 0.3, dryMassKg: 30, composition: TANK_COMPOSITION, fabricationUsd: 32_000 },
  { id: "tank-l", name: "Large tank", size: "Large", volumeM3: 0.6, dryMassKg: 55, composition: TANK_COMPOSITION, fabricationUsd: 52_000 },
];

export interface PayloadPart {
  id: string;
  name: string;
  massKg: number;
  costUsd: number;
  priceIncludesMaterials: true;
  lengthM: number;
  description: string;
}

export const PAYLOADS: PayloadPart[] = [
  { id: "smallsat", name: "Small satellite", massKg: 25, costUsd: 150_000, priceIncludesMaterials: true, lengthM: 0.7, description: "Science CubeSat stack." },
  { id: "cargo", name: "Cargo module", massKg: 60, costUsd: 45_000, priceIncludesMaterials: true, lengthM: 1.1, description: "Pressurised experiment canister." },
  { id: "test", name: "Test payload", massKg: 10, costUsd: 3_000, priceIncludesMaterials: true, lengthM: 0.4, description: "Ballast mass simulator." },
];

export interface NosePart {
  id: string;
  name: string;
  /** Whole-vehicle subsonic zero-lift drag coefficient with this nose. */
  cd: number;
  massKg: number;
  lengthM: number;
  shape: "ogive" | "cone" | "blunt";
  composition: Composition;
  fabricationUsd: number;
}

const NOSE_COMPOSITION: Composition = { carbon_composite: 0.7, aluminum: 0.3 };

export const NOSES: NosePart[] = [
  { id: "ogive", name: "Ogive", cd: 0.3, massKg: 6, lengthM: 1.25, shape: "ogive", composition: NOSE_COMPOSITION, fabricationUsd: 14_000 },
  { id: "cone", name: "Conical", cd: 0.34, massKg: 5, lengthM: 1.0, shape: "cone", composition: NOSE_COMPOSITION, fabricationUsd: 10_000 },
  { id: "blunt", name: "Blunt (hemispherical)", cd: 0.46, massKg: 4, lengthM: 0.4, shape: "blunt", composition: NOSE_COMPOSITION, fabricationUsd: 7_000 },
];

export type FinsId = "none" | "small" | "large";

export interface FinPart {
  id: FinsId;
  name: string;
  /** Added drag coefficient. */
  cdAdd: number;
  massKg: number;
  /** Fin span beyond the body [m]. */
  spanM: number;
  composition: Composition;
  fabricationUsd: number;
  stability: "low" | "medium" | "high";
}

const FIN_COMPOSITION: Composition = { aluminum: 0.5, carbon_composite: 0.5 };

export const FINS: FinPart[] = [
  { id: "none", name: "No fins", cdAdd: 0, massKg: 0, spanM: 0, composition: {}, fabricationUsd: 0, stability: "low" },
  { id: "small", name: "Small fins", cdAdd: 0.03, massKg: 6, spanM: 0.3, composition: FIN_COMPOSITION, fabricationUsd: 8_000, stability: "medium" },
  { id: "large", name: "Large fins", cdAdd: 0.07, massKg: 12, spanM: 0.55, composition: FIN_COMPOSITION, fabricationUsd: 14_000, stability: "high" },
];

/** Per-stage structure (thrust structure, skirts, avionics, wiring). */
export const STAGE_STRUCTURE = {
  massKg: 20,
  interstageMassKg: 8,
  lengthM: 0.4,
  composition: { aluminum: 0.6, carbon_composite: 0.3, stainless_steel: 0.1 } as Composition,
  fabricationUsd: 12_000,
  avionicsUsd: 40_000,
};

/** Integration & manufacturing estimate. */
export const INTEGRATION = {
  perStageUsd: 25_000,
  hardwareFraction: 0.08,
};

export const BODY_DIAMETER_M = 0.56;
export const REFERENCE_AREA_M2 = Math.PI * (BODY_DIAMETER_M / 2) ** 2;
export const MAX_STAGES = 3;
export const MAX_TANKS_PER_STAGE = 3;

export const engineById = (id: string | null) => ENGINES.find((e) => e.id === id) ?? null;
export const tankById = (id: string) => TANKS.find((t) => t.id === id) ?? null;
export const payloadById = (id: string | null) => PAYLOADS.find((p) => p.id === id) ?? null;
export const noseById = (id: string | null) => NOSES.find((n) => n.id === id) ?? null;
export const finsById = (id: FinsId) => FINS.find((f) => f.id === id)!;
