//! Reference frames: MOD-epoch (inertial), ECEF, WGS84 geodetic, EME2000.
//!
//! ## Approximations and error bounds (NASA-STD-7009 disclosure)
//! | Neglected term            | Max effect on ground position |
//! |---------------------------|-------------------------------|
//! | Nutation (Δψ ≤ 17.2″)     | ≈ 0.5 km                      |
//! | UT1 − UTC (≤ 0.9 s)       | ≈ 0.42 km at the equator      |
//! | Polar motion (≤ 0.3″)     | ≈ 10 m                        |
//! | Precession *during* a run | 50″/yr ⇒ < 0.1 km per week    |

use crate::constants::{OMEGA_EARTH, WGS84_A, WGS84_B, WGS84_E2};
use crate::math::{self, DEG};
use crate::time;
use crate::vec3::{Mat3, Vec3};

/// Greenwich Mean Sidereal Time [rad] for a UT1 (≈ UTC) Julian Date
/// (IAU-1982 model, Vallado eq. 3-47).
pub fn gmst(jd_ut1: f64) -> f64 {
    let t = time::centuries_ut1(jd_ut1);
    let seconds = 67_310.548_41 + (876_600.0 * 3600.0 + 8_640_184.812_866) * t + 0.093_104 * t * t
        - 6.2e-6 * t * t * t;
    math::wrap_two_pi(seconds * (360.0 / 86_400.0) * DEG)
}

/// IAU-1976 precession matrix: rotates a vector from EME2000 (≈ GCRF) to the
/// mean-of-date frame at `jd_utc` (Vallado eq. 3-88/3-89).
pub fn precession_j2000_to_mod(jd_utc: f64) -> Mat3 {
    let t = time::centuries_tt(jd_utc);
    let arcsec = DEG / 3600.0;
    let zeta = (2306.2181 * t + 0.30188 * t * t + 0.017998 * t * t * t) * arcsec;
    let theta = (2004.3109 * t - 0.42665 * t * t - 0.041833 * t * t * t) * arcsec;
    let z = (2306.2181 * t + 1.09468 * t * t + 0.018203 * t * t * t) * arcsec;
    Mat3::rot3(-z)
        .mul_mat(Mat3::rot2(theta))
        .mul_mat(Mat3::rot3(-zeta))
}

/// MOD → ECEF rotation at `jd_utc`.
pub fn mod_to_ecef(jd_utc: f64) -> Mat3 {
    Mat3::rot3(gmst(jd_utc))
}

/// Position MOD → ECEF.
pub fn r_mod_to_ecef(r: Vec3, jd_utc: f64) -> Vec3 {
    mod_to_ecef(jd_utc).mul_vec(r)
}

/// Velocity MOD → ECEF (includes the transport term −ω × r).
pub fn v_mod_to_ecef(r: Vec3, v: Vec3, jd_utc: f64) -> Vec3 {
    let w = Vec3::new(0.0, 0.0, OMEGA_EARTH);
    mod_to_ecef(jd_utc).mul_vec(v - w.cross(r))
}

/// Position ECEF → MOD.
pub fn r_ecef_to_mod(r: Vec3, jd_utc: f64) -> Vec3 {
    mod_to_ecef(jd_utc).transpose().mul_vec(r)
}

/// WGS84 geodetic coordinates. Angles in radians, height in metres.
#[derive(Clone, Copy, Debug, PartialEq)]
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
pub struct Geodetic {
    pub lat: f64,
    pub lon: f64,
    pub h: f64,
}

impl Geodetic {
    pub fn from_deg(lat_deg: f64, lon_deg: f64, h: f64) -> Self {
        Self {
            lat: lat_deg * DEG,
            lon: lon_deg * DEG,
            h,
        }
    }
}

/// Geodetic → ECEF.
pub fn geodetic_to_ecef(g: Geodetic) -> Vec3 {
    let (sl, cl) = (math::sin(g.lat), math::cos(g.lat));
    let n = WGS84_A / math::sqrt(1.0 - WGS84_E2 * sl * sl);
    Vec3::new(
        (n + g.h) * cl * math::cos(g.lon),
        (n + g.h) * cl * math::sin(g.lon),
        (n * (1.0 - WGS84_E2) + g.h) * sl,
    )
}

/// ECEF → geodetic. Bowring's parametric-latitude iteration; converges to
/// < 1e-12 rad in ≤ 3 iterations for any point above the Earth's centre region.
pub fn ecef_to_geodetic(r: Vec3) -> Geodetic {
    let p = math::sqrt(r.x * r.x + r.y * r.y);
    let lon = math::atan2(r.y, r.x);
    if p < 1e-9 {
        // On the polar axis.
        let lat = if r.z >= 0.0 {
            math::FRAC_PI_2
        } else {
            -math::FRAC_PI_2
        };
        return Geodetic {
            lat,
            lon: 0.0,
            h: math::abs(r.z) - WGS84_B,
        };
    }
    let ep2 = WGS84_E2 / (1.0 - WGS84_E2);
    // Initial parametric latitude guess.
    let mut beta = math::atan2(r.z, (1.0 - crate::constants::WGS84_F) * p);
    let mut lat = 0.0;
    for _ in 0..6 {
        let (sb, cb) = (math::sin(beta), math::cos(beta));
        lat = math::atan2(
            r.z + ep2 * WGS84_B * sb * sb * sb,
            p - WGS84_E2 * WGS84_A * cb * cb * cb,
        );
        let next = math::atan2(
            (1.0 - crate::constants::WGS84_F) * math::sin(lat),
            math::cos(lat),
        );
        if math::abs(next - beta) < 1e-14 {
            break;
        }
        beta = next;
    }
    let (sl, cl) = (math::sin(lat), math::cos(lat));
    let n = WGS84_A / math::sqrt(1.0 - WGS84_E2 * sl * sl);
    // Height formula that stays well-conditioned at all latitudes.
    let h = p * cl + r.z * sl - WGS84_A * WGS84_A / n;
    Geodetic { lat, lon, h }
}

/// Sub-satellite point (geodetic) of a MOD position at `jd_utc`.
pub fn subsatellite_point(r_mod: Vec3, jd_utc: f64) -> Geodetic {
    ecef_to_geodetic(r_mod_to_ecef(r_mod, jd_utc))
}

/// Elevation angle [rad] of `target_ecef` seen from a ground point.
pub fn elevation(observer: Geodetic, target_ecef: Vec3) -> f64 {
    let up = Vec3::new(
        math::cos(observer.lat) * math::cos(observer.lon),
        math::cos(observer.lat) * math::sin(observer.lon),
        math::sin(observer.lat),
    );
    let los = target_ecef - geodetic_to_ecef(observer);
    math::FRAC_PI_2 - up.angle_to(los)
}
