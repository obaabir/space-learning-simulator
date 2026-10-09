//! Thin wrappers over `libm` so every module uses the same deterministic
//! implementations in `std`, `no_std` and wasm32 builds.

pub use core::f64::consts::{FRAC_PI_2, PI, TAU};

pub const DEG: f64 = PI / 180.0;
pub const RAD: f64 = 180.0 / PI;

#[inline]
pub fn sqrt(x: f64) -> f64 {
    libm::sqrt(x)
}
#[inline]
pub fn sin(x: f64) -> f64 {
    libm::sin(x)
}
#[inline]
pub fn cos(x: f64) -> f64 {
    libm::cos(x)
}
#[inline]
pub fn tan(x: f64) -> f64 {
    libm::tan(x)
}
#[inline]
pub fn asin(x: f64) -> f64 {
    libm::asin(x.clamp(-1.0, 1.0))
}
#[inline]
pub fn acos(x: f64) -> f64 {
    libm::acos(x.clamp(-1.0, 1.0))
}
#[inline]
pub fn atan(x: f64) -> f64 {
    libm::atan(x)
}
#[inline]
pub fn atan2(y: f64, x: f64) -> f64 {
    libm::atan2(y, x)
}
#[inline]
pub fn pow(x: f64, y: f64) -> f64 {
    libm::pow(x, y)
}
#[inline]
pub fn floor(x: f64) -> f64 {
    libm::floor(x)
}
#[inline]
pub fn abs(x: f64) -> f64 {
    libm::fabs(x)
}

/// Wrap an angle to `[0, 2π)`.
#[inline]
pub fn wrap_two_pi(x: f64) -> f64 {
    let y = x - TAU * floor(x / TAU);
    if y >= TAU {
        0.0
    } else {
        y
    }
}

/// Wrap an angle to `(-π, π]`.
#[inline]
pub fn wrap_pi(x: f64) -> f64 {
    let y = wrap_two_pi(x);
    if y > PI {
        y - TAU
    } else {
        y
    }
}
#[inline]
pub fn exp(x: f64) -> f64 {
    libm::exp(x)
}
#[inline]
pub fn log10(x: f64) -> f64 {
    libm::log10(x)
}
#[inline]
pub fn ln(x: f64) -> f64 {
    libm::log(x)
}
