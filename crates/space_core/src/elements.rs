//! Classical orbital elements ↔ Cartesian state (Vallado Algorithms 9 & 10),
//! plus closed-form two-body and secular-J₂ relations used by the tutor
//! and the "Transparent Equations" drawer.

use crate::constants::{J2, MU_EARTH, R_EARTH, SUN_SYNC_RATE};
use crate::math::{self, TAU};
use crate::vec3::Vec3;
use crate::State;

const SMALL: f64 = 1e-11;

/// Classical (Keplerian) elements. Angles in radians.
///
/// For circular orbits `argp` is 0 and `nu` holds the argument of latitude;
/// for equatorial orbits `raan` is 0 and `argp` holds the longitude of
/// periapsis (Vallado's special cases, folded into the regular fields).
#[derive(Clone, Copy, Debug, PartialEq)]
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
pub struct Elements {
    /// Semi-major axis [m]. Negative for hyperbolic orbits.
    pub a: f64,
    pub e: f64,
    pub i: f64,
    pub raan: f64,
    pub argp: f64,
    /// True anomaly.
    pub nu: f64,
}

impl Elements {
    /// Circular orbit at `altitude` above the equatorial radius.
    pub fn circular(altitude: f64, inclination: f64, raan: f64, arg_lat: f64) -> Self {
        Self {
            a: R_EARTH + altitude,
            e: 0.0,
            i: inclination,
            raan,
            argp: 0.0,
            nu: arg_lat,
        }
    }

    /// Semi-latus rectum p = a(1 − e²).
    pub fn p(&self) -> f64 {
        self.a * (1.0 - self.e * self.e)
    }

    pub fn periapsis_radius(&self) -> f64 {
        self.a * (1.0 - self.e)
    }

    pub fn apoapsis_radius(&self) -> f64 {
        self.a * (1.0 + self.e)
    }

    /// Keplerian period T = 2π √(a³/μ). `NaN` for open orbits.
    pub fn period(&self) -> f64 {
        if self.a <= 0.0 || self.e >= 1.0 {
            return f64::NAN;
        }
        TAU * math::sqrt(self.a * self.a * self.a / MU_EARTH)
    }

    /// Mean motion n = √(μ/a³).
    pub fn mean_motion(&self) -> f64 {
        math::sqrt(MU_EARTH / (self.a * self.a * self.a))
    }
}

/// Elements → state (Vallado Algorithm 10, COE2RV).
pub fn to_state(el: &Elements) -> State {
    let p = el.p();
    let (snu, cnu) = (math::sin(el.nu), math::cos(el.nu));
    let denom = 1.0 + el.e * cnu;
    let r_pqw = Vec3::new(p * cnu / denom, p * snu / denom, 0.0);
    let k = math::sqrt(MU_EARTH / p);
    let v_pqw = Vec3::new(-k * snu, k * (el.e + cnu), 0.0);

    let (so, co) = (math::sin(el.raan), math::cos(el.raan));
    let (sw, cw) = (math::sin(el.argp), math::cos(el.argp));
    let (si, ci) = (math::sin(el.i), math::cos(el.i));
    // PQW → IJK = ROT3(−Ω) ROT1(−i) ROT3(−ω)
    let rot = |v: Vec3| -> Vec3 {
        Vec3::new(
            (co * cw - so * sw * ci) * v.x + (-co * sw - so * cw * ci) * v.y,
            (so * cw + co * sw * ci) * v.x + (-so * sw + co * cw * ci) * v.y,
            (sw * si) * v.x + (cw * si) * v.y,
        )
    };
    State::new(rot(r_pqw), rot(v_pqw))
}

/// State → elements (Vallado Algorithm 9, RV2COE).
pub fn from_state(s: &State) -> Elements {
    let (r, v) = (s.r, s.v);
    let rm = r.norm();
    let vm = v.norm();
    let h = r.cross(v);
    let hm = h.norm();
    let n = Vec3::Z.cross(h);
    let nm = n.norm();

    let e_vec = (r * (vm * vm - MU_EARTH / rm) - v * r.dot(v)) / MU_EARTH;
    let e = e_vec.norm();
    let energy = vm * vm / 2.0 - MU_EARTH / rm;
    let a = if math::abs(e - 1.0) > SMALL {
        -MU_EARTH / (2.0 * energy)
    } else {
        f64::INFINITY
    };
    let i = math::acos(h.z / hm);

    let circular = e < 1e-9;
    let equatorial = nm < SMALL * hm;

    let raan = if equatorial {
        0.0
    } else {
        let o = math::acos(n.x / nm);
        if n.y < 0.0 {
            TAU - o
        } else {
            o
        }
    };

    let (argp, nu) = match (circular, equatorial) {
        (false, false) => {
            let mut w = math::acos(n.dot(e_vec) / (nm * e));
            if e_vec.z < 0.0 {
                w = TAU - w;
            }
            (w, true_anomaly(e_vec, r, v))
        }
        (false, true) => {
            // Longitude of periapsis.
            let mut w = math::acos(e_vec.x / e);
            if (e_vec.y < 0.0) ^ (i > math::FRAC_PI_2) {
                w = TAU - w;
            }
            (w, true_anomaly(e_vec, r, v))
        }
        (true, false) => {
            // Argument of latitude.
            let mut u = math::acos(n.dot(r) / (nm * rm));
            if r.z < 0.0 {
                u = TAU - u;
            }
            (0.0, u)
        }
        (true, true) => {
            // True longitude.
            let mut l = math::acos(r.x / rm);
            if (r.y < 0.0) ^ (i > math::FRAC_PI_2) {
                l = TAU - l;
            }
            (0.0, l)
        }
    };

    Elements {
        a,
        e,
        i,
        raan,
        argp,
        nu,
    }
}

fn true_anomaly(e_vec: Vec3, r: Vec3, v: Vec3) -> f64 {
    let nu = math::acos(e_vec.dot(r) / (e_vec.norm() * r.norm()));
    if r.dot(v) < 0.0 {
        TAU - nu
    } else {
        nu
    }
}

/// Circular orbital speed v = √(μ/r) [m/s].
pub fn circular_velocity(r: f64) -> f64 {
    math::sqrt(MU_EARTH / r)
}

/// Escape speed v = √(2μ/r) [m/s].
pub fn escape_velocity(r: f64) -> f64 {
    math::sqrt(2.0 * MU_EARTH / r)
}

/// Secular nodal precession rate due to J₂ [rad/s]:
///
/// dΩ/dt = −(3/2) n J₂ (R_E/p)² cos i
pub fn nodal_precession_rate(a: f64, e: f64, i: f64) -> f64 {
    let n = math::sqrt(MU_EARTH / (a * a * a));
    let p = a * (1.0 - e * e);
    let k = R_EARTH / p;
    -1.5 * n * J2 * k * k * math::cos(i)
}

/// Secular apsidal (argument-of-perigee) rate due to J₂ [rad/s]:
///
/// dω/dt = (3/4) n J₂ (R_E/p)² (5cos²i − 1)
pub fn apsidal_precession_rate(a: f64, e: f64, i: f64) -> f64 {
    let n = math::sqrt(MU_EARTH / (a * a * a));
    let p = a * (1.0 - e * e);
    let k = R_EARTH / p;
    let ci = math::cos(i);
    0.75 * n * J2 * k * k * (5.0 * ci * ci - 1.0)
}

/// Inclination that makes the J₂ nodal rate equal the mean Sun's rate.
/// Returns `None` if no sun-synchronous solution exists (too high an orbit).
/// Research-layer only: the Socratic tutor must not reveal this number.
pub fn sun_synchronous_inclination(a: f64, e: f64) -> Option<f64> {
    let n = math::sqrt(MU_EARTH / (a * a * a));
    let p = a * (1.0 - e * e);
    let k = R_EARTH / p;
    let cos_i = -SUN_SYNC_RATE / (1.5 * n * J2 * k * k);
    if cos_i < -1.0 {
        None
    } else {
        Some(math::acos(cos_i))
    }
}
