//! V&V for launch-vehicle performance.

use space_core::launch_vehicle::{self, Stage, Vehicle, G0};
use space_core::math::DEG;

fn assert_close(actual: f64, expected: f64, tol: f64, what: &str) {
    assert!(
        (actual - expected).abs() <= tol,
        "{what}: got {actual}, expected {expected} ± {tol}"
    );
}

/// Mass ratio e ⇒ Δv = I_sp g₀ exactly.
#[test]
fn rocket_equation_identity() {
    assert_close(
        launch_vehicle::rocket_equation(300.0, std::f64::consts::E, 1.0),
        300.0 * G0,
        1e-9,
        "Δv",
    );
}

/// Earth's rotation helps most at the equator: ω R = 465.1 m/s.
#[test]
fn rotation_bonus() {
    let eq = launch_vehicle::delta_v_to_orbit(200e3, 0.0, 0.0);
    let pole = launch_vehicle::delta_v_to_orbit(200e3, 90.0 * DEG, 0.0);
    assert_close(pole - eq, 465.1, 0.1, "equatorial rotation speed");
    // Texas (26.7°N) keeps ≈ 89 % of it.
    let tx = launch_vehicle::delta_v_to_orbit(200e3, 26.724 * DEG, 0.0);
    assert_close(
        pole - tx,
        465.1 * (26.724 * DEG).cos(),
        0.1,
        "Texas rotation bonus",
    );
}

#[test]
fn two_stage_vehicle() {
    let v = Vehicle {
        stages: vec![
            Stage {
                name: "1".into(),
                dry_mass_kg: 20e3,
                propellant_mass_kg: 380e3,
                engines: 9,
                thrust_sl_n: 0.85e6,
                thrust_vac_n: 0.93e6,
                isp_sl_s: 280.0,
                isp_vac_s: 310.0,
            },
            Stage {
                name: "2".into(),
                dry_mass_kg: 4e3,
                propellant_mass_kg: 100e3,
                engines: 1,
                thrust_sl_n: 0.0,
                thrust_vac_n: 0.95e6,
                isp_sl_s: 0.0,
                isp_vac_s: 345.0,
            },
        ],
        payload_kg: 10e3,
    };
    let p = launch_vehicle::performance(&v, 200e3, 28.5 * DEG, 1.6e3);
    assert_close(p.liftoff_mass_kg, 514e3, 1e-6, "liftoff mass");
    assert_close(
        p.thrust_to_weight,
        9.0 * 0.85e6 / (514e3 * G0),
        1e-12,
        "T/W",
    );
    // Stage 2 starts after stage-1 dry mass is dropped.
    assert_close(p.stages[1].initial_mass_kg, 114e3, 1e-6, "stage 2 m0");
    let dv2 = 345.0 * G0 * (114.0f64 / 14.0).ln();
    assert_close(p.stages[1].delta_v, dv2, 1e-9, "stage 2 Δv");
    assert!(
        p.reaches_orbit,
        "Δv {} vs {}",
        p.total_delta_v, p.required_delta_v
    );
    // Too heavy a payload fails.
    let heavy = launch_vehicle::performance(
        &Vehicle {
            payload_kg: 60e3,
            ..v
        },
        200e3,
        28.5 * DEG,
        1.6e3,
    );
    assert!(!heavy.reaches_orbit);
}
