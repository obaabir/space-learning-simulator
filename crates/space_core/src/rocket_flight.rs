//! Rocket Builder game (Prototype 1): design summary and a three-dimensional
//! point-mass flight simulation of a multi-stage sounding rocket in a local
//! east-north-up frame.
//!
//! EDUCATIONAL MODEL — not certified engineering. Assumptions:
//! * Flat local ENU frame (fine for a ~10 km mission); gravity varies with
//!   latitude (WGS84 normal gravity, Somigliana) and altitude (inverse square).
//! * Atmosphere: ISA-shaped troposphere anchored to the measured/model ground
//!   temperature and pressure (lapse 6.5 K/km to 11 km, isothermal above),
//!   dry-air gas constant (humidity neglected).
//! * Attitude: guidance holds thrust along the local vertical; wind acts
//!   through drag on the air-relative velocity, producing drift.
//! * Drag: F_D = ½ ρ C_D(M) A |v_rel|² along −v_rel, with a transonic rise
//!   in C_D(M).
//! * Engine thrust varies with ambient pressure between sea-level and vacuum
//!   ratings; mass flow ṁ = throttle · F_vac / (I_sp,vac g₀).
//! * Spent stages separate when their propellant is exhausted and fly on as
//!   tumbling ballistic bodies (C_D = 1.0, side-on area).

use alloc::format;
use alloc::string::String;
use alloc::vec::Vec;

use crate::launch_vehicle::G0;
use crate::math::{self, DEG};
use crate::vec3::Vec3;

/// Specific gas constant of dry air [J/(kg·K)].
pub const R_AIR: f64 = 287.052_87;
/// Ratio of specific heats for air.
pub const GAMMA_AIR: f64 = 1.4;
/// Tropospheric lapse rate [K/m].
pub const LAPSE: f64 = 0.0065;
/// Reference sea-level pressure for engine thrust interpolation [Pa].
pub const P_SL: f64 = 101_325.0;
/// Hold-down clamp window after ignition before a no-lift-off pad abort [s].
pub const HOLD_DOWN_S: f64 = 3.0;
/// Mean Earth radius for the altitude gravity correction [m].
const R_MEAN: f64 = 6_371_008.8;

#[derive(Clone, Copy, Debug, PartialEq)]
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
pub struct EngineSpec {
    pub thrust_sl_n: f64,
    pub thrust_vac_n: f64,
    pub isp_sl_s: f64,
    pub isp_vac_s: f64,
    pub mass_kg: f64,
    /// Minimum throttle fraction (1.0 = not throttleable).
    pub min_throttle: f64,
}

#[derive(Clone, Debug, PartialEq)]
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
pub struct StageSpec {
    pub name: String,
    pub engine: EngineSpec,
    /// Stage dry mass excluding the engine (tanks, structure, avionics) [kg].
    pub structure_mass_kg: f64,
    /// Loaded propellant (fuel + oxidiser, or solid grain) [kg].
    pub propellant_kg: f64,
    pub length_m: f64,
    pub diameter_m: f64,
}

#[derive(Clone, Debug, PartialEq)]
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
pub struct VehicleSpec {
    /// Stages in firing order (index 0 = lowest stage).
    pub stages: Vec<StageSpec>,
    /// Payload, nose cone and fairing mass carried on top [kg].
    pub top_mass_kg: f64,
    /// Fin mass carried by the first stage [kg].
    pub fin_mass_kg: f64,
    /// Subsonic zero-lift drag coefficient of the full vehicle.
    pub cd0: f64,
    pub reference_area_m2: f64,
}

#[derive(Clone, Copy, Debug, PartialEq)]
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
pub struct AtmosphereSpec {
    pub ground_temp_c: f64,
    pub ground_pressure_hpa: f64,
}

impl AtmosphereSpec {
    /// Temperature [K], pressure [Pa], density [kg/m³] at height `h` above the pad.
    pub fn at(&self, h: f64, g: f64) -> (f64, f64, f64) {
        let t0 = self.ground_temp_c + 273.15;
        let p0 = self.ground_pressure_hpa * 100.0;
        let h = h.max(0.0);
        let h_trop = 11_000.0;
        let (t, p) = if h <= h_trop {
            let t = t0 - LAPSE * h;
            (t, p0 * math::pow(t / t0, g / (R_AIR * LAPSE)))
        } else {
            let t11 = t0 - LAPSE * h_trop;
            let p11 = p0 * math::pow(t11 / t0, g / (R_AIR * LAPSE));
            (t11, p11 * math::exp(-g * (h - h_trop) / (R_AIR * t11)))
        };
        (t, p, p / (R_AIR * t))
    }
}

/// Horizontal wind at one altitude. `direction_from_deg` is meteorological
/// (the direction the wind blows FROM, clockwise from north).
#[derive(Clone, Copy, Debug, PartialEq)]
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
pub struct WindLayer {
    pub altitude_m: f64,
    pub speed_ms: f64,
    pub direction_from_deg: f64,
}

/// Wind vector (east, north) the air moves TOWARD, from a meteorological report.
pub fn wind_vector(speed: f64, direction_from_deg: f64) -> (f64, f64) {
    let a = direction_from_deg * DEG;
    (-speed * math::sin(a), -speed * math::cos(a))
}

/// Linear interpolation of the wind vector (component-wise, not by angle).
/// Below the lowest / above the highest layer the end value is held.
pub fn wind_at(layers: &[WindLayer], h: f64) -> Vec3 {
    if layers.is_empty() {
        return Vec3::ZERO;
    }
    let v = |l: &WindLayer| {
        let (e, n) = wind_vector(l.speed_ms, l.direction_from_deg);
        Vec3::new(e, n, 0.0)
    };
    if h <= layers[0].altitude_m {
        return v(&layers[0]);
    }
    for w in layers.windows(2) {
        let (a, b) = (&w[0], &w[1]);
        if h <= b.altitude_m {
            let f = (h - a.altitude_m) / (b.altitude_m - a.altitude_m).max(1e-9);
            return v(a) * (1.0 - f) + v(b) * f;
        }
    }
    v(layers.last().unwrap())
}

/// WGS84 normal gravity at the surface (Somigliana) [m/s²].
pub fn surface_gravity(latitude_deg: f64) -> f64 {
    let s2 = math::sin(latitude_deg * DEG) * math::sin(latitude_deg * DEG);
    9.780_325_335_9 * (1.0 + 0.001_931_852_652_41 * s2)
        / math::sqrt(1.0 - 0.006_694_379_990_13 * s2)
}

/// C_D(M): subsonic value with a transonic drag rise peaking near Mach 1.05
/// and a gentle supersonic decline (educational approximation).
pub fn drag_coefficient(cd0: f64, mach: f64) -> f64 {
    let bump = 0.8 * math::exp(-((mach - 1.05) / 0.22) * ((mach - 1.05) / 0.22));
    let supersonic = if mach > 1.3 {
        math::pow(1.3 / mach, 0.35)
    } else {
        1.0
    };
    cd0 * (1.0 + bump) * supersonic
}

/// Thrust at ambient pressure `p` and throttle: linear between vacuum and
/// sea-level ratings, F(p) = F_vac − (F_vac − F_SL)·p/p_SL, never below zero.
pub fn engine_thrust(e: &EngineSpec, p: f64, throttle: f64) -> f64 {
    (throttle * (e.thrust_vac_n - (e.thrust_vac_n - e.thrust_sl_n) * p / P_SL)).max(0.0)
}

pub fn mass_flow(e: &EngineSpec, throttle: f64) -> f64 {
    throttle * e.thrust_vac_n / (e.isp_vac_s * G0)
}

#[derive(Clone, Debug, PartialEq)]
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
pub struct StageSummary {
    pub name: String,
    pub dry_mass_kg: f64,
    pub propellant_kg: f64,
    pub burn_time_s: f64,
    /// Ideal vacuum Δv of this stage with everything above it [m/s].
    pub delta_v_ms: f64,
}

#[derive(Clone, Debug, PartialEq)]
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
pub struct DesignSummary {
    pub engine_mass_kg: f64,
    pub structure_mass_kg: f64,
    pub top_mass_kg: f64,
    pub fin_mass_kg: f64,
    pub dry_mass_kg: f64,
    pub propellant_kg: f64,
    /// Launch Mass = Dry Mass + Loaded Propellant Mass.
    pub launch_mass_kg: f64,
    /// First-stage sea-level thrust at the configured throttle [N].
    pub liftoff_thrust_n: f64,
    pub local_gravity_ms2: f64,
    /// TWR = Thrust / (Launch Mass × local g).
    pub twr: f64,
    pub total_delta_v_ms: f64,
    pub stages: Vec<StageSummary>,
}

pub fn summarize(v: &VehicleSpec, latitude_deg: f64, throttle: f64) -> DesignSummary {
    let engine: f64 = v.stages.iter().map(|s| s.engine.mass_kg).sum();
    let structure: f64 = v.stages.iter().map(|s| s.structure_mass_kg).sum();
    let propellant: f64 = v.stages.iter().map(|s| s.propellant_kg).sum();
    let dry = engine + structure + v.top_mass_kg + v.fin_mass_kg;
    let launch = dry + propellant;
    let g = surface_gravity(latitude_deg);
    let thrust = v
        .stages
        .first()
        .map_or(0.0, |s| engine_thrust(&s.engine, P_SL, throttle));

    let mut stages = Vec::with_capacity(v.stages.len());
    let mut mass_above = launch;
    for (k, s) in v.stages.iter().enumerate() {
        let stage_dry =
            s.engine.mass_kg + s.structure_mass_kg + if k == 0 { v.fin_mass_kg } else { 0.0 };
        let m0 = mass_above;
        let mf = m0 - s.propellant_kg;
        let mdot = mass_flow(&s.engine, throttle);
        stages.push(StageSummary {
            name: s.name.clone(),
            dry_mass_kg: stage_dry,
            propellant_kg: s.propellant_kg,
            burn_time_s: if mdot > 0.0 {
                s.propellant_kg / mdot
            } else {
                0.0
            },
            delta_v_ms: if mf > 0.0 {
                s.engine.isp_vac_s * G0 * math::ln(m0 / mf)
            } else {
                0.0
            },
        });
        mass_above = mf - stage_dry;
    }
    DesignSummary {
        engine_mass_kg: engine,
        structure_mass_kg: structure,
        top_mass_kg: v.top_mass_kg,
        fin_mass_kg: v.fin_mass_kg,
        dry_mass_kg: dry,
        propellant_kg: propellant,
        launch_mass_kg: launch,
        liftoff_thrust_n: thrust,
        local_gravity_ms2: g,
        twr: if launch > 0.0 {
            thrust / (launch * g)
        } else {
            0.0
        },
        total_delta_v_ms: stages.iter().map(|s| s.delta_v_ms).sum(),
        stages,
    }
}

#[derive(Clone, Debug, PartialEq)]
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
pub struct FlightInput {
    pub vehicle: VehicleSpec,
    pub atmosphere: AtmosphereSpec,
    /// Sorted by altitude above the pad.
    pub wind: Vec<WindLayer>,
    pub latitude_deg: f64,
    pub throttle: f64,
    pub target_altitude_m: f64,
    /// Coast time between separation and next-stage ignition [s].
    pub separation_delay_s: f64,
    pub max_time_s: f64,
}

#[derive(Clone, Copy, Debug, PartialEq)]
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
pub struct FlightSample {
    pub t: f64,
    pub east: f64,
    pub north: f64,
    pub up: f64,
    pub v_east: f64,
    pub v_north: f64,
    pub v_up: f64,
    pub accel: f64,
    pub mass: f64,
    pub propellant_remaining: f64,
    /// 1-based active stage (0 after the last stage is spent).
    pub stage: u32,
    pub thrust: f64,
    pub drag: f64,
    pub mach: f64,
    pub density: f64,
    pub wind_east: f64,
    pub wind_north: f64,
}

#[derive(Clone, Debug, PartialEq)]
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
pub struct DetachedStage {
    pub stage: u32,
    pub separation_t: f64,
    /// (t, east, north, up)
    pub track: Vec<[f64; 4]>,
}

#[derive(Clone, Debug, PartialEq)]
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
pub struct FlightEvent {
    pub t: f64,
    pub kind: String,
    pub message: String,
}

#[derive(Clone, Debug, PartialEq)]
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
pub struct FlightResult {
    pub samples: Vec<FlightSample>,
    pub detached: Vec<DetachedStage>,
    pub events: Vec<FlightEvent>,
    pub lifted_off: bool,
    pub max_altitude_m: f64,
    pub apogee_time_s: f64,
    pub max_speed_ms: f64,
    pub max_q_pa: f64,
    pub max_mach: f64,
    /// Horizontal distance from the pad at apogee [m].
    pub drift_at_apogee_m: f64,
    pub max_drift_m: f64,
    pub propellant_loaded_kg: f64,
    pub propellant_used_kg: f64,
    pub burnout_time_s: f64,
    pub flight_time_s: f64,
    pub objective_reached: bool,
    /// Horizontal drift with the same vehicle in still air, for attribution.
    pub still_air_drift_m: f64,
    pub still_air_max_altitude_m: f64,
}

struct Body {
    r: Vec3,
    v: Vec3,
}

/// A separated, tumbling stage.
struct Detached {
    stage: u32,
    separation_t: f64,
    body: Body,
    mass: f64,
    side_area: f64,
    track: Vec<[f64; 4]>,
}

fn gravity_at(g0_local: f64, h: f64) -> f64 {
    let k = R_MEAN / (R_MEAN + h.max(0.0));
    g0_local * k * k
}

/// Drag force on a body moving with velocity `v` through wind `w`.
fn drag_force(rho: f64, cd: f64, area: f64, v: Vec3, w: Vec3) -> Vec3 {
    let rel = v - w;
    let s = rel.norm();
    if s < 1e-9 {
        return Vec3::ZERO;
    }
    rel * (-0.5 * rho * cd * area * s)
}

/// Run the flight. Fixed 0.02 s steps (semi-implicit Euler), samples every 0.1 s.
pub fn simulate(input: &FlightInput) -> FlightResult {
    let r = run(input, true);
    // Same flight in still air: separates wind-induced drift from other effects.
    let calm = run(
        &FlightInput {
            wind: Vec::new(),
            ..input.clone()
        },
        false,
    );
    FlightResult {
        still_air_drift_m: calm.max_drift_m,
        still_air_max_altitude_m: calm.max_altitude_m,
        ..r
    }
}

fn run(input: &FlightInput, record: bool) -> FlightResult {
    let v = &input.vehicle;
    let g_surface = surface_gravity(input.latitude_deg);
    let dt = 0.02;
    let sample_every = 5;
    let throttle = input.throttle.clamp(0.0, 1.0);

    let mut stage_idx = 0usize;
    let mut spent_all = false;
    let mut prop: Vec<f64> = v.stages.iter().map(|s| s.propellant_kg).collect();
    let loaded: f64 = prop.iter().sum();
    let stage_dry = |k: usize| {
        v.stages[k].engine.mass_kg
            + v.stages[k].structure_mass_kg
            + if k == 0 { v.fin_mass_kg } else { 0.0 }
    };
    let mass_now = |stage_idx: usize, prop: &[f64]| -> f64 {
        v.top_mass_kg
            + (stage_idx..v.stages.len())
                .map(|k| stage_dry(k) + prop[k])
                .sum::<f64>()
    };

    let mut body = Body {
        r: Vec3::ZERO,
        v: Vec3::ZERO,
    };
    let mut detached: Vec<Detached> = Vec::new();
    let mut samples = Vec::new();
    let mut events = Vec::new();
    let mut t = 0.0;
    let mut lifted = false;
    let mut ignition_at = 0.0;
    let mut burnout_time = 0.0;
    let (
        mut max_alt,
        mut apogee_t,
        mut max_speed,
        mut max_q,
        mut max_mach,
        mut max_drift,
        mut drift_at_apogee,
    ) = (0.0_f64, 0.0, 0.0_f64, 0.0_f64, 0.0_f64, 0.0_f64, 0.0);
    let mut reported_target = false;
    let mut step = 0u64;
    let mut ended = false;

    if v.stages.is_empty() {
        events.push(FlightEvent {
            t: 0.0,
            kind: "abort".into(),
            message: "No stages: nothing to launch.".into(),
        });
    }

    while t < input.max_time_s && !v.stages.is_empty() && !ended {
        let h = body.r.z;
        let g = gravity_at(g_surface, h);
        let (temp, p, rho) = input.atmosphere.at(h, g);
        let wind = if h > 0.5 {
            wind_at(&input.wind, h)
        } else {
            wind_at(&input.wind, 10.0)
        };
        let mass = mass_now(stage_idx, &prop);

        // Thrust from the active stage while it has propellant and has ignited.
        let burning = !spent_all && prop[stage_idx] > 0.0 && t >= ignition_at;
        let (thrust, mdot) = if burning {
            let e = &v.stages[stage_idx].engine;
            (engine_thrust(e, p, throttle), mass_flow(e, throttle))
        } else {
            (0.0, 0.0)
        };

        let a_sound = math::sqrt(GAMMA_AIR * R_AIR * temp);
        let air = body.v - wind;
        let mach = air.norm() / a_sound;
        let area = v.reference_area_m2;
        let cd = drag_coefficient(v.cd0, mach);
        let drag = if lifted {
            drag_force(rho, cd, area, body.v, wind)
        } else {
            Vec3::ZERO
        };
        let weight = Vec3::new(0.0, 0.0, -mass * g);
        let mut force = Vec3::new(0.0, 0.0, thrust) + drag + weight;

        // Held on the pad until thrust exceeds weight.
        if !lifted {
            if thrust > mass * g {
                lifted = true;
                if record {
                    events.push(FlightEvent {
                        t,
                        kind: "liftoff".into(),
                        message: format!(
                            "Lift-off: thrust {:.0} kN > weight {:.0} kN.",
                            thrust / 1e3,
                            mass * g / 1e3
                        ),
                    });
                }
            } else {
                force = Vec3::ZERO;
                // Hold-down: launch control aborts if thrust has not exceeded
                // weight within HOLD_DOWN_S of ignition (engines shut down).
                if t >= HOLD_DOWN_S {
                    if record {
                        events.push(FlightEvent { t, kind: "pad_abort".into(), message: format!("Pad abort: thrust {:.0} kN never exceeded weight {:.0} kN during the {:.0} s hold-down.", thrust / 1e3, mass * g / 1e3, HOLD_DOWN_S) });
                    }
                    ended = true;
                }
            }
        }

        let acc = force / mass;
        body.v += acc * dt;
        body.r += body.v * dt;
        if body.r.z < 0.0 && lifted {
            body.r.z = 0.0;
            if t > 1.0 {
                if record {
                    events.push(FlightEvent {
                        t,
                        kind: "impact".into(),
                        message: format!(
                            "Ground impact {:.0} m from the pad.",
                            Vec3::new(body.r.x, body.r.y, 0.0).norm()
                        ),
                    });
                }
                ended = true;
            }
            body.v = Vec3::ZERO;
        }

        // Propellant consumption and staging.
        if burning {
            prop[stage_idx] = (prop[stage_idx] - mdot * dt).max(0.0);
            if prop[stage_idx] <= 0.0 {
                burnout_time = t;
                let k = stage_idx;
                if record {
                    events.push(FlightEvent {
                        t,
                        kind: "burnout".into(),
                        message: format!("{} burnout at {:.0} m.", v.stages[k].name, body.r.z),
                    });
                }
                if !lifted {
                    // Burned out while still held on the pad: nothing to stage.
                    spent_all = true;
                    ended = true;
                } else if k + 1 < v.stages.len() {
                    let s = &v.stages[k];
                    let side_area = s.length_m * s.diameter_m;
                    detached.push(Detached {
                        stage: k as u32 + 1,
                        separation_t: t,
                        body: Body {
                            r: body.r,
                            v: body.v,
                        },
                        mass: stage_dry(k),
                        side_area,
                        track: Vec::new(),
                    });
                    if record {
                        events.push(FlightEvent {
                            t,
                            kind: "separation".into(),
                            message: format!(
                                "{} separated; {} ignites in {:.1} s.",
                                s.name,
                                v.stages[k + 1].name,
                                input.separation_delay_s
                            ),
                        });
                    }
                    stage_idx += 1;
                    ignition_at = t + input.separation_delay_s;
                } else {
                    // Last stage spent: its empty structure stays attached.
                    spent_all = true;
                }
            }
        }

        // Detached stages: tumbling ballistic bodies with drag.
        for d in detached.iter_mut() {
            if d.body.r.z <= 0.0 && t > d.separation_t + 0.5 {
                continue;
            }
            let hd = d.body.r.z.max(0.0);
            let gd = gravity_at(g_surface, hd);
            let (_, _, rho_d) = input.atmosphere.at(hd, gd);
            let wd = wind_at(&input.wind, hd);
            let fd = drag_force(rho_d, 1.0, d.side_area, d.body.v, wd)
                + Vec3::new(0.0, 0.0, -d.mass * gd);
            d.body.v += fd / d.mass * dt;
            d.body.r += d.body.v * dt;
            if d.body.r.z < 0.0 {
                d.body.r.z = 0.0;
                d.body.v = Vec3::ZERO;
            }
            if record && step.is_multiple_of(sample_every) {
                d.track.push([t, d.body.r.x, d.body.r.y, d.body.r.z]);
            }
        }

        let speed = body.v.norm();
        let q = 0.5 * rho * air.norm_squared();
        let drift = math::sqrt(body.r.x * body.r.x + body.r.y * body.r.y);
        max_speed = max_speed.max(speed);
        max_q = max_q.max(q);
        max_mach = max_mach.max(mach);
        max_drift = max_drift.max(drift);
        if body.r.z > max_alt {
            max_alt = body.r.z;
            apogee_t = t;
            drift_at_apogee = drift;
        }
        if record && !reported_target && body.r.z >= input.target_altitude_m {
            reported_target = true;
            events.push(FlightEvent {
                t,
                kind: "target".into(),
                message: format!("Target altitude {:.0} m reached.", input.target_altitude_m),
            });
        }
        if record && step.is_multiple_of(sample_every) {
            samples.push(FlightSample {
                t,
                east: body.r.x,
                north: body.r.y,
                up: body.r.z,
                v_east: body.v.x,
                v_north: body.v.y,
                v_up: body.v.z,
                accel: acc.norm(),
                mass,
                propellant_remaining: prop.iter().sum(),
                stage: if spent_all { 0 } else { stage_idx as u32 + 1 },
                thrust,
                drag: drag.norm(),
                mach,
                density: rho,
                wind_east: wind.x,
                wind_north: wind.y,
            });
        }
        // A rocket that never lifts off: stop once all propellant is gone.
        if !lifted && (spent_all || prop.iter().all(|p| *p <= 0.0)) {
            ended = true;
        }
        t += dt;
        step += 1;
    }

    if record && !lifted && !v.stages.is_empty() {
        events.push(FlightEvent {
            t,
            kind: "no_liftoff".into(),
            message: "The rocket never left the pad: liftoff thrust never exceeded its weight."
                .into(),
        });
    }
    if record && apogee_t > 0.0 {
        events.push(FlightEvent {
            t: apogee_t,
            kind: "apogee".into(),
            message: format!("Apogee {:.0} m.", max_alt),
        });
        events.sort_by(|a, b| a.t.partial_cmp(&b.t).unwrap_or(core::cmp::Ordering::Equal));
    }
    let remaining: f64 = prop.iter().sum();
    FlightResult {
        samples,
        detached: detached
            .into_iter()
            .map(|d| DetachedStage {
                stage: d.stage,
                separation_t: d.separation_t,
                track: d.track,
            })
            .collect(),
        events,
        lifted_off: lifted,
        max_altitude_m: max_alt,
        apogee_time_s: apogee_t,
        max_speed_ms: max_speed,
        max_q_pa: max_q,
        max_mach,
        drift_at_apogee_m: drift_at_apogee,
        max_drift_m: max_drift,
        propellant_loaded_kg: loaded,
        propellant_used_kg: loaded - remaining,
        burnout_time_s: burnout_time,
        flight_time_s: t,
        objective_reached: max_alt >= input.target_altitude_m,
        still_air_drift_m: 0.0,
        still_air_max_altitude_m: 0.0,
    }
}
