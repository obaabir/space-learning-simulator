//! Verification tests (NASA-STD-7009 V&V log). Each test cites its reference.

use space_core::constants::{DAY, MU_EARTH, R_EARTH};
use space_core::coverage::BoundingBox;
use space_core::elements::{self, Elements};
use space_core::environment;
use space_core::forces::ForceModel;
use space_core::frames::{self, Geodetic};
use space_core::insertion::{self, Trajectory};
use space_core::math::{DEG, PI, RAD, TAU};
use space_core::mission::{self, MissionConfig, PayloadOps, WeatherSample};
use space_core::propagator::{Propagator, Tolerances};
use space_core::sensors::{ImagingOutcome, SensorKind};
use space_core::time;
use space_core::{State, Vec3};

fn assert_close(actual: f64, expected: f64, tol: f64, what: &str) {
    assert!(
        (actual - expected).abs() <= tol,
        "{what}: got {actual}, expected {expected} ± {tol} (diff {})",
        actual - expected
    );
}

// ---------------------------------------------------------------- CLAUDE.md §7

/// CLAUDE.md §7: h = 600 km, i = 97.79° ⇒ ΔΩ ≈ 0.9856°/day.
#[test]
fn sso_precession_rate_analytic() {
    let rate = elements::nodal_precession_rate(R_EARTH + 600e3, 0.0, 97.79 * DEG) * DAY * RAD;
    assert_close(rate, 0.9856, 1e-3, "J2 nodal rate (deg/day)");
}

/// The numerically integrated node must drift at the analytic secular rate.
/// A least-squares slope over 10 days averages out the short-period J₂ terms.
#[test]
fn sso_precession_rate_numeric() {
    let el = Elements::circular(600e3, 97.79 * DEG, 0.0, 0.0);
    let mut prop = Propagator::new(elements::to_state(&el), ForceModel::default());
    let (mut sx, mut sy, mut sxx, mut sxy, mut n) = (0.0, 0.0, 0.0, 0.0, 0.0);
    let mut unwrap = 0.0;
    let mut last = 0.0;
    let mut t = 0.0;
    while t <= 10.0 * DAY {
        let raan = elements::from_state(&prop.step_to(t).unwrap()).raan;
        if raan - last < -PI {
            unwrap += TAU;
        }
        last = raan;
        let y = (raan + unwrap) * RAD;
        let x = t / DAY;
        sx += x;
        sy += y;
        sxx += x * x;
        sxy += x * y;
        n += 1.0;
        t += 120.0;
    }
    let slope = (n * sxy - sx * sy) / (n * sxx - sx * sx);
    assert_close(slope, 0.9856, 0.005, "numeric nodal rate (deg/day)");
}

/// CLAUDE.md §3: circular LEO velocity ≈ 7.6–7.8 km/s.
#[test]
fn circular_velocity_leo() {
    let v = elements::circular_velocity(R_EARTH + 420e3);
    assert!((7600.0..=7800.0).contains(&v), "v_circ(420 km) = {v}");
    assert_close(v, 7657.0, 2.0, "v_circ at 420 km");
}

// ---------------------------------------------------------------- Vallado

/// Vallado, Fundamentals of Astrodynamics and Applications, Example 2-5 (RV2COE).
#[test]
fn vallado_example_2_5_rv2coe() {
    let s = State::new(
        Vec3::new(6524.834e3, 6862.875e3, 6448.296e3),
        Vec3::new(4.901327e3, 5.533756e3, -1.976341e3),
    );
    let el = elements::from_state(&s);
    assert_close(el.p() / 1e3, 11067.790, 0.01, "p [km]");
    assert_close(el.a / 1e3, 36127.343, 0.05, "a [km]");
    assert_close(el.e, 0.832853, 1e-6, "e");
    assert_close(el.i * RAD, 87.870, 1e-3, "i [deg]");
    assert_close(el.raan * RAD, 227.898, 1e-3, "RAAN [deg]");
    assert_close(el.argp * RAD, 53.38, 1e-2, "argp [deg]");
    assert_close(el.nu * RAD, 92.335, 1e-3, "nu [deg]");
}

#[test]
fn coe_rv_round_trip() {
    let cases = [
        Elements {
            a: 7000e3,
            e: 0.01,
            i: 51.6 * DEG,
            raan: 30.0 * DEG,
            argp: 45.0 * DEG,
            nu: 10.0 * DEG,
        },
        Elements {
            a: 26_560e3,
            e: 0.7,
            i: 63.4 * DEG,
            raan: 280.0 * DEG,
            argp: 270.0 * DEG,
            nu: 200.0 * DEG,
        },
        Elements::circular(600e3, 97.79 * DEG, 123.0 * DEG, 77.0 * DEG),
    ];
    for el in cases {
        let back = elements::from_state(&elements::to_state(&el));
        assert_close(back.a, el.a, 1e-4, "a");
        assert_close(back.e, el.e, 1e-12, "e");
        assert_close(back.i, el.i, 1e-12, "i");
        assert_close(back.raan, el.raan, 1e-10, "raan");
        assert_close(
            back.argp + back.nu,
            el.argp + el.nu,
            1e-9,
            "argument of latitude",
        );
    }
}

/// Vallado Example 3-3: ECEF → geodetic.
#[test]
fn vallado_example_3_3_geodetic() {
    let g = frames::ecef_to_geodetic(Vec3::new(6524.834e3, 6862.875e3, 6448.296e3));
    assert_close(g.lat * RAD, 34.352496, 1e-4, "geodetic latitude");
    assert_close(g.lon * RAD, 46.4464, 1e-4, "longitude");
    assert_close(g.h / 1e3, 5085.22, 0.01, "ellipsoidal height [km]");
}

#[test]
fn geodetic_round_trip() {
    for &(lat, lon, h) in &[
        (0.0, 0.0, 0.0),
        (24.65, 91.8, 15.0),
        (-89.9, -120.0, 600e3),
        (60.0, 179.9, 35_786e3),
    ] {
        let g = Geodetic::from_deg(lat, lon, h);
        let back = frames::ecef_to_geodetic(frames::geodetic_to_ecef(g));
        assert_close(back.lat, g.lat, 1e-12, "lat");
        assert_close(back.lon, g.lon, 1e-12, "lon");
        assert_close(back.h, g.h, 1e-4, "h");
    }
}

/// Vallado Example 3-4: 1996-10-26 14:20:00 UT ⇒ JD 2450383.09722222.
#[test]
fn vallado_example_3_4_julian_date() {
    assert_close(
        time::julian_date(1996, 10, 26, 14, 20, 0.0),
        2_450_383.097_222_22,
        1e-8,
        "JD",
    );
}

#[test]
fn calendar_round_trip() {
    let jd = time::julian_date(2022, 6, 17, 6, 30, 15.25);
    assert_eq!(time::iso8601(jd), "2022-06-17T06:30:15.250");
    assert_eq!(
        time::iso8601(time::julian_date(2024, 2, 29, 23, 59, 59.9996)),
        "2024-03-01T00:00:00.000"
    );
}

/// Vallado Example 3-5: 1992-08-20 12:14:00 UT1 ⇒ GMST = 152.578787810°.
#[test]
fn vallado_example_3_5_gmst() {
    let jd = time::julian_date(1992, 8, 20, 12, 14, 0.0);
    assert_close(frames::gmst(jd) * RAD, 152.578_787_810, 1e-6, "GMST [deg]");
}

#[test]
fn precession_matrix_is_rotation_and_identity_at_j2000() {
    let p = frames::precession_j2000_to_mod(time::J2000 - time::TT_MINUS_UTC / DAY);
    for i in 0..3 {
        for j in 0..3 {
            let expected = if i == j { 1.0 } else { 0.0 };
            assert_close(p.0[i][j], expected, 1e-12, "P(J2000)");
        }
    }
    let p = frames::precession_j2000_to_mod(time::julian_date(2026, 1, 1, 0, 0, 0.0));
    let v = p.mul_vec(Vec3::new(0.3, -0.4, 0.866));
    assert_close(
        v.norm(),
        Vec3::new(0.3, -0.4, 0.866).norm(),
        1e-14,
        "orthonormal",
    );
    // 26 years × 50.29″/yr general precession ≈ 0.363°.
    let x = p.mul_vec(Vec3::X);
    assert_close(
        x.angle_to(Vec3::X) * RAD,
        0.363,
        0.01,
        "accumulated precession",
    );
}

// ---------------------------------------------------------------- Propagator

/// Two-body integrals of motion are conserved over the 72 h verification span
/// (measured relative energy drift at default tolerances: 2.7e-10).
#[test]
fn two_body_conservation_72h() {
    let el = Elements::circular(420e3, 51.6 * DEG, 0.0, 0.0);
    let s0 = elements::to_state(&el);
    let energy = |s: &State| s.v.norm_squared() / 2.0 - MU_EARTH / s.r.norm();
    let mut prop = Propagator::new(s0, ForceModel::TWO_BODY);
    let s1 = prop.step_to(72.0 * 3600.0).unwrap();
    assert!(
        ((energy(&s1) - energy(&s0)) / energy(&s0)).abs() < 1e-9,
        "energy drift"
    );
    let h0 = s0.r.cross(s0.v);
    let h1 = s1.r.cross(s1.v);
    assert!(
        (h1 - h0).norm() / h0.norm() < 1e-9,
        "angular momentum drift"
    );
}

/// After exactly one Keplerian period the orbit closes on itself.
#[test]
fn two_body_period_closure() {
    let el = Elements {
        a: 7500e3,
        e: 0.1,
        i: 30.0 * DEG,
        raan: 0.5,
        argp: 1.0,
        nu: 0.3,
    };
    let s0 = elements::to_state(&el);
    let s1 = Propagator::new(s0, ForceModel::TWO_BODY)
        .step_to(el.period())
        .unwrap();
    assert!(
        (s1.r - s0.r).norm() < 0.05,
        "closure error {} m",
        (s1.r - s0.r).norm()
    );
}

/// Tightening tolerances by 100× moves the 72 h J₂ position by < 1 m,
/// i.e. integration error is far below the 0.1 % (≈ 7 km) target.
/// Measured: rtol 1e-11 → 4.0 m, 1e-12 (default) → 0.40 m, 1e-13 → 0.037 m.
#[test]
fn integrator_convergence_72h() {
    let s0 = elements::to_state(&Elements::circular(420e3, 51.6 * DEG, 0.0, 0.0));
    let t = 72.0 * 3600.0;
    let coarse = Propagator::new(s0, ForceModel::default())
        .step_to(t)
        .unwrap();
    let fine = Propagator::new(s0, ForceModel::default())
        .with_tolerances(Tolerances {
            rtol: 1e-14,
            atol_pos: 1e-7,
            atol_vel: 1e-10,
        })
        .step_to(t)
        .unwrap();
    assert!(
        (coarse.r - fine.r).norm() < 1.0,
        "Δr = {} m",
        (coarse.r - fine.r).norm()
    );
}

#[test]
fn deterministic_bitwise() {
    let s0 = elements::to_state(&Elements::circular(500e3, 45.0 * DEG, 0.0, 0.0));
    let a = Propagator::new(s0, ForceModel::default())
        .step_to(DAY)
        .unwrap();
    let b = Propagator::new(s0, ForceModel::default())
        .step_to(DAY)
        .unwrap();
    assert_eq!(a, b);
}

// ---------------------------------------------------------------- Environment

/// Sun declination at the 2022 June solstice (2022-06-21 09:14 UTC) ≈ +23.44°.
#[test]
fn sun_declination_at_solstice() {
    let s = environment::sun_position_mod(time::julian_date(2022, 6, 21, 9, 14, 0.0));
    let dec = (s.z / s.norm()).asin() * RAD;
    assert_close(dec, 23.436, 0.02, "solar declination");
    assert_close(
        s.norm() / space_core::constants::AU,
        1.0163,
        0.001,
        "Earth–Sun distance (AU)",
    );
}

/// Conical-shadow eclipse fraction agrees with the cylindrical analytic
/// formula (SMAD eq. 5-6) for β = 0 at 420 km: f_E ≈ 0.3875.
#[test]
fn eclipse_fraction_beta_zero() {
    let h = 420e3;
    let r = R_EARTH + h;
    let sun = Vec3::new(space_core::constants::AU, 0.0, 0.0);
    let n = 20_000;
    let mut shadow = 0.0;
    for k in 0..n {
        let u = TAU * k as f64 / n as f64;
        let pos = Vec3::new(r * u.cos(), r * u.sin(), 0.0);
        shadow += 1.0 - environment::illumination_fraction(pos, sun);
    }
    let numeric = shadow / n as f64;
    let analytic = environment::eclipse_fraction_circular(h, 0.0);
    assert_close(analytic, 0.3875, 5e-4, "analytic eclipse fraction");
    assert_close(numeric, analytic, 0.003, "conical vs cylindrical");
}

// ---------------------------------------------------------------- Insertion

#[test]
fn insertion_classification() {
    assert_eq!(
        insertion::classify(200e3, 7000.0, 0.0).trajectory,
        Trajectory::Suborbital
    );
    assert_eq!(
        insertion::classify(200e3, 7790.0, 0.0).trajectory,
        Trajectory::Orbital
    );
    assert_eq!(
        insertion::classify(200e3, 11_100.0, 0.0).trajectory,
        Trajectory::Escape
    );
    // Circular speed at burnout gives a circular orbit.
    let v = elements::circular_velocity(R_EARTH + 300e3);
    let r = insertion::classify(300e3, v, 0.0);
    assert!(r.eccentricity < 1e-9);
    assert_close(r.periapsis_altitude, 300e3, 1e-3, "h_p");
}

// ---------------------------------------------------------------- Mission

fn monsoon(cfg: &mut MissionConfig, cloud: f64, rain: f64) {
    cfg.weather = vec![WeatherSample {
        t: 0.0,
        cloud_fraction: cloud,
        rain_rate: rain,
    }];
}

/// Sun-synchronous orbit with a 10:30 local time of descending node, the
/// classic Earth-observation choice. RAAN = α☉ + (LTAN − 12 h)·15°/h.
fn sso_1030(cfg: &MissionConfig) -> Elements {
    let sun = environment::sun_position_mod(cfg.epoch_jd);
    let ra_sun = sun.y.atan2(sun.x);
    let raan = ra_sun + (22.5 - 12.0) * 15.0 * DEG;
    Elements::circular(600e3, 97.79 * DEG, raan, 0.0)
}

/// CLAUDE.md §3: optical imaging fails under monsoon cloud; SAR succeeds.
#[test]
fn optical_fails_under_monsoon_sar_succeeds() {
    let mut cfg = MissionConfig::sylhet_default();
    cfg.orbit = sso_1030(&cfg);
    cfg.duration = 6.0 * DAY;

    // Clear sky first: the geometry must give the optical sensor a daylight pass.
    let clear = mission::run(&cfg);
    assert!(
        clear.summary.successful_images > 0,
        "optical should image in clear daylight"
    );

    monsoon(&mut cfg, 0.9, 6.0);
    let optical = mission::run(&cfg);
    assert_eq!(optical.summary.successful_images, 0);
    assert!(optical
        .passes
        .iter()
        .any(|p| p.outcome == ImagingOutcome::CloudObscured));

    cfg.payload = SensorKind::Sar;
    let sar = mission::run(&cfg);
    assert!(sar.summary.successful_images > optical.summary.successful_images);
    assert!(
        sar.limit_states.iter().all(|l| l.code != "MASS_OVER_LIMIT"),
        "default SAR build fits 350 kg"
    );
}

/// A dawn–dusk SSO (RAAN ≈ α☉ − 90°) passes Sylhet in twilight: optical
/// sees darkness even under a clear sky.
#[test]
fn dawn_dusk_orbit_leaves_target_dark() {
    let mut cfg = MissionConfig::sylhet_default();
    let sun = environment::sun_position_mod(cfg.epoch_jd);
    cfg.orbit = Elements::circular(600e3, 97.79 * DEG, sun.y.atan2(sun.x) - 90.0 * DEG, 0.0);
    cfg.duration = 4.0 * DAY;
    let r = mission::run(&cfg);
    assert!(r.summary.passes > 0);
    assert_eq!(r.summary.successful_images, 0);
}

/// CLAUDE.md §3: SAR run continuously drains the battery during eclipses.
#[test]
fn sar_continuous_operation_hits_depth_of_discharge() {
    let mut cfg = MissionConfig::sylhet_default();
    cfg.payload = SensorKind::Sar;
    cfg.ops = PayloadOps::DutyCycle { fraction: 1.0 };
    let r = mission::run(&cfg);
    let dod = r
        .limit_states
        .iter()
        .find(|l| l.code == "BATTERY_DEPTH_OF_DISCHARGE")
        .expect("expected DoD limit");
    assert!(
        dod.equation.contains("P_{net}"),
        "limit state must expose its equation"
    );

    cfg.ops = PayloadOps::TargetOnly;
    let r = mission::run(&cfg);
    assert!(r
        .limit_states
        .iter()
        .all(|l| l.code != "BATTERY_DEPTH_OF_DISCHARGE"));
}

#[test]
fn design_limits_are_enforced() {
    let mut cfg = MissionConfig::sylhet_default();
    cfg.payload = SensorKind::Sar;
    cfg.power.array_area = 6.0;
    cfg.power.battery_capacity_wh = 3000.0;
    let codes: Vec<String> = mission::check_design(&cfg, &mission::mass_budget(&cfg))
        .into_iter()
        .map(|l| l.code)
        .collect();
    assert!(codes.contains(&"MASS_OVER_LIMIT".into()));
    assert!(codes.contains(&"ARRAY_OVER_LIMIT".into()));
    assert!(codes.contains(&"BATTERY_OVER_LIMIT".into()));
}

#[test]
fn sylhet_box_access_geometry() {
    let aoi = BoundingBox::sylhet_basin();
    let inside = Geodetic::from_deg(24.6, 91.8, 600e3);
    assert!(aoi.in_access(inside, 0.0, 0.5 * DEG));
    // 10° of longitude away (~1000 km) is out of reach of a 600 km SAR.
    let far = Geodetic::from_deg(24.6, 101.8, 600e3);
    let (inner, outer) = space_core::sensors::Payload::sar().ground_range(600e3);
    assert!(!aoi.in_access(far, inner, outer));
}
