//! V&V for the Rocket Builder flight model (educational, not certified).

use space_core::launch_vehicle::G0;
use space_core::rocket_flight::*;

fn assert_close(actual: f64, expected: f64, tol: f64, what: &str) {
    assert!(
        (actual - expected).abs() <= tol,
        "{what}: got {actual}, expected {expected} ± {tol}"
    );
}

fn engine(thrust_sl: f64, thrust_vac: f64) -> EngineSpec {
    EngineSpec {
        thrust_sl_n: thrust_sl,
        thrust_vac_n: thrust_vac,
        isp_sl_s: 280.0,
        isp_vac_s: 310.0,
        mass_kg: 400.0,
        min_throttle: 0.6,
    }
}

fn stage(name: &str, e: EngineSpec, prop: f64) -> StageSpec {
    StageSpec {
        name: name.into(),
        engine: e,
        structure_mass_kg: 500.0,
        propellant_kg: prop,
        length_m: 8.0,
        diameter_m: 1.6,
    }
}

fn vehicle(stages: Vec<StageSpec>) -> VehicleSpec {
    VehicleSpec {
        stages,
        top_mass_kg: 200.0,
        fin_mass_kg: 30.0,
        cd0: 0.35,
        reference_area_m2: std::f64::consts::PI * 0.8 * 0.8,
    }
}

fn input(v: VehicleSpec, wind: Vec<WindLayer>) -> FlightInput {
    FlightInput {
        vehicle: v,
        atmosphere: AtmosphereSpec {
            ground_temp_c: 15.0,
            ground_pressure_hpa: 1013.25,
        },
        wind,
        latitude_deg: 23.8,
        throttle: 1.0,
        target_altitude_m: 10_000.0,
        separation_delay_s: 1.0,
        max_time_s: 900.0,
    }
}

/// ISA sea level: 15 °C, 1013.25 hPa ⇒ ρ ≈ 1.225 kg/m³; at 11 km ≈ 0.364 kg/m³.
#[test]
fn isa_density() {
    let a = AtmosphereSpec {
        ground_temp_c: 15.0,
        ground_pressure_hpa: 1013.25,
    };
    assert_close(a.at(0.0, 9.80665).2, 1.225, 0.001, "ρ(0)");
    assert_close(a.at(11_000.0, 9.80665).2, 0.3639, 0.002, "ρ(11 km)");
    assert_close(a.at(11_000.0, 9.80665).1, 22_632.0, 50.0, "p(11 km)");
}

#[test]
fn somigliana_gravity() {
    assert_close(surface_gravity(0.0), 9.7803253, 1e-6, "g equator");
    assert_close(surface_gravity(90.0), 9.8321849, 1e-6, "g pole");
}

/// Meteorological convention: a wind FROM the north blows TOWARD the south.
#[test]
fn wind_direction_convention() {
    let (e, n) = wind_vector(10.0, 0.0);
    assert!(e.abs() < 1e-9 && (n + 10.0).abs() < 1e-9);
    let (e, n) = wind_vector(10.0, 270.0); // from the west → toward the east
    assert!((e - 10.0).abs() < 1e-9 && n.abs() < 1e-9);
    // Component-wise interpolation between layers.
    let layers = [
        WindLayer {
            altitude_m: 0.0,
            speed_ms: 10.0,
            direction_from_deg: 270.0,
        },
        WindLayer {
            altitude_m: 1000.0,
            speed_ms: 20.0,
            direction_from_deg: 270.0,
        },
    ];
    assert_close(wind_at(&layers, 500.0).x, 15.0, 1e-9, "interpolated u");
}

/// TWR = thrust / (launch mass × g); launch mass = dry + propellant.
#[test]
fn design_summary_mass_and_twr() {
    let v = vehicle(vec![stage("S1", engine(200e3, 220e3), 8_000.0)]);
    let s = summarize(&v, 23.8, 1.0);
    assert_close(s.dry_mass_kg, 400.0 + 500.0 + 200.0 + 30.0, 1e-9, "dry");
    assert_close(s.launch_mass_kg, s.dry_mass_kg + 8_000.0, 1e-9, "launch");
    assert_close(
        s.twr,
        200e3 / (s.launch_mass_kg * surface_gravity(23.8)),
        1e-12,
        "TWR",
    );
    let dv = 310.0 * G0 * (s.launch_mass_kg / (s.launch_mass_kg - 8_000.0)).ln();
    assert_close(s.total_delta_v_ms, dv, 1e-9, "Δv");
}

#[test]
fn low_thrust_never_lifts_off() {
    let v = vehicle(vec![stage("S1", engine(60e3, 70e3), 8_000.0)]);
    let r = simulate(&input(v, vec![]));
    assert!(!r.lifted_off);
    assert_eq!(r.max_altitude_m, 0.0);
    assert!(r.events.iter().any(|e| e.kind == "no_liftoff"));
}

#[test]
fn single_stage_flight_mass_decreases_and_reaches_target() {
    let v = vehicle(vec![stage("S1", engine(200e3, 220e3), 8_000.0)]);
    let r = simulate(&input(v, vec![]));
    assert!(r.lifted_off);
    assert!(r.max_altitude_m > 10_000.0, "apogee {}", r.max_altitude_m);
    assert!(r.objective_reached);
    let masses: Vec<f64> = r.samples.iter().map(|s| s.mass).collect();
    assert!(
        masses.windows(2).all(|w| w[1] <= w[0] + 1e-9),
        "mass must never increase"
    );
    assert_close(r.propellant_used_kg, 8_000.0, 1.0, "all propellant burned");
    // Still air: no horizontal drift.
    assert!(r.max_drift_m < 1e-6);
}

#[test]
fn wind_causes_downwind_drift() {
    let v = vehicle(vec![stage("S1", engine(200e3, 220e3), 8_000.0)]);
    // Wind from the west (270°) at 15 m/s should push the rocket east.
    let wind = vec![WindLayer {
        altitude_m: 10.0,
        speed_ms: 15.0,
        direction_from_deg: 270.0,
    }];
    let r = simulate(&input(v, wind));
    let apogee = r
        .samples
        .iter()
        .max_by(|a, b| a.up.partial_cmp(&b.up).unwrap())
        .unwrap();
    assert!(apogee.east > 100.0, "east drift {}", apogee.east);
    assert!(apogee.north.abs() < 1.0);
    assert!(r.still_air_drift_m < 1e-6 && r.max_drift_m > 100.0);
}

#[test]
fn two_stage_separation_and_detached_stage() {
    let v = vehicle(vec![
        stage("S1", engine(200e3, 220e3), 6_000.0),
        stage("S2", engine(40e3, 60e3), 1_200.0),
    ]);
    let r = simulate(&input(v, vec![]));
    assert!(r.events.iter().any(|e| e.kind == "separation"));
    assert_eq!(r.detached.len(), 1);
    let track = &r.detached[0].track;
    // The spent stage keeps rising briefly, then falls back to the ground.
    assert!(track.last().unwrap()[3] < track.iter().map(|p| p[3]).fold(0.0, f64::max));
    assert!(r.samples.iter().any(|s| s.stage == 2 && s.thrust > 0.0));
}

#[test]
fn deterministic() {
    let v = vehicle(vec![stage("S1", engine(200e3, 220e3), 8_000.0)]);
    let wind = vec![WindLayer {
        altitude_m: 10.0,
        speed_ms: 8.0,
        direction_from_deg: 45.0,
    }];
    assert_eq!(
        simulate(&input(v.clone(), wind.clone())),
        simulate(&input(v, wind))
    );
}
