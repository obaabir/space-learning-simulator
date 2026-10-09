//! V&V for the Story Campaign physics (rendezvous, link budget, climate).

use space_core::climate::{self, GlacierInput};
use space_core::comms::{self, LinkInput, LIGHT_YEAR};
use space_core::constants::{MU_EARTH, R_EARTH};
use space_core::math::PI;
use space_core::rendezvous::{self, InterceptInput, Relative};
use space_core::vec3::Mat3;
use space_core::{State, Vec3};

fn assert_close(actual: f64, expected: f64, tol: f64, what: &str) {
    assert!(
        (actual - expected).abs() <= tol,
        "{what}: got {actual}, expected {expected} ± {tol}"
    );
}

// ---------------------------------------------------------------- Rendezvous

/// Vallado Example 6-1: Hohmann from 191.344 km LEO to GEO.
#[test]
fn vallado_example_6_1_hohmann() {
    let h = rendezvous::hohmann(6569.4781e3, 42159.48e3);
    assert_close(h.dv1 / 1e3, 2.457, 1e-3, "Δv1 km/s");
    assert_close(h.dv2 / 1e3, 1.478, 1e-3, "Δv2 km/s");
    assert_close(h.dv_total / 1e3, 3.935, 1e-3, "Δv total km/s");
    assert_close(h.time_of_flight / 3600.0, 5.256, 2e-3, "TOF h");
}

fn mean_motion(alt: f64) -> f64 {
    let r = R_EARTH + alt;
    (MU_EARTH / (r * r * r)).sqrt()
}

/// A point on the V-bar (along-track axis) at rest is a CW equilibrium.
#[test]
fn cw_vbar_hold_is_equilibrium() {
    let n = mean_motion(500e3);
    let hold = Relative {
        r: Vec3::new(0.0, -1500.0, 0.0),
        v: Vec3::ZERO,
    };
    let later = rendezvous::cw_propagate(n, hold, 2.0 * PI / n * 3.3);
    assert!((later.r - hold.r).norm() < 1e-9 && later.v.norm() < 1e-12);
}

/// A radial offset at rest drifts along-track by −12π x₀ per orbit.
#[test]
fn cw_radial_offset_drift() {
    let n = mean_motion(500e3);
    let x0 = 100.0;
    let one_orbit = rendezvous::cw_propagate(
        n,
        Relative {
            r: Vec3::new(x0, 0.0, 0.0),
            v: Vec3::ZERO,
        },
        2.0 * PI / n,
    );
    assert_close(one_orbit.r.x, x0, 1e-6, "x after one orbit");
    assert_close(one_orbit.r.y, -12.0 * PI * x0, 1e-6, "along-track drift");
}

/// CW matches full two-body relative motion for kilometre separations.
#[test]
fn cw_matches_nonlinear_relative_motion() {
    let alt = 500e3;
    let r = R_EARTH + alt;
    let target = State::new(
        Vec3::new(r, 0.0, 0.0),
        Vec3::new(0.0, (MU_EARTH / r).sqrt(), 0.0),
    );
    let rel0 = Relative {
        r: Vec3::new(200.0, -2000.0, 300.0),
        v: Vec3::new(0.1, 0.0, -0.05),
    };
    let chaser = rendezvous::to_inertial(&target, rel0);
    // Round trip of the frame conversion.
    let back = rendezvous::to_relative(&target, &chaser);
    assert!((back.r - rel0.r).norm() < 1e-6 && (back.v - rel0.v).norm() < 1e-9);

    let n = mean_motion(alt);
    let tof = 0.5 * 2.0 * PI / n;
    let force = space_core::forces::ForceModel::TWO_BODY;
    let t1 = space_core::propagator::propagate(target, force, tof).unwrap();
    let c1 = space_core::propagator::propagate(chaser, force, tof).unwrap();
    let truth = rendezvous::to_relative(&t1, &c1);
    let cw = rendezvous::cw_propagate(n, rel0, tof);
    println!(
        "CW vs two-body after half an orbit: {:.3} m",
        (truth.r - cw.r).norm()
    );
    assert!(
        (truth.r - cw.r).norm() < 2.0,
        "CW error {} m",
        (truth.r - cw.r).norm()
    );
}

/// Story scenario: close from 10 km to a 1.5 km stand-off in half an orbit,
/// then fire a probe into the UFO. The linear plan must hold up in the full
/// nonlinear dynamics to within a few metres (measured: 4.0 m approach,
/// 0.17 m probe; 117 m with rectilinear coordinates).
#[test]
fn intercept_plan_story_scenario() {
    let n = mean_motion(600e3);
    let plan = rendezvous::plan_intercept(&InterceptInput {
        target_altitude_m: 600e3,
        start: Relative {
            r: Vec3::new(0.0, -10_000.0, 0.0),
            v: Vec3::ZERO,
        },
        hold_point: Vec3::new(0.0, -1_500.0, 0.0),
        approach_tof_s: PI / n,
        probe_tof_s: 600.0,
        samples: 50,
    })
    .unwrap();
    let last = plan.approach.trajectory.last().unwrap();
    assert_close(last[2], -1_500.0, 1e-6, "arrives at the hold point (CW)");
    println!(
        "approach miss {:.3} m, probe miss {:.4} m, Δv {:.3} m/s",
        plan.approach_miss_nonlinear_m, plan.probe_miss_nonlinear_m, plan.approach.dv_total
    );
    assert!(
        plan.approach_miss_nonlinear_m < 10.0,
        "approach miss {}",
        plan.approach_miss_nonlinear_m
    );
    assert!(
        plan.probe_miss_nonlinear_m < 1.0,
        "probe miss {}",
        plan.probe_miss_nonlinear_m
    );
    assert!(
        plan.approach.dv_total > 0.0 && plan.approach.dv_total < 10.0,
        "Δv {}",
        plan.approach.dv_total
    );
    assert!(plan.probe_impact_speed > 1.0 && plan.probe_impact_speed < 10.0);
}

#[test]
fn whole_orbit_transfer_is_rejected() {
    let n = mean_motion(500e3);
    let start = Relative {
        r: Vec3::new(0.0, -5000.0, 0.0),
        v: Vec3::ZERO,
    };
    assert!(rendezvous::cw_transfer(n, start, Vec3::ZERO, 2.0 * PI / n, 10).is_none());
}

#[test]
fn mat3_inverse() {
    let m = Mat3([[2.0, 1.0, 0.5], [0.0, 3.0, -1.0], [1.0, 0.0, 4.0]]);
    let p = m.mul_mat(m.inverse().unwrap());
    for i in 0..3 {
        for j in 0..3 {
            assert_close(p.0[i][j], if i == j { 1.0 } else { 0.0 }, 1e-12, "M·M⁻¹");
        }
    }
    assert!(Mat3([[1.0, 2.0, 3.0], [2.0, 4.0, 6.0], [0.0, 0.0, 1.0]])
        .inverse()
        .is_none());
}

// ---------------------------------------------------------------- Link budget

/// Textbook identity: FSPL(dB) = 20log10(d_km) + 20log10(f_GHz) + 92.45.
#[test]
fn free_space_path_loss_identity() {
    assert_close(
        comms::free_space_path_loss_db(1_000.0, 1e9),
        92.45,
        0.01,
        "FSPL 1 km @ 1 GHz",
    );
    assert_close(
        comms::free_space_path_loss_db(36_000e3, 12e9),
        20.0 * 36_000f64.log10() + 20.0 * 12f64.log10() + 92.45,
        0.01,
        "GEO Ku",
    );
}

/// DSN 70 m antenna at X-band (8.42 GHz) has ≈ 74 dBi gain.
#[test]
fn dsn_70m_gain() {
    let g = comms::db(comms::parabolic_gain(70.0, 8.42e9, 0.6));
    assert_close(g, 73.9, 0.6, "70 m X-band gain dBi");
}

#[test]
fn link_budget_light_time_and_margin() {
    let base = LinkInput {
        tx_power_w: 1e6,
        tx_dish_m: 100.0,
        rx_dish_m: 100.0,
        frequency_hz: 1.42e9,
        distance_m: 4.24 * LIGHT_YEAR,
        aperture_efficiency: 0.6,
        system_noise_temp_k: 20.0,
        data_rate_bps: 1.0,
        required_ebn0_db: 10.0,
    };
    let r = comms::link_budget(&base);
    assert_close(
        r.light_time_s / (365.25 * 86_400.0),
        4.24,
        1e-9,
        "light time years",
    );
    // Doubling distance costs exactly 6.02 dB.
    let far = comms::link_budget(&LinkInput {
        distance_m: 2.0 * base.distance_m,
        ..base
    });
    assert_close(
        r.ebn0_db - far.ebn0_db,
        20.0 * 2f64.log10(),
        1e-9,
        "inverse-square law",
    );
    assert!(r.equation.contains("E_b"));
}

// ---------------------------------------------------------------- Climate

#[test]
fn positive_degree_days_limits() {
    // Always below freezing: no melt. Always above: PDD = 365 × mean.
    assert_eq!(climate::positive_degree_days(-20.0, 5.0), 0.0);
    assert_close(
        climate::positive_degree_days(10.0, 5.0),
        3650.0,
        1e-6,
        "PDD warm site",
    );
}

#[test]
fn glacier_melts_faster_with_more_warming() {
    let base = GlacierInput {
        ice_thickness_m: 200.0,
        mean_annual_temp_c: -8.0,
        annual_amplitude_c: 8.0,
        warming_rate_c_per_year: 0.03,
        max_warming_c: 4.4,
        ddf_ice_mm: 7.0,
        accumulation_m_we: 0.5,
        max_years: 5_000,
    };
    let slow = climate::glacier_melt(&base).years_to_exposure.unwrap();
    let fast = climate::glacier_melt(&GlacierInput {
        warming_rate_c_per_year: 0.06,
        ..base
    })
    .years_to_exposure
    .unwrap();
    assert!(fast < slow, "fast {fast} vs slow {slow}");
    // No warming at a cold site: the ice survives.
    let frozen = climate::glacier_melt(&GlacierInput {
        warming_rate_c_per_year: 0.0,
        max_years: 500,
        ..base
    });
    assert!(frozen.years_to_exposure.is_none());
}

/// 361.9 km³ of water spread over the ocean is 1 mm of sea level.
#[test]
fn sea_level_rule_of_thumb() {
    let d = climate::ocean_drawdown(361.9, 1.0);
    assert_close(d.sea_level_change_m, -1e-3, 1e-9, "1 mm per 361.9 km³");
}
