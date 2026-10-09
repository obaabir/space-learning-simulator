//! Radio link budget (Story Campaign, chapter "The Signal": can the freed
//! aliens' transmitter reach their home star, and how long does it take?).
//!
//! Friis transmission equation and Eb/N0 margin as in Wertz et al., *SMAD*
//! ch. 16, and Sklar, *Digital Communications*.

use alloc::format;
use alloc::string::String;

use crate::math::{self, PI};

/// Speed of light in vacuum [m/s] (SI exact).
pub const SPEED_OF_LIGHT: f64 = 299_792_458.0;
/// Boltzmann constant [J/K] (SI exact).
pub const BOLTZMANN: f64 = 1.380_649e-23;
/// Light-year [m] (IAU: Julian year × c).
pub const LIGHT_YEAR: f64 = 9.460_730_472_580_8e15;

pub fn db(x: f64) -> f64 {
    10.0 * math::log10(x)
}

pub fn wavelength(frequency_hz: f64) -> f64 {
    SPEED_OF_LIGHT / frequency_hz
}

/// L_fs = (4π d / λ)², returned in dB.
pub fn free_space_path_loss_db(distance_m: f64, frequency_hz: f64) -> f64 {
    20.0 * math::log10(4.0 * PI * distance_m / wavelength(frequency_hz))
}

/// Parabolic antenna gain G = η (π D / λ)² (linear).
pub fn parabolic_gain(diameter_m: f64, frequency_hz: f64, efficiency: f64) -> f64 {
    let k = PI * diameter_m / wavelength(frequency_hz);
    efficiency * k * k
}

#[derive(Clone, Copy, Debug, PartialEq)]
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
pub struct LinkInput {
    pub tx_power_w: f64,
    pub tx_dish_m: f64,
    pub rx_dish_m: f64,
    pub frequency_hz: f64,
    pub distance_m: f64,
    pub aperture_efficiency: f64,
    /// Receiver system noise temperature [K].
    pub system_noise_temp_k: f64,
    pub data_rate_bps: f64,
    /// Eb/N0 needed by the modulation/coding scheme [dB].
    pub required_ebn0_db: f64,
}

#[derive(Clone, Debug, PartialEq)]
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
pub struct LinkResult {
    pub wavelength_m: f64,
    pub tx_gain_dbi: f64,
    pub rx_gain_dbi: f64,
    pub path_loss_db: f64,
    pub received_power_dbw: f64,
    /// N₀ = k T_s [dBW/Hz].
    pub noise_density_dbw_hz: f64,
    pub ebn0_db: f64,
    pub margin_db: f64,
    pub closes: bool,
    /// One-way light time d / c [s].
    pub light_time_s: f64,
    /// LaTeX for the telemetry drawer.
    pub equation: String,
}

/// E_b/N_0 = P_t + G_t + G_r − L_fs − 10log(k T_s) − 10log(R)   [dB]
pub fn link_budget(i: &LinkInput) -> LinkResult {
    let gt = db(parabolic_gain(
        i.tx_dish_m,
        i.frequency_hz,
        i.aperture_efficiency,
    ));
    let gr = db(parabolic_gain(
        i.rx_dish_m,
        i.frequency_hz,
        i.aperture_efficiency,
    ));
    let lfs = free_space_path_loss_db(i.distance_m, i.frequency_hz);
    let pr = db(i.tx_power_w) + gt + gr - lfs;
    let n0 = db(BOLTZMANN * i.system_noise_temp_k);
    let ebn0 = pr - n0 - db(i.data_rate_bps);
    let margin = ebn0 - i.required_ebn0_db;
    let equation = format!(
        "\\frac{{E_b}}{{N_0}} = P_t + G_t + G_r - L_{{fs}} - 10\\log_{{10}}(kT_s) - 10\\log_{{10}}R = {:.1} + {:.1} + {:.1} - {:.1} - ({:.1}) - {:.1} = {:.1}\\,\\text{{dB}}",
        db(i.tx_power_w),
        gt,
        gr,
        lfs,
        n0,
        db(i.data_rate_bps),
        ebn0
    );
    LinkResult {
        wavelength_m: wavelength(i.frequency_hz),
        tx_gain_dbi: gt,
        rx_gain_dbi: gr,
        path_loss_db: lfs,
        received_power_dbw: pr,
        noise_density_dbw_hz: n0,
        ebn0_db: ebn0,
        margin_db: margin,
        closes: margin >= 0.0,
        light_time_s: i.distance_m / SPEED_OF_LIGHT,
        equation,
    }
}
