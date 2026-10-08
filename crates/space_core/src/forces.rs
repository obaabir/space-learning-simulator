//! Force models: point-mass gravity, J₂ zonal harmonic, and optional
//! exponential-atmosphere drag. Accelerations are in the MOD-epoch frame.

use crate::constants::{J2, MU_EARTH, OMEGA_EARTH, R_EARTH};
use crate::frames;
use crate::math;
use crate::vec3::Vec3;

/// Drag parameters. Ballistic coefficient B = C_D·A/m [m²/kg].
#[derive(Clone, Copy, Debug, PartialEq)]
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
pub struct Drag {
    pub cd_area_over_mass: f64,
}

#[derive(Clone, Copy, Debug, PartialEq)]
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
pub struct ForceModel {
    pub j2: bool,
    pub drag: Option<Drag>,
}

impl Default for ForceModel {
    /// Two-body + J₂, the model the verification targets are defined against.
    fn default() -> Self {
        Self {
            j2: true,
            drag: None,
        }
    }
}

impl ForceModel {
    pub const TWO_BODY: ForceModel = ForceModel {
        j2: false,
        drag: None,
    };

    pub fn acceleration(&self, r: Vec3, v: Vec3) -> Vec3 {
        let mut a = two_body(r);
        if self.j2 {
            a += j2(r);
        }
        if let Some(d) = self.drag {
            a += drag(r, v, d);
        }
        a
    }
}

/// a = −μ r / |r|³
#[inline]
pub fn two_body(r: Vec3) -> Vec3 {
    let r2 = r.norm_squared();
    let r3 = r2 * math::sqrt(r2);
    r * (-MU_EARTH / r3)
}

/// J₂ perturbation (Vallado eq. 8-30):
///
/// a = −(3/2) J₂ μ R²/r⁵ · [x(1 − 5z²/r²), y(1 − 5z²/r²), z(3 − 5z²/r²)]
#[inline]
pub fn j2(r: Vec3) -> Vec3 {
    let r2 = r.norm_squared();
    let r5 = r2 * r2 * math::sqrt(r2);
    let k = -1.5 * J2 * MU_EARTH * R_EARTH * R_EARTH / r5;
    let z2r2 = 5.0 * r.z * r.z / r2;
    Vec3::new(
        k * r.x * (1.0 - z2r2),
        k * r.y * (1.0 - z2r2),
        k * r.z * (3.0 - z2r2),
    )
}

/// Drag against a co-rotating atmosphere:
/// a = −½ ρ B |v_rel| v_rel, v_rel = v − ω_E × r
pub fn drag(r: Vec3, v: Vec3, d: Drag) -> Vec3 {
    // Ellipsoidal height is invariant under rotation about z, so the MOD
    // position can be used directly.
    let h = frames::ecef_to_geodetic(r).h;
    let rho = atmosphere_density(h);
    if rho == 0.0 {
        return Vec3::ZERO;
    }
    let v_rel = v - Vec3::new(0.0, 0.0, OMEGA_EARTH).cross(r);
    v_rel * (-0.5 * rho * d.cd_area_over_mass * v_rel.norm())
}

/// (base altitude km, base density kg/m³, scale height km) — Vallado,
/// *Fundamentals of Astrodynamics and Applications*, Table 8-4 (CIRA-72
/// derived exponential model, moderate solar activity).
const EXP_ATMOSPHERE: [(f64, f64, f64); 28] = [
    (0.0, 1.225, 7.249),
    (25.0, 3.899e-2, 6.349),
    (30.0, 1.774e-2, 6.682),
    (40.0, 3.972e-3, 7.554),
    (50.0, 1.057e-3, 8.382),
    (60.0, 3.206e-4, 7.714),
    (70.0, 8.770e-5, 6.549),
    (80.0, 1.905e-5, 5.799),
    (90.0, 3.396e-6, 5.382),
    (100.0, 5.297e-7, 5.877),
    (110.0, 9.661e-8, 7.263),
    (120.0, 2.438e-8, 9.473),
    (130.0, 8.484e-9, 12.636),
    (140.0, 3.845e-9, 16.149),
    (150.0, 2.070e-9, 22.523),
    (180.0, 5.464e-10, 29.740),
    (200.0, 2.789e-10, 37.105),
    (250.0, 7.248e-11, 45.546),
    (300.0, 2.418e-11, 53.628),
    (350.0, 9.518e-12, 53.298),
    (400.0, 3.725e-12, 58.515),
    (450.0, 1.585e-12, 60.828),
    (500.0, 6.967e-13, 63.822),
    (600.0, 1.454e-13, 71.835),
    (700.0, 3.614e-14, 88.667),
    (800.0, 1.170e-14, 124.64),
    (900.0, 5.245e-15, 181.05),
    (1000.0, 3.019e-15, 268.00),
];

/// Exponential-model atmospheric density [kg/m³] at ellipsoidal height `h` [m].
/// ρ = ρ₀ exp(−(h − h₀)/H)
pub fn atmosphere_density(h: f64) -> f64 {
    let h_km = h / 1000.0;
    if h_km < 0.0 {
        return EXP_ATMOSPHERE[0].1;
    }
    let mut row = EXP_ATMOSPHERE[0];
    for &entry in EXP_ATMOSPHERE.iter() {
        if h_km >= entry.0 {
            row = entry;
        } else {
            break;
        }
    }
    let (h0, rho0, scale) = row;
    rho0 * math::exp(-(h_km - h0) / scale)
}
