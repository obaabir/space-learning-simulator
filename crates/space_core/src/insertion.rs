//! Ascent burnout → orbit classification ("did we make orbit?").

use alloc::format;
use alloc::string::String;

use crate::constants::{KARMAN_LINE, MU_EARTH, R_EARTH};
use crate::elements;
use crate::math;

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
#[cfg_attr(feature = "serde", serde(rename_all = "snake_case"))]
pub enum Trajectory {
    /// Periapsis below the Kármán line: re-enters within one revolution.
    Suborbital,
    Orbital,
    /// Specific energy ≥ 0: leaves Earth.
    Escape,
}

#[derive(Clone, Debug, PartialEq)]
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
pub struct InsertionResult {
    pub trajectory: Trajectory,
    /// Specific orbital energy ε [J/kg].
    pub energy: f64,
    pub semi_major_axis: f64,
    pub eccentricity: f64,
    pub periapsis_altitude: f64,
    pub apoapsis_altitude: f64,
    /// Circular speed at the burnout radius [m/s].
    pub circular_velocity: f64,
    /// LaTeX shown in the telemetry drawer (CLAUDE.md §5.3).
    pub equation: String,
}

/// Classify the orbit from burnout altitude [m], inertial speed [m/s] and
/// flight-path angle γ [rad] above the local horizontal.
///
/// ε = v²/2 − μ/r, a = −μ/(2ε), h = r v cos γ, e = √(1 + 2εh²/μ²), r_p = a(1 − e)
pub fn classify(altitude: f64, speed: f64, flight_path_angle: f64) -> InsertionResult {
    let r = R_EARTH + altitude;
    let energy = speed * speed / 2.0 - MU_EARTH / r;
    let h = r * speed * math::cos(flight_path_angle);
    let e = math::sqrt((1.0 + 2.0 * energy * h * h / (MU_EARTH * MU_EARTH)).max(0.0));
    let a = -MU_EARTH / (2.0 * energy);
    let v_circ = elements::circular_velocity(r);

    let (trajectory, rp, ra) = if energy >= 0.0 {
        (
            Trajectory::Escape,
            h * h / (MU_EARTH * (1.0 + e)),
            f64::INFINITY,
        )
    } else {
        let rp = a * (1.0 - e);
        let ra = a * (1.0 + e);
        let t = if rp - R_EARTH < KARMAN_LINE {
            Trajectory::Suborbital
        } else {
            Trajectory::Orbital
        };
        (t, rp, ra)
    };

    let equation = format!(
        "r_p = a(1-e) = {:.1}\\,\\text{{km}}\\;(h_p = {:.1}\\,\\text{{km}});\\quad v = {:.3}\\,\\text{{km/s}}\\ \\text{{vs}}\\ v_{{circ}} = \\sqrt{{\\mu/r}} = {:.3}\\,\\text{{km/s}}",
        rp / 1000.0,
        (rp - R_EARTH) / 1000.0,
        speed / 1000.0,
        v_circ / 1000.0
    );

    InsertionResult {
        trajectory,
        energy,
        semi_major_axis: a,
        eccentricity: e,
        periapsis_altitude: rp - R_EARTH,
        apoapsis_altitude: ra - R_EARTH,
        circular_velocity: v_circ,
        equation,
    }
}
