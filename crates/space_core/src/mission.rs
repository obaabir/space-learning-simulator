//! End-to-end mission run for the "Watch Over Bangladesh" vertical slice:
//! propagate the orbit, fly the power budget, detect passes over the AOI and
//! decide whether each pass yields a flood image.
//!
//! Every limit state carries the LaTeX equation that produced it
//! (CLAUDE.md §5.3, "Transparent Equations").

use alloc::format;
use alloc::string::String;
use alloc::vec::Vec;

use crate::constants::{DAY, KARMAN_LINE, R_EARTH};
use crate::coverage::BoundingBox;
use crate::elements::{self, Elements};
use crate::environment;
use crate::forces::ForceModel;
use crate::frames;
use crate::math::{self, RAD};
use crate::power::{Battery, PowerConfig};
use crate::propagator::{PropagationError, Propagator, Stats};
use crate::sensors::{self, ImagingOutcome, Payload, SensorKind, Weather};

/// How the payload is operated.
#[derive(Clone, Copy, Debug, PartialEq)]
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
#[cfg_attr(feature = "serde", serde(tag = "mode", rename_all = "snake_case"))]
pub enum PayloadOps {
    /// Payload draws `standby + fraction·(active − standby)` continuously.
    DutyCycle { fraction: f64 },
    /// Payload images only while the AOI is in view, standby otherwise.
    TargetOnly,
}

/// Resource envelope (CLAUDE.md §3).
#[derive(Clone, Copy, Debug, PartialEq)]
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
pub struct ResourceLimits {
    pub max_mass_kg: f64,
    pub max_array_area: f64,
    pub max_battery_wh: f64,
}

impl Default for ResourceLimits {
    fn default() -> Self {
        Self {
            max_mass_kg: 350.0,
            max_array_area: 2.5,
            max_battery_wh: 1200.0,
        }
    }
}

/// Mass-estimating relationships. Defaults are design assumptions, tunable
/// in the research layer.
#[derive(Clone, Copy, Debug, PartialEq)]
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
pub struct MassModel {
    /// Bus dry mass excluding payload, array and battery [kg].
    pub bus_dry_kg: f64,
    /// Rigid-panel array specific mass incl. substrate & deployment [kg/m²].
    pub array_kg_per_m2: f64,
    /// Pack-level battery specific energy [Wh/kg].
    pub battery_wh_per_kg: f64,
}

impl Default for MassModel {
    fn default() -> Self {
        Self {
            bus_dry_kg: 85.0,
            array_kg_per_m2: 4.0,
            battery_wh_per_kg: 100.0,
        }
    }
}

/// Step-held weather sample starting at `t` seconds after epoch.
#[derive(Clone, Copy, Debug, PartialEq)]
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
pub struct WeatherSample {
    pub t: f64,
    pub cloud_fraction: f64,
    pub rain_rate: f64,
}

#[derive(Clone, Debug, PartialEq)]
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
pub struct MissionConfig {
    /// Mission start, Julian Date UTC. Also defines the MOD-epoch frame.
    pub epoch_jd: f64,
    pub orbit: Elements,
    pub payload: SensorKind,
    pub ops: PayloadOps,
    pub power: PowerConfig,
    pub mass: MassModel,
    pub limits: ResourceLimits,
    pub force: ForceModel,
    pub aoi: BoundingBox,
    /// Simulated span [s].
    pub duration: f64,
    /// Output / power-integration step [s].
    pub step: f64,
    pub weather: Vec<WeatherSample>,
}

impl MissionConfig {
    /// Sensible starting point: 500 km, 45° circular orbit, optical payload,
    /// 2022-06-17 00:00 UTC (peak of the Sylhet flood), one day.
    pub fn sylhet_default() -> Self {
        Self {
            epoch_jd: crate::time::julian_date(2022, 6, 17, 0, 0, 0.0),
            orbit: Elements::circular(500_000.0, 45.0 * math::DEG, 0.0, 0.0),
            payload: SensorKind::Optical,
            ops: PayloadOps::TargetOnly,
            power: PowerConfig::default(),
            mass: MassModel::default(),
            limits: ResourceLimits::default(),
            force: ForceModel::default(),
            aoi: BoundingBox::sylhet_basin(),
            duration: DAY,
            step: 30.0,
            weather: Vec::new(),
        }
    }

    fn weather_at(&self, t: f64) -> Weather {
        let mut w = Weather::default();
        for s in &self.weather {
            if s.t <= t {
                w = Weather {
                    cloud_fraction: s.cloud_fraction,
                    rain_rate: s.rain_rate,
                };
            } else {
                break;
            }
        }
        w
    }
}

#[derive(Clone, Copy, Debug, PartialEq)]
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
pub struct MassBudget {
    pub bus_kg: f64,
    pub payload_kg: f64,
    pub array_kg: f64,
    pub battery_kg: f64,
    pub total_kg: f64,
    pub limit_kg: f64,
}

#[derive(Clone, Copy, Debug, PartialEq)]
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
pub struct Sample {
    pub t: f64,
    pub lat_deg: f64,
    pub lon_deg: f64,
    pub alt_km: f64,
    /// Visible fraction of the solar disk (0 = umbra).
    pub illumination: f64,
    pub p_solar: f64,
    pub p_load: f64,
    pub p_net: f64,
    pub battery_wh: f64,
    pub in_access: bool,
    pub payload_active: bool,
    pub safe_mode: bool,
}

#[derive(Clone, Debug, PartialEq)]
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
pub struct Pass {
    pub t_start: f64,
    pub t_end: f64,
    pub outcome: ImagingOutcome,
    pub cloud_fraction: f64,
    pub rain_rate: f64,
    pub sun_elevation_deg: f64,
    /// LaTeX for the deciding condition.
    pub equation: String,
}

#[derive(Clone, Debug, PartialEq)]
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
pub struct LimitState {
    /// Time of the first occurrence [s].
    pub t: f64,
    pub code: String,
    pub message: String,
    /// Equation with the values at the first occurrence.
    pub equation: String,
    /// How many times the limit was hit during the run.
    pub occurrences: u32,
}

#[derive(Clone, Debug, PartialEq)]
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
pub struct Summary {
    pub period_min: f64,
    pub perigee_alt_km: f64,
    pub apogee_alt_km: f64,
    pub circular_velocity_kms: f64,
    pub nodal_precession_deg_per_day: f64,
    pub initial_beta_deg: f64,
    pub analytic_eclipse_fraction: f64,
    pub simulated_eclipse_fraction: f64,
    pub orbit_average_p_net: f64,
    pub min_battery_wh: f64,
    pub passes: usize,
    pub successful_images: usize,
    pub integrator: Stats,
}

#[derive(Clone, Debug, PartialEq)]
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
pub struct MissionResult {
    pub mass: MassBudget,
    pub samples: Vec<Sample>,
    pub passes: Vec<Pass>,
    pub limit_states: Vec<LimitState>,
    pub summary: Summary,
}

/// Access-detection resolution [s] (≈ 35 km of ground track).
const ACCESS_STEP: f64 = 5.0;

fn limit(t: f64, code: &str, message: String, equation: String) -> LimitState {
    LimitState {
        t,
        code: String::from(code),
        message,
        equation,
        occurrences: 1,
    }
}

/// Record a limit state, folding repeats (e.g. safe-mode cycling every orbit)
/// into the first occurrence.
fn record(states: &mut Vec<LimitState>, new: LimitState) {
    match states.iter_mut().find(|l| l.code == new.code) {
        Some(existing) => existing.occurrences += 1,
        None => states.push(new),
    }
}

pub fn mass_budget(cfg: &MissionConfig) -> MassBudget {
    let payload = Payload::of_kind(cfg.payload);
    let array_kg = cfg.power.array_area * cfg.mass.array_kg_per_m2;
    let battery_kg = cfg.power.battery_capacity_wh / cfg.mass.battery_wh_per_kg;
    MassBudget {
        bus_kg: cfg.mass.bus_dry_kg,
        payload_kg: payload.mass_kg,
        array_kg,
        battery_kg,
        total_kg: cfg.mass.bus_dry_kg + payload.mass_kg + array_kg + battery_kg,
        limit_kg: cfg.limits.max_mass_kg,
    }
}

/// Design-rule checks that do not need a propagation.
pub fn check_design(cfg: &MissionConfig, mass: &MassBudget) -> Vec<LimitState> {
    let mut out = Vec::new();
    if mass.total_kg > cfg.limits.max_mass_kg {
        out.push(limit(
            0.0,
            "MASS_OVER_LIMIT",
            format!("Spacecraft mass {:.1} kg exceeds the {:.0} kg launch allocation.", mass.total_kg, mass.limit_kg),
            format!(
                "m_{{tot}} = m_{{bus}} + m_{{payload}} + m_{{array}} + m_{{batt}} = {:.1} + {:.1} + {:.1} + {:.1} = {:.1}\\,\\text{{kg}} > {:.0}\\,\\text{{kg}}",
                mass.bus_kg, mass.payload_kg, mass.array_kg, mass.battery_kg, mass.total_kg, mass.limit_kg
            ),
        ));
    }
    if cfg.power.array_area > cfg.limits.max_array_area {
        out.push(limit(
            0.0,
            "ARRAY_OVER_LIMIT",
            format!(
                "Solar array area {:.2} m² exceeds the {:.2} m² fairing envelope.",
                cfg.power.array_area, cfg.limits.max_array_area
            ),
            format!(
                "A_{{array}} = {:.2}\\,\\text{{m}}^2 > {:.2}\\,\\text{{m}}^2",
                cfg.power.array_area, cfg.limits.max_array_area
            ),
        ));
    }
    if cfg.power.battery_capacity_wh > cfg.limits.max_battery_wh {
        out.push(limit(
            0.0,
            "BATTERY_OVER_LIMIT",
            format!(
                "Battery capacity {:.0} Wh exceeds the {:.0} Wh limit.",
                cfg.power.battery_capacity_wh, cfg.limits.max_battery_wh
            ),
            format!(
                "C_{{batt}} = {:.0}\\,\\text{{Wh}} > {:.0}\\,\\text{{Wh}}",
                cfg.power.battery_capacity_wh, cfg.limits.max_battery_wh
            ),
        ));
    }
    let rp = cfg.orbit.periapsis_radius();
    if rp - R_EARTH < KARMAN_LINE {
        out.push(limit(
            0.0,
            "SUBORBITAL",
            format!(
                "Perigee altitude {:.1} km is below the 100 km Kármán line: the vehicle re-enters.",
                (rp - R_EARTH) / 1000.0
            ),
            format!(
                "h_p = a(1-e) - R_\\oplus = {:.1}\\,\\text{{km}} < 100\\,\\text{{km}}",
                (rp - R_EARTH) / 1000.0
            ),
        ));
    }
    out
}

fn pass_equation(payload: &Payload, outcome: ImagingOutcome, w: Weather, sun_el: f64) -> String {
    match outcome {
        ImagingOutcome::Success if payload.kind == SensorKind::Sar => {
            String::from("\\lambda_{C} \\approx 5.6\\,\\text{cm} \\gg d_{droplet}\\ \\Rightarrow\\ \\text{clouds and rain are transparent to C-band SAR}")
        }
        ImagingOutcome::Success => format!(
            "f_{{cloud}} = {:.2} \\le {:.2},\\ R = {:.2}\\,\\text{{mm/h}} \\le {:.1},\\ \\theta_\\odot = {:.1}^\\circ \\ge {:.0}^\\circ",
            w.cloud_fraction,
            payload.max_cloud_fraction,
            w.rain_rate,
            payload.max_rain_rate,
            sun_el * RAD,
            payload.min_sun_elevation * RAD
        ),
        ImagingOutcome::CloudObscured => format!("f_{{cloud}} = {:.2} > {:.2}", w.cloud_fraction, payload.max_cloud_fraction),
        ImagingOutcome::RainObscured => {
            format!("R_{{IMERG}} = {:.2}\\,\\text{{mm/h}} > {:.1}\\,\\text{{mm/h}}", w.rain_rate, payload.max_rain_rate)
        }
        ImagingOutcome::TargetInDarkness => {
            format!("\\theta_\\odot = {:.1}^\\circ < {:.0}^\\circ", sun_el * RAD, payload.min_sun_elevation * RAD)
        }
        ImagingOutcome::PowerSafeMode => String::from("E_{batt} < C_{batt}(1 - DoD_{max})\\ \\Rightarrow\\ \\text{payload off}"),
    }
}

/// Run the mission.
pub fn run(cfg: &MissionConfig) -> MissionResult {
    let payload = Payload::of_kind(cfg.payload);
    let mass = mass_budget(cfg);
    let mut limit_states = check_design(cfg, &mass);

    let el = &cfg.orbit;
    let init = elements::to_state(el);
    let sun0 = environment::sun_position_mod(cfg.epoch_jd);
    let beta0 = environment::beta_angle(init.r, init.v, sun0);
    let mean_alt = el.a - R_EARTH;

    let mut prop = Propagator::new(init, cfg.force);
    let mut battery = Battery {
        energy_wh: cfg.power.battery_capacity_wh,
    };
    let floor = cfg.power.floor_wh();
    let recover = floor + 0.1 * cfg.power.battery_capacity_wh;
    let mut safe_mode = false;

    let n = (cfg.duration / cfg.step) as usize;
    let mut samples = Vec::with_capacity(n + 1);
    let mut passes: Vec<Pass> = Vec::new();
    let mut in_pass = false;
    let mut sum_p_net = 0.0;
    let mut sum_shadow = 0.0;
    let mut min_batt = battery.energy_wh;

    let target = cfg.aoi.centre();

    // Passes over a ~150 km AOI last tens of seconds, so access is evaluated
    // on a finer grid than the output step.
    let substeps = libm::ceil(cfg.step / ACCESS_STEP).max(1.0) as usize;
    let images = match cfg.ops {
        PayloadOps::TargetOnly => true,
        PayloadOps::DutyCycle { fraction } => fraction > 0.0,
    };

    for k in 0..=n {
        let t = k as f64 * cfg.step;
        let state = match prop.step_to(t) {
            Ok(s) => s,
            Err(PropagationError::Impact { t })
            | Err(PropagationError::StepSizeUnderflow { t }) => {
                limit_states.push(limit(
                    t,
                    "REENTRY",
                    format!(
                        "The spacecraft re-entered the atmosphere at T+{:.1} h.",
                        t / 3600.0
                    ),
                    String::from(r"|\mathbf{r}| < R_\oplus"),
                ));
                break;
            }
        };
        let jd = cfg.epoch_jd + t / DAY;
        let sun = environment::sun_position_mod(jd);
        let illum = environment::illumination_fraction(state.r, sun);
        let sub = frames::subsatellite_point(state.r, jd);

        // Access and pass bookkeeping over [t, t + step).
        let m = if k < n { substeps } else { 1 };
        let mut in_view = 0usize;
        for j in 0..m {
            let tj = t + j as f64 * cfg.step / m as f64;
            let sj = if j == 0 {
                state
            } else {
                match prop.step_to(tj) {
                    Ok(s) => s,
                    Err(_) => break, // reported at the next output step
                }
            };
            let jdj = cfg.epoch_jd + tj / DAY;
            let subj = if j == 0 {
                sub
            } else {
                frames::subsatellite_point(sj.r, jdj)
            };
            let (inner, outer) = payload.ground_range(subj.h);
            if !cfg.aoi.in_access(subj, inner, outer) {
                in_pass = false;
                continue;
            }
            in_view += 1;
            let w = cfg.weather_at(tj);
            let sun_el = environment::solar_elevation(target, jdj);
            let outcome = sensors::evaluate(&payload, w, sun_el, images && !safe_mode);
            if !in_pass {
                passes.push(Pass {
                    t_start: tj,
                    t_end: tj,
                    outcome,
                    cloud_fraction: w.cloud_fraction,
                    rain_rate: w.rain_rate,
                    sun_elevation_deg: sun_el * RAD,
                    equation: pass_equation(&payload, outcome, w, sun_el),
                });
                in_pass = true;
            } else if let Some(p) = passes.last_mut() {
                p.t_end = tj;
                if p.outcome != ImagingOutcome::Success && outcome == ImagingOutcome::Success {
                    p.outcome = outcome;
                    p.cloud_fraction = w.cloud_fraction;
                    p.rain_rate = w.rain_rate;
                    p.sun_elevation_deg = sun_el * RAD;
                    p.equation = pass_equation(&payload, outcome, w, sun_el);
                }
            }
        }
        let access_fraction = in_view as f64 / m as f64;
        let in_access = in_view > 0;

        let payload_power = if safe_mode {
            0.0
        } else {
            let duty = match cfg.ops {
                PayloadOps::TargetOnly => access_fraction,
                PayloadOps::DutyCycle { fraction } => fraction.clamp(0.0, 1.0),
            };
            payload.standby_power + duty * (payload.active_power - payload.standby_power)
        };
        let payload_active = !safe_mode && in_access && images;

        let p_solar = cfg.power.solar_power(illum, (sun - state.r).norm());
        let p_load = cfg.power.bus_power + payload_power;
        let p_net = p_solar - p_load;

        samples.push(Sample {
            t,
            lat_deg: sub.lat * RAD,
            lon_deg: sub.lon * RAD,
            alt_km: sub.h / 1000.0,
            illumination: illum,
            p_solar,
            p_load,
            p_net,
            battery_wh: battery.energy_wh,
            in_access,
            payload_active,
            safe_mode,
        });

        if k < n {
            sum_p_net += p_net;
            sum_shadow += 1.0 - illum;
            battery.apply(&cfg.power, p_net, cfg.step);
            min_batt = min_batt.min(battery.energy_wh);
            if !safe_mode && battery.energy_wh < floor {
                safe_mode = true;
                record(
                    &mut limit_states,
                    limit(
                    t + cfg.step,
                    "BATTERY_DEPTH_OF_DISCHARGE",
                    format!(
                        "Battery fell below its {:.0} % depth-of-discharge floor; payload switched off (safe mode).",
                        cfg.power.max_depth_of_discharge * 100.0
                    ),
                    format!(
                        "E_{{batt}} = {:.0}\\,\\text{{Wh}} < C_{{batt}}(1 - DoD_{{max}}) = {:.0}\\,\\text{{Wh}};\\quad P_{{net}} = P_{{solar}} - P_{{payload}} - P_{{bus}} = {:.0} - {:.0} - {:.0} = {:.0}\\,\\text{{W}}",
                        battery.energy_wh, floor, p_solar, payload_power, cfg.power.bus_power, p_net
                    ),
                    ),
                );
            } else if safe_mode && battery.energy_wh > recover {
                safe_mode = false;
            }
            if battery.energy_wh <= 0.0 {
                limit_states.push(limit(
                    t + cfg.step,
                    "BATTERY_DEPLETED",
                    String::from("Battery fully depleted: loss of mission."),
                    String::from("E_{batt} \\le 0"),
                ));
                break;
            }
        }
    }

    let steps = samples.len().saturating_sub(1).max(1) as f64;
    let orbit_average_p_net = sum_p_net / steps;
    if orbit_average_p_net < 0.0 {
        limit_states.push(limit(
            0.0,
            "NEGATIVE_ENERGY_BALANCE",
            format!("Average net power is {orbit_average_p_net:.0} W: the battery drains every orbit."),
            format!(
                "\\bar P_{{net}} = \\overline{{P_{{solar}}}} - \\overline{{P_{{payload}}}} - P_{{bus}} = {orbit_average_p_net:.0}\\,\\text{{W}} < 0"
            ),
        ));
    }

    let successful_images = passes
        .iter()
        .filter(|p| p.outcome == ImagingOutcome::Success)
        .count();
    let summary = Summary {
        period_min: el.period() / 60.0,
        perigee_alt_km: (el.periapsis_radius() - R_EARTH) / 1000.0,
        apogee_alt_km: (el.apoapsis_radius() - R_EARTH) / 1000.0,
        circular_velocity_kms: elements::circular_velocity(el.a) / 1000.0,
        nodal_precession_deg_per_day: elements::nodal_precession_rate(el.a, el.e, el.i) * DAY * RAD,
        initial_beta_deg: beta0 * RAD,
        analytic_eclipse_fraction: environment::eclipse_fraction_circular(mean_alt, beta0),
        simulated_eclipse_fraction: sum_shadow / steps,
        orbit_average_p_net,
        min_battery_wh: min_batt,
        passes: passes.len(),
        successful_images,
        integrator: prop.stats,
    };

    MissionResult {
        mass,
        samples,
        passes,
        limit_states,
        summary,
    }
}
