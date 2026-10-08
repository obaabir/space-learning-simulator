//! Sun position, eclipse geometry and the solar beta angle.

use crate::constants::{AU, R_EARTH, R_SUN};
use crate::frames::{self, Geodetic};
use crate::math::{self, DEG, PI};
use crate::time;
use crate::vec3::Vec3;

/// Low-precision Sun position vector [m] in the mean-of-date frame
/// (Astronomical Almanac / Vallado Algorithm 29; ≈ 0.01° accuracy 1950–2050).
pub fn sun_position_mod(jd_utc: f64) -> Vec3 {
    let t = time::centuries_ut1(jd_utc);
    let lambda_m = (280.460 + 36_000.771 * t) * DEG;
    let m = math::wrap_two_pi((357.529_109_2 + 35_999.050_34 * t) * DEG);
    let lambda =
        lambda_m + (1.914_666_471 * math::sin(m) + 0.019_994_643 * math::sin(2.0 * m)) * DEG;
    let r_au = 1.000_140_612 - 0.016_708_617 * math::cos(m) - 0.000_139_589 * math::cos(2.0 * m);
    let eps = (23.439_291 - 0.013_004_2 * t) * DEG;
    let r = r_au * AU;
    Vec3::new(
        r * math::cos(lambda),
        r * math::cos(eps) * math::sin(lambda),
        r * math::sin(eps) * math::sin(lambda),
    )
}

/// Fraction of the solar disk visible from `r_sat` (0 = umbra, 1 = full Sun),
/// treating Earth and Sun as spheres (Montenbruck & Gill, *Satellite Orbits*,
/// §3.4.2):
///
/// a = asin(R☉/|s−r|), b = asin(R⊕/|r|), c = ∠(−r, s−r);
/// ν = 1 − A_overlap(a, b, c) / (π a²)
pub fn illumination_fraction(r_sat: Vec3, r_sun: Vec3) -> f64 {
    let to_sun = r_sun - r_sat;
    let a = math::asin(R_SUN / to_sun.norm());
    let b = math::asin(R_EARTH / r_sat.norm());
    let c = (-r_sat).angle_to(to_sun);

    if c >= a + b {
        return 1.0;
    }
    if c <= b - a {
        return 0.0;
    }
    if c <= a - b {
        // Annular: Earth disk entirely inside the solar disk.
        return 1.0 - (b * b) / (a * a);
    }
    let x = (c * c + a * a - b * b) / (2.0 * c);
    let y = math::sqrt((a * a - x * x).max(0.0));
    let area = a * a * math::acos(x / a) + b * b * math::acos((c - x) / b) - c * y;
    (1.0 - area / (PI * a * a)).clamp(0.0, 1.0)
}

/// Solar beta angle [rad]: elevation of the Sun above the orbit plane.
/// β = asin(ĥ · ŝ)
pub fn beta_angle(r: Vec3, v: Vec3, r_sun: Vec3) -> f64 {
    math::asin(r.cross(v).unit().dot(r_sun.unit()))
}

/// Analytic eclipse fraction of a circular orbit (cylindrical shadow,
/// Wertz *SMAD* eq. 5-6):
///
/// f_E = (1/π) · acos( √(h² + 2R⊕h) / ((R⊕ + h) cos β) ), 0 if the argument ≥ 1.
pub fn eclipse_fraction_circular(altitude: f64, beta: f64) -> f64 {
    let h = altitude;
    let arg = math::sqrt(h * h + 2.0 * R_EARTH * h) / ((R_EARTH + h) * math::cos(beta));
    if arg >= 1.0 {
        0.0
    } else {
        math::acos(arg) / PI
    }
}

/// Solar elevation [rad] at a ground point (for optical imaging: the target
/// must be lit).
pub fn solar_elevation(site: Geodetic, jd_utc: f64) -> f64 {
    let sun_ecef = frames::r_mod_to_ecef(sun_position_mod(jd_utc), jd_utc);
    frames::elevation(site, sun_ecef)
}
