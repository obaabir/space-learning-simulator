//! # space_core
//!
//! Deterministic, headless physics core for the Space Learning Simulator.
//!
//! * All math is `f64` (CLAUDE.md §5.1). Transcendental functions go through
//!   [`math`] (pure-Rust `libm`) so native tests and the wasm32 build produce
//!   identical results.
//! * The crate is `no_std` + `alloc` unless the `std` feature is on. It never
//!   touches rendering or the DOM (CLAUDE.md §5.2); the `wasm` feature only
//!   adds a thin binding layer in [`wasm`].
//! * Units are SI (m, s, rad, W, Wh, kg) unless a name says otherwise
//!   (`_deg`, `_km`, `_wh`, ...).
//!
//! ## Reference frames
//! * **MOD-epoch**: the propagation frame. Inertial, with z along Earth's mean
//!   pole and x toward the mean equinox *of the simulation epoch*. Orbital
//!   elements (inclination, RAAN) are therefore relative to Earth's actual
//!   equator, which is what mission designers mean by "97.8° inclination".
//! * **ECEF**: `R3(GMST) · r_MOD`. Nutation, polar motion and UT1−UTC are
//!   neglected; see [`frames`] for the resulting error bounds.
//! * **EME2000**: used only for CCSDS OEM export ([`oem`]).

#![cfg_attr(not(feature = "std"), no_std)]

extern crate alloc;

pub mod climate;
pub mod comms;
pub mod constants;
pub mod coverage;
pub mod elements;
pub mod environment;
pub mod forces;
pub mod frames;
pub mod insertion;
pub mod launch_vehicle;
pub mod math;
pub mod mission;
pub mod oem;
pub mod power;
pub mod propagator;
pub mod rendezvous;
pub mod rocket_flight;
pub mod sensors;
pub mod time;
pub mod vec3;

#[cfg(feature = "wasm")]
pub mod wasm;

pub use vec3::Vec3;

/// Cartesian state vector (position m, velocity m/s) in the MOD-epoch frame.
#[derive(Clone, Copy, Debug, PartialEq)]
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
pub struct State {
    pub r: Vec3,
    pub v: Vec3,
}

impl State {
    pub const fn new(r: Vec3, v: Vec3) -> Self {
        Self { r, v }
    }
}
