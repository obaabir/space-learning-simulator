//! Payload models for the "Watch Over Bangladesh" scenario (CLAUDE.md §3).

use crate::constants::R_EARTH;
use crate::math::{self, DEG, FRAC_PI_2};

#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
#[cfg_attr(feature = "serde", serde(rename_all = "snake_case"))]
pub enum SensorKind {
    Optical,
    Sar,
}

#[derive(Clone, Copy, Debug, PartialEq)]
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
pub struct Payload {
    pub kind: SensorKind,
    pub mass_kg: f64,
    /// Power while imaging [W].
    pub active_power: f64,
    /// Power while idle but on [W].
    pub standby_power: f64,
    /// Inner edge of the accessible swath as an off-nadir angle [rad]
    /// (0 for nadir-centred optics; > 0 for side-looking SAR).
    pub min_off_nadir: f64,
    /// Outer edge of the accessible swath as an off-nadir angle [rad].
    pub max_off_nadir: f64,
    /// Optical only: imaging fails when cloud fraction exceeds this.
    pub max_cloud_fraction: f64,
    /// Optical only: imaging fails when IMERG rain rate exceeds this [mm/h].
    pub max_rain_rate: f64,
    /// Optical only: minimum solar elevation at the target [rad].
    pub min_sun_elevation: f64,
}

impl Payload {
    /// Multispectral imager: 30 kg, 50 W (CLAUDE.md §3).
    pub fn optical() -> Self {
        Self {
            kind: SensorKind::Optical,
            mass_kg: 30.0,
            active_power: 50.0,
            standby_power: 5.0,
            min_off_nadir: 0.0,
            max_off_nadir: 7.5 * DEG,
            max_cloud_fraction: 0.70,
            max_rain_rate: 2.0,
            min_sun_elevation: 10.0 * DEG,
        }
    }

    /// C-band SAR: 220 kg, 850 W peak (CLAUDE.md §3). Look angles bracket
    /// Sentinel-1 Interferometric Wide swath geometry.
    pub fn sar() -> Self {
        Self {
            kind: SensorKind::Sar,
            mass_kg: 220.0,
            active_power: 850.0,
            standby_power: 40.0,
            min_off_nadir: 20.0 * DEG,
            max_off_nadir: 40.0 * DEG,
            max_cloud_fraction: f64::INFINITY,
            max_rain_rate: f64::INFINITY,
            min_sun_elevation: -FRAC_PI_2,
        }
    }

    pub fn of_kind(kind: SensorKind) -> Self {
        match kind {
            SensorKind::Optical => Self::optical(),
            SensorKind::Sar => Self::sar(),
        }
    }

    /// Ground range band [inner, outer] (Earth central angle, rad) that the
    /// sensor can reach from `altitude`.
    pub fn ground_range(&self, altitude: f64) -> (f64, f64) {
        (
            earth_central_angle(self.min_off_nadir, altitude),
            earth_central_angle(self.max_off_nadir, altitude),
        )
    }
}

/// Earth central angle λ to the ground point seen at off-nadir angle η from
/// altitude h (spherical Earth, SMAD §8.3):
///
/// cos ε = sin η / ρ, ρ = R⊕/(R⊕ + h);  λ = 90° − η − ε
///
/// If η exceeds the horizon angle the horizon distance is returned.
pub fn earth_central_angle(off_nadir: f64, altitude: f64) -> f64 {
    let rho = R_EARTH / (R_EARTH + altitude);
    let cos_eps = math::sin(off_nadir) / rho;
    if cos_eps >= 1.0 {
        return math::acos(rho); // horizon
    }
    FRAC_PI_2 - off_nadir - math::acos(cos_eps)
}

/// Weather over the target at a given time.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
pub struct Weather {
    /// Cloud fraction 0..1.
    pub cloud_fraction: f64,
    /// GPM IMERG precipitation rate [mm/h].
    pub rain_rate: f64,
}

/// Why an imaging opportunity succeeded or failed.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
#[cfg_attr(feature = "serde", serde(rename_all = "snake_case"))]
pub enum ImagingOutcome {
    Success,
    CloudObscured,
    RainObscured,
    TargetInDarkness,
    PowerSafeMode,
}

/// Decide whether a pass over the target yields a usable flood image.
pub fn evaluate(
    payload: &Payload,
    weather: Weather,
    sun_elevation: f64,
    power_ok: bool,
) -> ImagingOutcome {
    if !power_ok {
        return ImagingOutcome::PowerSafeMode;
    }
    if payload.kind == SensorKind::Sar {
        return ImagingOutcome::Success;
    }
    if sun_elevation < payload.min_sun_elevation {
        ImagingOutcome::TargetInDarkness
    } else if weather.cloud_fraction > payload.max_cloud_fraction {
        ImagingOutcome::CloudObscured
    } else if weather.rain_rate > payload.max_rain_rate {
        ImagingOutcome::RainObscured
    } else {
        ImagingOutcome::Success
    }
}
