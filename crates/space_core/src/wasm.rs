//! WebAssembly bindings. JSON in, JSON out: the frontend never re-implements
//! physics, it only renders what this layer returns (CLAUDE.md §5.2).

use alloc::string::String;
use alloc::vec::Vec;

use wasm_bindgen::prelude::*;

use crate::constants::{DAY, R_EARTH};
use crate::elements;
use crate::insertion;
use crate::math::{DEG, RAD};
use crate::mission::{self, MissionConfig};
use crate::oem::{self, OemPoint};
use crate::propagator::Propagator;

fn parse(config_json: &str) -> Result<MissionConfig, JsValue> {
    serde_json::from_str(config_json)
        .map_err(|e| JsValue::from_str(&alloc::format!("invalid mission config: {e}")))
}

fn to_json<T: serde::Serialize>(v: &T) -> Result<String, JsValue> {
    serde_json::to_string(v)
        .map_err(|e| JsValue::from_str(&alloc::format!("serialisation failed: {e}")))
}

/// Default Sylhet scenario config as JSON (angles in radians, SI units).
#[wasm_bindgen]
pub fn default_config() -> Result<String, JsValue> {
    to_json(&MissionConfig::sylhet_default())
}

/// Run a mission and return a `MissionResult` as JSON.
#[wasm_bindgen]
pub fn run_mission(config_json: &str) -> Result<String, JsValue> {
    let cfg = parse(config_json)?;
    to_json(&mission::run(&cfg))
}

/// Classify a burnout state (altitude m, speed m/s, flight-path angle deg).
#[wasm_bindgen]
pub fn classify_insertion(
    altitude_m: f64,
    speed_ms: f64,
    flight_path_deg: f64,
) -> Result<String, JsValue> {
    to_json(&insertion::classify(
        altitude_m,
        speed_ms,
        flight_path_deg * DEG,
    ))
}

/// Circular speed at an altitude [m/s].
#[wasm_bindgen]
pub fn circular_velocity(altitude_m: f64) -> f64 {
    elements::circular_velocity(R_EARTH + altitude_m)
}

/// J₂ nodal precession [deg/day] for a circular/elliptic orbit.
#[wasm_bindgen]
pub fn nodal_precession_deg_per_day(
    altitude_m: f64,
    eccentricity: f64,
    inclination_deg: f64,
) -> f64 {
    elements::nodal_precession_rate(R_EARTH + altitude_m, eccentricity, inclination_deg * DEG)
        * DAY
        * RAD
}

/// Research layer only — the Socratic tutor must never surface this value.
/// Returns NaN when no sun-synchronous inclination exists.
#[wasm_bindgen]
pub fn sun_synchronous_inclination_deg(altitude_m: f64, eccentricity: f64) -> f64 {
    elements::sun_synchronous_inclination(R_EARTH + altitude_m, eccentricity)
        .map_or(f64::NAN, |i| i * RAD)
}

/// CCSDS OEM (KVN, EME2000) for the configured orbit, sampled at `cfg.step`.
#[wasm_bindgen]
pub fn export_oem(
    config_json: &str,
    object_name: &str,
    creation_jd: f64,
) -> Result<String, JsValue> {
    let cfg = parse(config_json)?;
    let mut prop = Propagator::new(elements::to_state(&cfg.orbit), cfg.force);
    let n = (cfg.duration / cfg.step) as usize;
    let mut points = Vec::with_capacity(n + 1);
    for k in 0..=n {
        let t = k as f64 * cfg.step;
        match prop.step_to(t) {
            Ok(state) => points.push(OemPoint {
                jd_utc: cfg.epoch_jd + t / DAY,
                state,
            }),
            Err(_) => break,
        }
    }
    Ok(oem::write_oem(
        object_name,
        "SIM-0001",
        cfg.epoch_jd,
        creation_jd,
        &points,
    ))
}
