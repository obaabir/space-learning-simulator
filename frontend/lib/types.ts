// TypeScript mirrors of the serde types in crates/space_core/src/mission.rs.
// SI units and radians, exactly as the physics core expects.

export type SensorKind = "optical" | "sar";

export type PayloadOps = { mode: "target_only" } | { mode: "duty_cycle"; fraction: number };

export interface Elements {
  a: number;
  e: number;
  i: number;
  raan: number;
  argp: number;
  nu: number;
}

export interface PowerConfig {
  array_area: number;
  cell_efficiency: number;
  inherent_degradation: number;
  pointing_factor: number;
  battery_capacity_wh: number;
  max_depth_of_discharge: number;
  charge_efficiency: number;
  discharge_efficiency: number;
  bus_power: number;
}

export interface WeatherSample {
  t: number;
  cloud_fraction: number;
  rain_rate: number;
}

export interface MissionConfig {
  epoch_jd: number;
  orbit: Elements;
  payload: SensorKind;
  ops: PayloadOps;
  power: PowerConfig;
  mass: { bus_dry_kg: number; array_kg_per_m2: number; battery_wh_per_kg: number };
  limits: { max_mass_kg: number; max_array_area: number; max_battery_wh: number };
  force: { j2: boolean; drag: { cd_area_over_mass: number } | null };
  aoi: { lat_min: number; lat_max: number; lon_min: number; lon_max: number };
  duration: number;
  step: number;
  weather: WeatherSample[];
}

export interface Sample {
  t: number;
  lat_deg: number;
  lon_deg: number;
  alt_km: number;
  illumination: number;
  p_solar: number;
  p_load: number;
  p_net: number;
  battery_wh: number;
  in_access: boolean;
  payload_active: boolean;
  safe_mode: boolean;
}

export type ImagingOutcome =
  | "success"
  | "cloud_obscured"
  | "rain_obscured"
  | "target_in_darkness"
  | "power_safe_mode";

export interface Pass {
  t_start: number;
  t_end: number;
  outcome: ImagingOutcome;
  cloud_fraction: number;
  rain_rate: number;
  sun_elevation_deg: number;
  equation: string;
}

export interface LimitState {
  t: number;
  code: string;
  message: string;
  equation: string;
  occurrences: number;
}

export interface Summary {
  period_min: number;
  perigee_alt_km: number;
  apogee_alt_km: number;
  circular_velocity_kms: number;
  nodal_precession_deg_per_day: number;
  initial_beta_deg: number;
  analytic_eclipse_fraction: number;
  simulated_eclipse_fraction: number;
  orbit_average_p_net: number;
  min_battery_wh: number;
  passes: number;
  successful_images: number;
  integrator: { accepted: number; rejected: number; evaluations: number };
}

export interface MissionResult {
  mass: {
    bus_kg: number;
    payload_kg: number;
    array_kg: number;
    battery_kg: number;
    total_kg: number;
    limit_kg: number;
  };
  samples: Sample[];
  passes: Pass[];
  limit_states: LimitState[];
  summary: Summary;
}

/** Student-facing design choices (degrees, km, days). */
export interface DesignInputs {
  altitudeKm: number;
  inclinationDeg: number;
  raanDeg: number;
  payload: SensorKind;
  opsMode: "target_only" | "duty_cycle";
  dutyCycle: number;
  arrayArea: number;
  batteryWh: number;
  durationDays: number;
  realWeather: boolean;
}

export type Layer = "learning" | "research";
