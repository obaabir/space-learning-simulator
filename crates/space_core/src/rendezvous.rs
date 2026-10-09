//! Orbit transfer and proximity operations (Story Campaign, chapter
//! "Intercept": the interceptor rocket closes to 1–2 km of the UFO and
//! launches a probe into it).
//!
//! * Hohmann transfer between circular orbits (Vallado §6.3, Curtis §6.2).
//! * Clohessy–Wiltshire (Hill) linearised relative motion about a circular
//!   target orbit (Vallado §6.8, Curtis §7.4). LVLH axes: x radial (outward),
//!   y along-track, z orbit normal.
//! * Two-impulse CW targeting: the Δv that moves the chaser from one relative
//!   state to a chosen relative position in a chosen time.

use alloc::vec::Vec;

use crate::constants::MU_EARTH;
use crate::math::{self, PI};
use crate::vec3::{Mat3, Vec3};
use crate::State;

/// Hohmann transfer between two coplanar circular orbits of radii r1 → r2 [m].
#[derive(Clone, Copy, Debug, PartialEq)]
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
pub struct Hohmann {
    /// First burn (enter transfer ellipse) [m/s].
    pub dv1: f64,
    /// Second burn (circularise) [m/s].
    pub dv2: f64,
    pub dv_total: f64,
    /// Half the transfer-ellipse period [s].
    pub time_of_flight: f64,
    /// Transfer-ellipse semi-major axis [m].
    pub a_transfer: f64,
}

/// Δv₁ = √(μ/r₁)(√(2r₂/(r₁+r₂)) − 1),  Δv₂ = √(μ/r₂)(1 − √(2r₁/(r₁+r₂))),
/// TOF = π √(a_t³/μ), a_t = (r₁+r₂)/2.
pub fn hohmann(r1: f64, r2: f64) -> Hohmann {
    let at = 0.5 * (r1 + r2);
    let dv1 = math::abs(math::sqrt(MU_EARTH / r1) * (math::sqrt(2.0 * r2 / (r1 + r2)) - 1.0));
    let dv2 = math::abs(math::sqrt(MU_EARTH / r2) * (1.0 - math::sqrt(2.0 * r1 / (r1 + r2))));
    Hohmann {
        dv1,
        dv2,
        dv_total: dv1 + dv2,
        time_of_flight: PI * math::sqrt(at * at * at / MU_EARTH),
        a_transfer: at,
    }
}

/// Relative state in the target's LVLH frame (m, m/s).
#[derive(Clone, Copy, Debug, Default, PartialEq)]
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
pub struct Relative {
    pub r: Vec3,
    pub v: Vec3,
}

/// CW state-transition blocks Φ_rr, Φ_rv, Φ_vr, Φ_vv for mean motion `n` and time `t`.
pub fn cw_stm(n: f64, t: f64) -> [Mat3; 4] {
    let nt = n * t;
    let (s, c) = (math::sin(nt), math::cos(nt));
    let rr = Mat3([
        [4.0 - 3.0 * c, 0.0, 0.0],
        [6.0 * (s - nt), 1.0, 0.0],
        [0.0, 0.0, c],
    ]);
    let rv = Mat3([
        [s / n, 2.0 * (1.0 - c) / n, 0.0],
        [-2.0 * (1.0 - c) / n, (4.0 * s - 3.0 * nt) / n, 0.0],
        [0.0, 0.0, s / n],
    ]);
    let vr = Mat3([
        [3.0 * n * s, 0.0, 0.0],
        [-6.0 * n * (1.0 - c), 0.0, 0.0],
        [0.0, 0.0, -n * s],
    ]);
    let vv = Mat3([
        [c, 2.0 * s, 0.0],
        [-2.0 * s, 4.0 * c - 3.0, 0.0],
        [0.0, 0.0, c],
    ]);
    [rr, rv, vr, vv]
}

/// Propagate a relative state with the closed-form CW solution.
pub fn cw_propagate(n: f64, rel: Relative, t: f64) -> Relative {
    let [rr, rv, vr, vv] = cw_stm(n, t);
    Relative {
        r: rr.mul_vec(rel.r) + rv.mul_vec(rel.v),
        v: vr.mul_vec(rel.r) + vv.mul_vec(rel.v),
    }
}

/// Two-impulse CW transfer.
#[derive(Clone, Debug, PartialEq)]
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
pub struct CwTransfer {
    /// First burn in LVLH [m/s].
    pub dv1: Vec3,
    /// Relative velocity on arrival, before any second burn [m/s].
    pub arrival_velocity: Vec3,
    /// Second burn that leaves the chaser at rest relative to the target [m/s].
    pub dv2: Vec3,
    pub dv_total: f64,
    /// Sampled trajectory (t, x, y, z) in LVLH.
    pub trajectory: Vec<[f64; 4]>,
}

/// Burn needed at `start` so that the chaser reaches relative position
/// `target` after `tof` seconds: v₀⁺ = Φ_rv⁻¹ (r_f − Φ_rr r₀).
///
/// In-plane (x, y) and cross-track (z) motion decouple and are solved
/// separately, so a half-orbit transfer works for planar problems. Returns
/// `None` when the in-plane system is singular (tof a whole number of orbits)
/// or a cross-track change is requested at a node of the z oscillation.
pub fn cw_transfer(
    n: f64,
    start: Relative,
    target: Vec3,
    tof: f64,
    samples: usize,
) -> Option<CwTransfer> {
    let [rr, rv, vr, vv] = cw_stm(n, tof);
    let rhs = target - rr.mul_vec(start.r);
    let m = rv.0;
    let det = m[0][0] * m[1][1] - m[0][1] * m[1][0];
    if math::abs(det) * n * n < 1e-9 {
        return None;
    }
    let vx = (m[1][1] * rhs.x - m[0][1] * rhs.y) / det;
    let vy = (-m[1][0] * rhs.x + m[0][0] * rhs.y) / det;
    let vz = if math::abs(m[2][2]) * n > 1e-9 {
        rhs.z / m[2][2]
    } else if math::abs(rhs.z) < 1e-6 {
        start.v.z // z already arrives on target whatever its rate
    } else {
        return None;
    };
    let v0 = Vec3::new(vx, vy, vz);
    let arrival = vr.mul_vec(start.r) + vv.mul_vec(v0);
    let dv1 = v0 - start.v;
    let dv2 = -arrival;
    let after_burn = Relative { r: start.r, v: v0 };
    let k = samples.max(2);
    let trajectory = (0..=k)
        .map(|i| {
            let t = tof * i as f64 / k as f64;
            let p = cw_propagate(n, after_burn, t).r;
            [t, p.x, p.y, p.z]
        })
        .collect();
    Some(CwTransfer {
        dv1,
        arrival_velocity: arrival,
        dv2,
        dv_total: dv1.norm() + dv2.norm(),
        trajectory,
    })
}

/// Rotation from inertial to the LVLH frame of a target state.
pub fn lvlh_basis(target: &State) -> Mat3 {
    let x = target.r.unit();
    let z = target.r.cross(target.v).unit();
    let y = z.cross(x);
    Mat3([[x.x, x.y, x.z], [y.x, y.y, y.z], [z.x, z.y, z.z]])
}

/// Chaser inertial state from a relative LVLH state, reading the relative
/// coordinates as *curvilinear*: x = radial offset, y = arc length along the
/// target's circular orbit, z = cross-track. CW theory is far more accurate in
/// these coordinates: a rectilinear y of 10 km would sit ≈ 7 m above the
/// orbit and drift ≈ 130 m in half a revolution.
pub fn to_inertial(target: &State, rel: Relative) -> State {
    let q = lvlh_basis(target).transpose();
    let (xh, yh, zh) = (q.mul_vec(Vec3::X), q.mul_vec(Vec3::Y), q.mul_vec(Vec3::Z));
    let rt = target.r.norm();
    let omega = target.r.cross(target.v).norm() / (rt * rt);
    let theta = rel.r.y / rt;
    let (s, c) = (math::sin(theta), math::cos(theta));
    let radial = xh * c + yh * s;
    let tangential = yh * c - xh * s;
    let big_r = rt + rel.r.x;
    let r = radial * big_r + zh * rel.r.z;
    let v = radial * rel.v.x + tangential * (big_r * (omega + rel.v.y / rt)) + zh * rel.v.z;
    State::new(r, v)
}

/// Relative curvilinear LVLH state of a chaser (inverse of [`to_inertial`]).
pub fn to_relative(target: &State, chaser: &State) -> Relative {
    let q = lvlh_basis(target).transpose();
    let (xh, yh, zh) = (q.mul_vec(Vec3::X), q.mul_vec(Vec3::Y), q.mul_vec(Vec3::Z));
    let rt = target.r.norm();
    let omega = target.r.cross(target.v).norm() / (rt * rt);
    let z = chaser.r.dot(zh);
    let in_plane = chaser.r - zh * z;
    let big_r = in_plane.norm();
    let theta = math::atan2(in_plane.dot(yh), in_plane.dot(xh));
    let (s, c) = (math::sin(theta), math::cos(theta));
    let radial = xh * c + yh * s;
    let tangential = yh * c - xh * s;
    Relative {
        r: Vec3::new(big_r - rt, rt * theta, z),
        v: Vec3::new(
            chaser.v.dot(radial),
            rt * (chaser.v.dot(tangential) / big_r - omega),
            chaser.v.dot(zh),
        ),
    }
}

#[derive(Clone, Copy, Debug, PartialEq)]
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
pub struct InterceptInput {
    /// Circular orbit altitude of the target (the UFO) [m].
    pub target_altitude_m: f64,
    /// Interceptor state relative to the target after orbit matching.
    pub start: Relative,
    /// Stand-off hold point, e.g. 1–2 km behind on the V-bar (0, −y, 0) [m].
    pub hold_point: Vec3,
    pub approach_tof_s: f64,
    /// Flight time of the probe from the hold point to the target [s].
    pub probe_tof_s: f64,
    pub samples: usize,
}

#[derive(Clone, Debug, PartialEq)]
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
pub struct InterceptPlan {
    pub mean_motion: f64,
    pub period_s: f64,
    pub approach: CwTransfer,
    pub probe: CwTransfer,
    /// Distance between the CW-predicted and full two-body arrival points [m].
    pub approach_miss_nonlinear_m: f64,
    pub probe_miss_nonlinear_m: f64,
    pub probe_impact_speed: f64,
}

fn nonlinear_miss(target0: &State, start: Relative, dv: Vec3, aim: Vec3, tof: f64) -> f64 {
    use crate::forces::ForceModel;
    use crate::propagator::propagate;
    let chaser0 = to_inertial(
        target0,
        Relative {
            r: start.r,
            v: start.v + dv,
        },
    );
    match (
        propagate(*target0, ForceModel::TWO_BODY, tof),
        propagate(chaser0, ForceModel::TWO_BODY, tof),
    ) {
        (Ok(t), Ok(c)) => (to_relative(&t, &c).r - aim).norm(),
        _ => f64::INFINITY,
    }
}

/// Close from `start` to the hold point, then fire a probe from rest at the
/// hold point into the target. Each leg is a CW two-impulse transfer, checked
/// against full two-body propagation.
pub fn plan_intercept(i: &InterceptInput) -> Option<InterceptPlan> {
    let r = crate::constants::R_EARTH + i.target_altitude_m;
    let n = math::sqrt(MU_EARTH / (r * r * r));
    let approach = cw_transfer(n, i.start, i.hold_point, i.approach_tof_s, i.samples)?;
    let at_hold = Relative {
        r: i.hold_point,
        v: Vec3::ZERO,
    };
    let probe = cw_transfer(n, at_hold, Vec3::ZERO, i.probe_tof_s, i.samples)?;

    let target0 = State::new(
        Vec3::new(r, 0.0, 0.0),
        Vec3::new(0.0, math::sqrt(MU_EARTH / r), 0.0),
    );
    Some(InterceptPlan {
        mean_motion: n,
        period_s: 2.0 * PI / n,
        approach_miss_nonlinear_m: nonlinear_miss(
            &target0,
            i.start,
            approach.dv1,
            i.hold_point,
            i.approach_tof_s,
        ),
        probe_miss_nonlinear_m: nonlinear_miss(
            &target0,
            at_hold,
            probe.dv1,
            Vec3::ZERO,
            i.probe_tof_s,
        ),
        probe_impact_speed: probe.arrival_velocity.norm(),
        approach,
        probe,
    })
}
