//! Physical constants. Values mandated by CLAUDE.md §5.1 are marked; the
//! rest cite their source.

/// Earth gravitational parameter μ [m³/s²] (CLAUDE.md; EGM2008/WGS84).
pub const MU_EARTH: f64 = 3.986004418e14;

/// WGS84 semi-major axis [m] (CLAUDE.md).
pub const WGS84_A: f64 = 6_378_137.0;

/// WGS84 inverse flattening (CLAUDE.md).
pub const WGS84_INV_F: f64 = 298.257223563;

/// WGS84 flattening.
pub const WGS84_F: f64 = 1.0 / WGS84_INV_F;

/// WGS84 first eccentricity squared, e² = f(2 − f).
pub const WGS84_E2: f64 = WGS84_F * (2.0 - WGS84_F);

/// WGS84 semi-minor axis [m].
pub const WGS84_B: f64 = WGS84_A * (1.0 - WGS84_F);

/// Earth rotation rate ω_E [rad/s] (CLAUDE.md).
pub const OMEGA_EARTH: f64 = 7.292115e-5;

/// Second zonal harmonic J₂ (CLAUDE.md).
pub const J2: f64 = 1.08262668e-3;

/// Equatorial radius used as the J₂ reference radius [m].
pub const R_EARTH: f64 = WGS84_A;

/// Astronomical unit [m] (IAU 2012 Resolution B2).
pub const AU: f64 = 149_597_870_700.0;

/// Solar photosphere radius [m] (IAU 2015 Resolution B3 nominal).
pub const R_SUN: f64 = 6.957e8;

/// Total solar irradiance at 1 AU [W/m²] (Kopp & Lean 2011; IAU 2015 B3).
pub const SOLAR_CONSTANT: f64 = 1361.0;

/// Sidereal year rate of the mean Sun [rad/s]: 2π / 365.2422 d. A
/// sun-synchronous orbit's node must precess at this rate (≈ 0.9856°/day).
pub const SUN_SYNC_RATE: f64 = core::f64::consts::TAU / (365.2422 * 86_400.0);

/// Seconds per day.
pub const DAY: f64 = 86_400.0;

/// Conventional altitude of the Kármán line [m]; below this periapsis an orbit
/// is treated as suborbital (re-enters within one revolution).
pub const KARMAN_LINE: f64 = 100_000.0;
