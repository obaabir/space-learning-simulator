//! Area-of-interest geometry and sensor access.

use crate::frames::Geodetic;
use crate::math::{self, DEG};

/// Latitude/longitude bounding box. Angles in radians.
#[derive(Clone, Copy, Debug, PartialEq)]
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
pub struct BoundingBox {
    pub lat_min: f64,
    pub lat_max: f64,
    pub lon_min: f64,
    pub lon_max: f64,
}

impl BoundingBox {
    pub fn from_deg(lat_min: f64, lat_max: f64, lon_min: f64, lon_max: f64) -> Self {
        Self {
            lat_min: lat_min * DEG,
            lat_max: lat_max * DEG,
            lon_min: lon_min * DEG,
            lon_max: lon_max * DEG,
        }
    }

    /// Sylhet Basin, Bangladesh: 24.0–25.3 °N, 91.0–92.6 °E (CLAUDE.md §3).
    pub fn sylhet_basin() -> Self {
        Self::from_deg(24.0, 25.3, 91.0, 92.6)
    }

    pub fn centre(&self) -> Geodetic {
        Geodetic {
            lat: 0.5 * (self.lat_min + self.lat_max),
            lon: 0.5 * (self.lon_min + self.lon_max),
            h: 0.0,
        }
    }

    pub fn contains(&self, lat: f64, lon: f64) -> bool {
        lat >= self.lat_min && lat <= self.lat_max && lon >= self.lon_min && lon <= self.lon_max
    }

    /// Central angle from (lat, lon) to the nearest point of the box.
    /// Uses the clamped-coordinate nearest point, accurate for boxes a few
    /// degrees across away from the poles.
    pub fn nearest_angle(&self, lat: f64, lon: f64) -> f64 {
        let lon = unwrap_near(lon, 0.5 * (self.lon_min + self.lon_max));
        let near_lat = lat.clamp(self.lat_min, self.lat_max);
        let near_lon = lon.clamp(self.lon_min, self.lon_max);
        central_angle(lat, lon, near_lat, near_lon)
    }

    /// Central angle from (lat, lon) to the farthest corner of the box.
    pub fn farthest_angle(&self, lat: f64, lon: f64) -> f64 {
        let corners = [
            (self.lat_min, self.lon_min),
            (self.lat_min, self.lon_max),
            (self.lat_max, self.lon_min),
            (self.lat_max, self.lon_max),
        ];
        corners
            .iter()
            .fold(0.0, |m: f64, &(a, b)| m.max(central_angle(lat, lon, a, b)))
    }

    /// True if any part of the box lies within the ground-range band
    /// [inner, outer] (central angles) around the sub-satellite point.
    pub fn in_access(&self, sub: Geodetic, inner: f64, outer: f64) -> bool {
        self.nearest_angle(sub.lat, sub.lon) <= outer
            && self.farthest_angle(sub.lat, sub.lon) >= inner
    }
}

/// Great-circle central angle (haversine).
pub fn central_angle(lat1: f64, lon1: f64, lat2: f64, lon2: f64) -> f64 {
    let s_lat = math::sin(0.5 * (lat2 - lat1));
    let s_lon = math::sin(0.5 * (lon2 - lon1));
    let a = s_lat * s_lat + math::cos(lat1) * math::cos(lat2) * s_lon * s_lon;
    2.0 * math::asin(math::sqrt(a))
}

/// Shift `lon` by ±2π so it lies within π of `reference`.
fn unwrap_near(lon: f64, reference: f64) -> f64 {
    reference + math::wrap_pi(lon - reference)
}
