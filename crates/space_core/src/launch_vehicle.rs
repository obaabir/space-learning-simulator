//! Launch-vehicle performance: Tsiolkovsky rocket equation per stage,
//! liftoff thrust-to-weight, and the Δv needed to reach low Earth orbit from
//! a given launch latitude (Wertz et al., *SMAD* ch. 18; Curtis §11.3).

use alloc::format;
use alloc::string::String;
use alloc::vec::Vec;

use crate::constants::{MU_EARTH, OMEGA_EARTH, R_EARTH};
use crate::math;

/// Standard gravity g₀ [m/s²] (CGPM 1901, exact).
pub const G0: f64 = 9.806_65;

#[derive(Clone, Debug, PartialEq)]
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
pub struct Stage {
    pub name: String,
    pub dry_mass_kg: f64,
    pub propellant_mass_kg: f64,
    pub engines: u32,
    /// Per-engine sea-level thrust [N] (0 for vacuum-only stages).
    pub thrust_sl_n: f64,
    /// Per-engine vacuum thrust [N].
    pub thrust_vac_n: f64,
    pub isp_sl_s: f64,
    pub isp_vac_s: f64,
}

#[derive(Clone, Debug, PartialEq)]
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
pub struct Vehicle {
    /// Stages in firing order (first stage first).
    pub stages: Vec<Stage>,
    pub payload_kg: f64,
}

#[derive(Clone, Debug, PartialEq)]
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
pub struct StagePerformance {
    pub name: String,
    pub initial_mass_kg: f64,
    pub final_mass_kg: f64,
    /// Effective Isp used for this stage's Δv [s].
    pub isp_s: f64,
    pub delta_v: f64,
}

#[derive(Clone, Debug, PartialEq)]
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
pub struct Performance {
    pub liftoff_mass_kg: f64,
    pub liftoff_thrust_n: f64,
    pub thrust_to_weight: f64,
    pub stages: Vec<StagePerformance>,
    pub total_delta_v: f64,
    /// Δv needed for the target orbit from the launch latitude.
    pub required_delta_v: f64,
    pub margin: f64,
    pub reaches_orbit: bool,
    pub equation: String,
}

/// Tsiolkovsky: Δv = I_sp g₀ ln(m₀ / m_f).
pub fn rocket_equation(isp_s: f64, m0: f64, mf: f64) -> f64 {
    isp_s * G0 * math::ln(m0 / mf)
}

/// Δv to reach a circular orbit at `altitude` launching due east from
/// `latitude`: v_circ + losses − ω⊕ R⊕ cos φ. `losses` lumps gravity, drag
/// and steering losses (SMAD: typically 1.5–2.0 km/s to LEO).
pub fn delta_v_to_orbit(altitude: f64, latitude: f64, losses: f64) -> f64 {
    math::sqrt(MU_EARTH / (R_EARTH + altitude)) + losses
        - OMEGA_EARTH * R_EARTH * math::cos(latitude)
}

/// Ideal Δv of each stage. The first stage uses the mean of sea-level and
/// vacuum Isp (it climbs out of the atmosphere while burning); upper stages
/// use vacuum Isp.
pub fn performance(v: &Vehicle, target_altitude: f64, latitude: f64, losses: f64) -> Performance {
    let total_mass: f64 = v.payload_kg
        + v.stages
            .iter()
            .map(|s| s.dry_mass_kg + s.propellant_mass_kg)
            .sum::<f64>();
    let first = v.stages.first();
    let liftoff_thrust = first.map_or(0.0, |s| s.thrust_sl_n * s.engines as f64);
    let twr = liftoff_thrust / (total_mass * G0);

    let mut mass = total_mass;
    let mut stages = Vec::with_capacity(v.stages.len());
    for (k, s) in v.stages.iter().enumerate() {
        let isp = if k == 0 {
            0.5 * (s.isp_sl_s + s.isp_vac_s)
        } else {
            s.isp_vac_s
        };
        let m0 = mass;
        let mf = m0 - s.propellant_mass_kg;
        stages.push(StagePerformance {
            name: s.name.clone(),
            initial_mass_kg: m0,
            final_mass_kg: mf,
            isp_s: isp,
            delta_v: rocket_equation(isp, m0, mf),
        });
        mass = mf - s.dry_mass_kg; // stage separation
    }
    let total: f64 = stages.iter().map(|s| s.delta_v).sum();
    let required = delta_v_to_orbit(target_altitude, latitude, losses);
    let equation = format!(
        "\\Delta v = \\sum_k I_{{sp,k}}\\,g_0 \\ln\\frac{{m_{{0,k}}}}{{m_{{f,k}}}} = {:.2}\\,\\text{{km/s}}\\quad\\text{{vs}}\\quad v_{{circ}} + \\Delta v_{{loss}} - \\omega_\\oplus R_\\oplus\\cos\\varphi = {:.2}\\,\\text{{km/s}};\\quad \\frac{{T}}{{W}} = {:.2}",
        total / 1000.0,
        required / 1000.0,
        twr
    );
    Performance {
        liftoff_mass_kg: total_mass,
        liftoff_thrust_n: liftoff_thrust,
        thrust_to_weight: twr,
        stages,
        total_delta_v: total,
        required_delta_v: required,
        margin: total - required,
        reaches_orbit: total >= required && twr > 1.0,
        equation,
    }
}
