//! Calendar ↔ Julian Date conversions.
//!
//! The simulator carries a single time scale, UTC, and approximates
//! UT1 ≈ UTC (|UT1 − UTC| < 0.9 s ⇒ ≤ 0.42 km ground-track error at the
//! equator). TT is only needed for precession, where TT = UTC + 69.184 s
//! (TAI − UTC = 37 s since 2017-01-01, TT − TAI = 32.184 s).

use crate::math;

/// JD of the J2000.0 epoch (2000-01-01 12:00 TT).
pub const J2000: f64 = 2_451_545.0;

/// TT − UTC [s], valid from 2017-01-01 until the next leap second.
pub const TT_MINUS_UTC: f64 = 69.184;

/// Julian Date from a Gregorian calendar date (Vallado Algorithm 14,
/// valid 1900-03-01 .. 2100-02-28).
pub fn julian_date(year: i32, month: u32, day: u32, hour: u32, minute: u32, second: f64) -> f64 {
    let y = year as f64;
    let mo = month as f64;
    367.0 * y - math::floor(7.0 * (y + math::floor((mo + 9.0) / 12.0)) / 4.0)
        + math::floor(275.0 * mo / 9.0)
        + day as f64
        + 1_721_013.5
        + ((second / 60.0 + minute as f64) / 60.0 + hour as f64) / 24.0
}

/// Gregorian calendar date from a Julian Date (Meeus, *Astronomical
/// Algorithms*, ch. 7). Returns (year, month, day, hour, minute, second).
pub fn calendar(jd: f64) -> (i32, u32, u32, u32, u32, f64) {
    let jd5 = jd + 0.5;
    let mut z = math::floor(jd5);
    // Round to the nearest millisecond so 12:00:00 does not print as 11:59:59.999.
    let mut ms = math::floor((jd5 - z) * 86_400_000.0 + 0.5);
    if ms >= 86_400_000.0 {
        z += 1.0;
        ms -= 86_400_000.0;
    }
    let alpha = math::floor((z - 1_867_216.25) / 36_524.25);
    let a = z + 1.0 + alpha - math::floor(alpha / 4.0);
    let b = a + 1524.0;
    let c = math::floor((b - 122.1) / 365.25);
    let d = math::floor(365.25 * c);
    let e = math::floor((b - d) / 30.6001);

    let day = (b - d - math::floor(30.6001 * e)) as u32;
    let month = if e < 14.0 { e - 1.0 } else { e - 13.0 } as u32;
    let year = if month > 2 { c - 4716.0 } else { c - 4715.0 } as i32;

    let hour = math::floor(ms / 3_600_000.0);
    let minute = math::floor((ms - hour * 3_600_000.0) / 60_000.0);
    let second = (ms - hour * 3_600_000.0 - minute * 60_000.0) / 1000.0;
    (year, month, day, hour as u32, minute as u32, second)
}

/// Julian centuries of TT since J2000 for a UTC Julian Date.
pub fn centuries_tt(jd_utc: f64) -> f64 {
    (jd_utc + TT_MINUS_UTC / 86_400.0 - J2000) / 36_525.0
}

/// Julian centuries of UT1 (≈ UTC) since J2000.
pub fn centuries_ut1(jd_utc: f64) -> f64 {
    (jd_utc - J2000) / 36_525.0
}

/// ISO-8601 timestamp `YYYY-MM-DDThh:mm:ss.sss` (CCSDS ASCII time code A).
pub fn iso8601(jd: f64) -> alloc::string::String {
    let (y, mo, d, h, mi, s) = calendar(jd);
    alloc::format!("{y:04}-{mo:02}-{d:02}T{h:02}:{mi:02}:{s:06.3}")
}
