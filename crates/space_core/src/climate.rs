//! Climate chapters of the Story Campaign.
//!
//! * "The Thaw": a positive-degree-day glacier melt model (Hock 2003,
//!   *J. Hydrology* 282:104–115; Braithwaite 1995) driven by a linear
//!   warming trend, answering "how many years until the ice that hides the
//!   UFO is gone?".
//! * "The Thirst": converting a volume of water removed from the ocean into
//!   global mean sea-level change (Eakins & Sharman 2010, NOAA ETOPO1).
//!
//! Simplifications (disclosed in the UI): a single point on the glacier, no
//! ice flow, accumulation as a constant input, sinusoidal annual cycle.

use alloc::format;
use alloc::string::String;
use alloc::vec::Vec;

use crate::math::{self, TAU};

/// Ice density / water density (ρ_ice = 917 kg/m³).
pub const ICE_TO_WATER: f64 = 0.917;
/// Global ocean surface area [m²] (Eakins & Sharman 2010: 361.9 × 10⁶ km²).
pub const OCEAN_AREA: f64 = 3.619e14;
/// Global ocean volume [m³] (Eakins & Sharman 2010: 1.335 × 10⁹ km³).
pub const OCEAN_VOLUME: f64 = 1.335e18;

#[derive(Clone, Copy, Debug, PartialEq)]
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
pub struct GlacierInput {
    /// Ice thickness above the buried object [m].
    pub ice_thickness_m: f64,
    /// Present-day mean annual air temperature at the site [°C].
    pub mean_annual_temp_c: f64,
    /// Half the summer–winter temperature range [°C].
    pub annual_amplitude_c: f64,
    /// Warming trend [°C/year].
    pub warming_rate_c_per_year: f64,
    /// Warming stops increasing after this much [°C].
    pub max_warming_c: f64,
    /// Degree-day factor for ice [mm w.e. °C⁻¹ day⁻¹] (Hock 2003: ≈ 6–20).
    pub ddf_ice_mm: f64,
    /// Snowfall accumulation [m water equivalent per year].
    pub accumulation_m_we: f64,
    pub max_years: u32,
}

#[derive(Clone, Copy, Debug, PartialEq)]
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
pub struct GlacierYear {
    pub year: u32,
    pub mean_temp_c: f64,
    pub positive_degree_days: f64,
    pub melt_m_we: f64,
    pub ice_remaining_m: f64,
}

#[derive(Clone, Debug, PartialEq)]
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
pub struct GlacierResult {
    /// First year the ice is gone, if within `max_years`.
    pub years_to_exposure: Option<u32>,
    pub series: Vec<GlacierYear>,
    pub equation: String,
}

/// Positive degree days for one year of daily temperatures
/// T(d) = T̄ + A sin(2π d / 365): PDD = Σ max(T(d), 0).
pub fn positive_degree_days(mean_c: f64, amplitude_c: f64) -> f64 {
    (0..365)
        .map(|d| mean_c + amplitude_c * math::sin(TAU * d as f64 / 365.0))
        .filter(|t| *t > 0.0)
        .sum()
}

/// Year-by-year ice loss: M = DDF · PDD, Δh_ice = (c − M) / 0.917.
pub fn glacier_melt(i: &GlacierInput) -> GlacierResult {
    let mut ice = i.ice_thickness_m;
    let mut series = Vec::new();
    let mut exposure = None;
    for year in 1..=i.max_years {
        let warming = (i.warming_rate_c_per_year * year as f64).min(i.max_warming_c);
        let mean = i.mean_annual_temp_c + warming;
        let pdd = positive_degree_days(mean, i.annual_amplitude_c);
        let melt = i.ddf_ice_mm * pdd / 1000.0;
        ice = (ice + (i.accumulation_m_we - melt) / ICE_TO_WATER).max(0.0);
        series.push(GlacierYear {
            year,
            mean_temp_c: mean,
            positive_degree_days: pdd,
            melt_m_we: melt,
            ice_remaining_m: ice,
        });
        if ice <= 0.0 {
            exposure = Some(year);
            break;
        }
    }
    let last = series.last().copied();
    let equation = match last {
        Some(y) => format!(
            "M = \\mathrm{{DDF}}\\cdot\\mathrm{{PDD}} = {:.1}\\,\\tfrac{{\\text{{mm}}}}{{^\\circ\\text{{C d}}}} \\times {:.0}\\,^\\circ\\text{{C d}} = {:.2}\\,\\text{{m w.e./yr}};\\quad \\Delta h_{{ice}} = \\frac{{c - M}}{{0.917}}",
            i.ddf_ice_mm, y.positive_degree_days, y.melt_m_we
        ),
        None => String::new(),
    };
    GlacierResult {
        years_to_exposure: exposure,
        series,
        equation,
    }
}

/// Global mean sea-level change [m] from removing `volume_m3` of seawater:
/// Δh = −V / A_ocean (negative = sea level falls).
pub fn sea_level_change(volume_m3: f64) -> f64 {
    -volume_m3 / OCEAN_AREA
}

#[derive(Clone, Debug, PartialEq)]
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
pub struct OceanDrawdown {
    pub volume_removed_m3: f64,
    pub sea_level_change_m: f64,
    pub fraction_of_ocean: f64,
    pub equation: String,
}

/// Effect of removing `rate_km3_per_day` of seawater for `days` days.
pub fn ocean_drawdown(rate_km3_per_day: f64, days: f64) -> OceanDrawdown {
    let v = rate_km3_per_day * 1e9 * days;
    let dh = sea_level_change(v);
    OceanDrawdown {
        volume_removed_m3: v,
        sea_level_change_m: dh,
        fraction_of_ocean: v / OCEAN_VOLUME,
        equation: format!(
            "\\Delta h = -\\frac{{V}}{{A_{{ocean}}}} = -\\frac{{{:.3e}\\,\\text{{m}}^3}}{{3.619\\times10^{{14}}\\,\\text{{m}}^2}} = {:.3}\\,\\text{{m}}",
            v, dh
        ),
    }
}
