// Corvane Aerospace is a FICTIONAL company. Its vehicles are original designs
// whose sizes and performance are realistic for their class, so the physics
// core can evaluate them honestly.

export const SITE = {
  name: "Corvane Gulf Launch Complex",
  company: "Corvane Aerospace",
  // Undeveloped coastal grassland in Kenedy County, Texas, ~1.3 km inland
  // from the Laguna Madre; launches head east over the Gulf of Mexico.
  lat: 26.724,
  lon: -97.48,
  county: "Kenedy County, Texas, USA",
};

export interface StageSpec {
  name: string;
  dry_mass_kg: number;
  propellant_mass_kg: number;
  engines: number;
  thrust_sl_n: number;
  thrust_vac_n: number;
  isp_sl_s: number;
  isp_vac_s: number;
}

export interface VehicleSpec {
  id: "halcyon" | "meridian";
  name: string;
  tagline: string;
  height_m: number;
  diameter_m: number;
  propellants: string;
  engine: string;
  reuse: string;
  payload_kg: number;
  stages: StageSpec[];
}

export const VEHICLES: Record<VehicleSpec["id"], VehicleSpec> = {
  halcyon: {
    id: "halcyon",
    name: "Halcyon",
    tagline: "Fully reusable super-heavy launcher",
    height_m: 114.5,
    diameter_m: 8,
    propellants: "Liquid methane / liquid oxygen",
    engine: "Ember full-flow staged combustion",
    reuse: "Booster caught by the tower arms; upper stage lands propulsively",
    payload_kg: 100_000,
    stages: [
      { name: "Halcyon Booster", dry_mass_kg: 230_000, propellant_mass_kg: 3_000_000, engines: 29, thrust_sl_n: 2.0e6, thrust_vac_n: 2.15e6, isp_sl_s: 327, isp_vac_s: 350 },
      { name: "Halcyon Upper Stage", dry_mass_kg: 110_000, propellant_mass_kg: 1_300_000, engines: 6, thrust_sl_n: 2.0e6, thrust_vac_n: 2.4e6, isp_sl_s: 327, isp_vac_s: 375 },
    ],
  },
  meridian: {
    id: "meridian",
    name: "Meridian",
    tagline: "Medium-lift launcher with a reusable first stage",
    height_m: 63,
    diameter_m: 3.9,
    propellants: "RP-1 kerosene / liquid oxygen",
    engine: "Ridge gas-generator cycle",
    reuse: "First stage lands on the landing zone or a drone ship",
    payload_kg: 15_000,
    stages: [
      { name: "Meridian First Stage", dry_mass_kg: 24_000, propellant_mass_kg: 410_000, engines: 9, thrust_sl_n: 0.86e6, thrust_vac_n: 0.95e6, isp_sl_s: 283, isp_vac_s: 312 },
      { name: "Meridian Second Stage", dry_mass_kg: 4_500, propellant_mass_kg: 105_000, engines: 1, thrust_sl_n: 0, thrust_vac_n: 0.98e6, isp_sl_s: 0, isp_vac_s: 348 },
    ],
  },
};

export type ModelKind = "halcyon" | "meridian" | "padA" | "padB" | "tankFarm" | "landingZone" | "campus" | "shipOnStand" | "recoveredBooster";

export interface Placement {
  id: string;
  kind: ModelKind;
  label: string;
  /** Metres east / north of the site origin. */
  east: number;
  north: number;
  /** Height of the model origin above ground [m]. */
  up?: number;
  headingDeg?: number;
  /** Lay the model on its side (recovered booster on a transporter). */
  lying?: boolean;
  info: string;
}

export const PLACEMENTS: Placement[] = [
  {
    id: "pad-a",
    kind: "padA",
    label: "Pad A · Orbital Launch Mount",
    east: 300,
    north: 260,
    info: "Launch mount with water-deluge plate and a 145 m integration tower. The tower's catch arms lift the stages onto the mount and catch the returning booster.",
  },
  { id: "halcyon", kind: "halcyon", label: "Halcyon (stacked)", east: 300, north: 260, up: 21, info: "" },
  {
    id: "tank-farm",
    kind: "tankFarm",
    label: "Propellant Farm",
    east: 190,
    north: 260,
    info: "Liquid methane, liquid oxygen and liquid nitrogen storage. The frosted spheres hold sub-cooled oxygen at about −200 °C.",
  },
  {
    id: "pad-b",
    kind: "padB",
    label: "Pad B · Medium-Lift Pad",
    east: 300,
    north: -320,
    info: "Launch table with service tower, flame trench pointing south, four 87 m lightning masts and a sound-suppression water tower.",
  },
  { id: "meridian", kind: "meridian", label: "Meridian (fuelled)", east: 300, north: -320, up: 6, info: "" },
  {
    id: "landing-zone",
    kind: "landingZone",
    label: "Landing Zone 1",
    east: 60,
    north: -760,
    info: "Concrete landing pad for returning first stages, about 1 km from the launch pads.",
  },
  {
    id: "campus",
    kind: "campus",
    label: "Production Campus",
    east: -720,
    north: 40,
    info: "Two 84 m high bays and a 96 m mega bay where stages are stacked, a hangar for refurbishing boosters, and the company headquarters.",
  },
  {
    id: "ship-stand",
    kind: "shipOnStand",
    label: "Upper Stage · awaiting rollout",
    east: -620,
    north: 120,
    info: "A Halcyon upper stage on its transport stand outside the high bays, ready to roll out to Pad A.",
  },
  {
    id: "recovered-booster",
    kind: "recoveredBooster",
    label: "Recovered Meridian booster",
    east: -800,
    north: -58,
    up: 2.5,
    lying: true,
    headingDeg: 90,
    info: "A flight-proven first stage back from orbit, soot-streaked from re-entry, waiting in front of the hangar for refurbishment.",
  },
];
