//! Adaptive Dormand–Prince 5(4) integrator (Dormand & Prince 1980;
//! Hairer, Nørsett & Wanner, *Solving ODEs I*, §II.5) for Cowell propagation.
//!
//! The integrator is deterministic: identical inputs give bit-identical
//! outputs on every platform because all math goes through `libm`.

use crate::constants::R_EARTH;
use crate::forces::ForceModel;
use crate::math;
use crate::vec3::Vec3;
use crate::State;

type Y = [f64; 6];

// Butcher tableau. The nodes c_i are not needed: the dynamics are autonomous.
const A21: f64 = 1.0 / 5.0;
const A31: f64 = 3.0 / 40.0;
const A32: f64 = 9.0 / 40.0;
const A41: f64 = 44.0 / 45.0;
const A42: f64 = -56.0 / 15.0;
const A43: f64 = 32.0 / 9.0;
const A51: f64 = 19372.0 / 6561.0;
const A52: f64 = -25360.0 / 2187.0;
const A53: f64 = 64448.0 / 6561.0;
const A54: f64 = -212.0 / 729.0;
const A61: f64 = 9017.0 / 3168.0;
const A62: f64 = -355.0 / 33.0;
const A63: f64 = 46732.0 / 5247.0;
const A64: f64 = 49.0 / 176.0;
const A65: f64 = -5103.0 / 18656.0;
// 5th-order weights (also row 7 of A: FSAL).
const B1: f64 = 35.0 / 384.0;
const B3: f64 = 500.0 / 1113.0;
const B4: f64 = 125.0 / 192.0;
const B5: f64 = -2187.0 / 6784.0;
const B6: f64 = 11.0 / 84.0;
// Error weights E = B(5th) − B*(4th).
const E1: f64 = 71.0 / 57600.0;
const E3: f64 = -71.0 / 16695.0;
const E4: f64 = 71.0 / 1920.0;
const E5: f64 = -17253.0 / 339200.0;
const E6: f64 = 22.0 / 525.0;
const E7: f64 = -1.0 / 40.0;

/// Local error tolerances.
#[derive(Clone, Copy, Debug, PartialEq)]
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
pub struct Tolerances {
    pub rtol: f64,
    /// Absolute position tolerance [m].
    pub atol_pos: f64,
    /// Absolute velocity tolerance [m/s].
    pub atol_vel: f64,
}

/// Default: ≈ 0.4 m position error after 72 h in LEO (see
/// `tests/validation.rs::integrator_convergence_72h`).
impl Default for Tolerances {
    fn default() -> Self {
        Self {
            rtol: 1e-12,
            atol_pos: 1e-5,
            atol_vel: 1e-8,
        }
    }
}

#[derive(Clone, Copy, Debug, PartialEq)]
pub enum PropagationError {
    /// The trajectory intersected the Earth's equatorial-radius sphere (or
    /// fell below `min_radius`) at time `t` [s].
    Impact { t: f64 },
    /// Step size collapsed below 1 µs (non-smooth dynamics or bad input).
    StepSizeUnderflow { t: f64 },
}

/// Integrator statistics for the research layer's error-bound reporting.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
pub struct Stats {
    pub accepted: u64,
    pub rejected: u64,
    pub evaluations: u64,
}

pub struct Propagator {
    pub force: ForceModel,
    pub tol: Tolerances,
    /// Upper bound on the internal step [s].
    pub max_step: f64,
    /// Radius below which the propagation stops with `Impact` [m].
    pub min_radius: f64,
    pub stats: Stats,
    t: f64,
    y: Y,
    h: f64,
    k1: Option<Y>,
}

impl Propagator {
    pub fn new(state: State, force: ForceModel) -> Self {
        Self {
            force,
            tol: Tolerances::default(),
            max_step: 300.0,
            min_radius: R_EARTH,
            stats: Stats::default(),
            t: 0.0,
            y: to_y(&state),
            h: 10.0,
            k1: None,
        }
    }

    pub fn with_tolerances(mut self, tol: Tolerances) -> Self {
        self.tol = tol;
        self
    }

    /// Elapsed time since the initial state [s].
    pub fn t(&self) -> f64 {
        self.t
    }

    pub fn state(&self) -> State {
        from_y(&self.y)
    }

    /// Integrate forward until `t_target` (must be ≥ current time), landing
    /// exactly on it.
    pub fn step_to(&mut self, t_target: f64) -> Result<State, PropagationError> {
        while self.t < t_target {
            let remaining = t_target - self.t;
            let h = self.h.min(self.max_step).min(remaining);
            let landing = h >= remaining;
            let h_used = self.try_step(h)?;
            if landing && h_used >= remaining {
                self.t = t_target; // remove round-off drift
            }
            if self.y_radius() < self.min_radius {
                return Err(PropagationError::Impact { t: self.t });
            }
        }
        Ok(self.state())
    }

    fn y_radius(&self) -> f64 {
        math::sqrt(self.y[0] * self.y[0] + self.y[1] * self.y[1] + self.y[2] * self.y[2])
    }

    fn deriv(&mut self, y: &Y) -> Y {
        self.stats.evaluations += 1;
        let r = Vec3::new(y[0], y[1], y[2]);
        let v = Vec3::new(y[3], y[4], y[5]);
        let a = self.force.acceleration(r, v);
        [v.x, v.y, v.z, a.x, a.y, a.z]
    }

    /// Attempt steps starting at `h` until one is accepted. Returns the
    /// accepted step length.
    fn try_step(&mut self, mut h: f64) -> Result<f64, PropagationError> {
        let y = self.y;
        let k1 = match self.k1 {
            Some(k) => k,
            None => self.deriv(&y),
        };
        loop {
            if h < 1e-6 {
                return Err(PropagationError::StepSizeUnderflow { t: self.t });
            }
            let k2 = self.deriv(&lin(&y, h, &[(A21, &k1)]));
            let k3 = self.deriv(&lin(&y, h, &[(A31, &k1), (A32, &k2)]));
            let k4 = self.deriv(&lin(&y, h, &[(A41, &k1), (A42, &k2), (A43, &k3)]));
            let k5 = self.deriv(&lin(
                &y,
                h,
                &[(A51, &k1), (A52, &k2), (A53, &k3), (A54, &k4)],
            ));
            let k6 = self.deriv(&lin(
                &y,
                h,
                &[(A61, &k1), (A62, &k2), (A63, &k3), (A64, &k4), (A65, &k5)],
            ));
            let y_new = lin(
                &y,
                h,
                &[(B1, &k1), (B3, &k3), (B4, &k4), (B5, &k5), (B6, &k6)],
            );
            let k7 = self.deriv(&y_new);

            let mut err: f64 = 0.0;
            for i in 0..6 {
                let e = h
                    * (E1 * k1[i] + E3 * k3[i] + E4 * k4[i] + E5 * k5[i] + E6 * k6[i] + E7 * k7[i]);
                let atol = if i < 3 {
                    self.tol.atol_pos
                } else {
                    self.tol.atol_vel
                };
                let scale = atol + self.tol.rtol * math::abs(y[i]).max(math::abs(y_new[i]));
                err = err.max(math::abs(e) / scale);
            }

            let factor = if err == 0.0 {
                5.0
            } else {
                (0.9 * math::pow(err, -0.2)).clamp(0.2, 5.0)
            };
            if err <= 1.0 {
                self.stats.accepted += 1;
                self.t += h;
                self.y = y_new;
                self.k1 = Some(k7); // first-same-as-last
                self.h = h * factor;
                return Ok(h);
            }
            self.stats.rejected += 1;
            h *= factor.min(1.0);
        }
    }
}

#[inline]
fn lin(y: &Y, h: f64, terms: &[(f64, &Y)]) -> Y {
    let mut out = *y;
    for (i, o) in out.iter_mut().enumerate() {
        let mut s = 0.0;
        for (c, k) in terms {
            s += c * k[i];
        }
        *o += h * s;
    }
    out
}

fn to_y(s: &State) -> Y {
    [s.r.x, s.r.y, s.r.z, s.v.x, s.v.y, s.v.z]
}

fn from_y(y: &Y) -> State {
    State::new(Vec3::new(y[0], y[1], y[2]), Vec3::new(y[3], y[4], y[5]))
}

/// Propagate `state` by `dt` seconds with default tolerances.
pub fn propagate(state: State, force: ForceModel, dt: f64) -> Result<State, PropagationError> {
    Propagator::new(state, force).step_to(dt)
}
