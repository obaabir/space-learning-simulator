"""Generate independent reference data for space_core cross-validation.

This is a *separate implementation* of the same physics (NumPy/SciPy DOP853,
Heikkinen closed-form geodetic conversion) with Earth orientation and Sun
position taken from Skyfield. The Rust tests in
``crates/space_core/tests/cross_validation.rs`` compare against these files.

Run from the repo root:

    backend/.venv/Scripts/python backend/tools/generate_benchmarks.py   # Windows
    backend/.venv/bin/python backend/tools/generate_benchmarks.py       # POSIX
"""

from __future__ import annotations

import csv
import math
from datetime import datetime, timezone
from pathlib import Path

import numpy as np
from scipy.integrate import solve_ivp
from skyfield.api import Loader

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "data" / "benchmarks"
SKYFIELD_CACHE = ROOT / "backend" / ".skyfield"

# Constants mandated by CLAUDE.md §5.1.
MU = 3.986004418e14
A_WGS84 = 6378137.0
F_WGS84 = 1.0 / 298.257223563
J2 = 1.08262668e-3
E2 = F_WGS84 * (2.0 - F_WGS84)
B_WGS84 = A_WGS84 * (1.0 - F_WGS84)


def coe_to_rv(a, e, i, raan, argp, nu):
    p = a * (1.0 - e * e)
    r_pqw = np.array([p * math.cos(nu), p * math.sin(nu), 0.0]) / (1.0 + e * math.cos(nu))
    v_pqw = math.sqrt(MU / p) * np.array([-math.sin(nu), e + math.cos(nu), 0.0])

    def rz(t):
        return np.array([[math.cos(t), -math.sin(t), 0], [math.sin(t), math.cos(t), 0], [0, 0, 1]])

    def rx(t):
        return np.array([[1, 0, 0], [0, math.cos(t), -math.sin(t)], [0, math.sin(t), math.cos(t)]])

    q = rz(raan) @ rx(i) @ rz(argp)  # active rotations PQW → inertial
    return q @ r_pqw, q @ v_pqw


def accel_j2(_t, y):
    r = y[:3]
    rn = np.linalg.norm(r)
    a = -MU * r / rn**3
    zr2 = (r[2] / rn) ** 2
    k = -1.5 * J2 * MU * A_WGS84**2 / rn**5
    a = a + k * np.array([r[0] * (1 - 5 * zr2), r[1] * (1 - 5 * zr2), r[2] * (3 - 5 * zr2)])
    return np.concatenate([y[3:], a])


def ecef_to_geodetic(x, y, z):
    """Heikkinen (1982) closed-form solution, as given by Zhu (1994)."""
    a, b, e2 = A_WGS84, B_WGS84, E2
    ep2 = (a * a - b * b) / (b * b)
    p = math.hypot(x, y)
    f = 54.0 * b * b * z * z
    g = p * p + (1.0 - e2) * z * z - e2 * (a * a - b * b)
    c = e2 * e2 * f * p * p / g**3
    s = (1.0 + c + math.sqrt(c * c + 2.0 * c)) ** (1.0 / 3.0)
    k = s + 1.0 + 1.0 / s
    pp = f / (3.0 * k * k * g * g)
    q = math.sqrt(1.0 + 2.0 * e2 * e2 * pp)
    r0 = -pp * e2 * p / (1.0 + q) + math.sqrt(
        0.5 * a * a * (1.0 + 1.0 / q) - pp * (1.0 - e2) * z * z / (q * (1.0 + q)) - 0.5 * pp * p * p
    )
    u = math.sqrt((p - e2 * r0) ** 2 + z * z)
    v = math.sqrt((p - e2 * r0) ** 2 + (1.0 - e2) * z * z)
    z0 = b * b * z / (a * v)
    h = u * (1.0 - b * b / (a * v))
    lat = math.atan2(z + ep2 * z0, p)
    lon = math.atan2(y, x)
    return math.degrees(lat), math.degrees(lon), h


def orbit_benchmark(ts):
    epoch = datetime(2022, 6, 17, tzinfo=timezone.utc)
    duration = 72 * 3600.0
    step = 600.0
    r0, v0 = coe_to_rv(A_WGS84 + 420e3, 0.0, math.radians(51.6), 0.0, 0.0, 0.0)
    t_eval = np.arange(0.0, duration + step / 2, step)
    sol = solve_ivp(
        accel_j2, (0.0, duration), np.concatenate([r0, v0]), method="DOP853", t_eval=t_eval, rtol=1e-13, atol=1e-7
    )
    assert sol.success, sol.message

    path = OUT / "orbit_420km_51.6deg_j2_72h.csv"
    with path.open("w", newline="") as fh:
        fh.write("# Reference ephemeris: circular 420 km / 51.6 deg, RAAN 0, u 0, epoch 2022-06-17T00:00:00Z\n")
        fh.write("# Force model: two-body + J2 (CLAUDE.md constants); SciPy DOP853 rtol=1e-13 atol=1e-7\n")
        fh.write("# Frame: mean-of-date at epoch (MOD); ECEF = R3(GMST) * r with GMST from Skyfield (IAU 2006, UT1 from IERS)\n")
        fh.write("# Geodetic: Heikkinen closed form on WGS84\n")
        w = csv.writer(fh)
        w.writerow(["t_s", "x_m", "y_m", "z_m", "vx_ms", "vy_ms", "vz_ms", "lat_deg", "lon_deg", "alt_m"])
        for k, t in enumerate(sol.t):
            y = sol.y[:, k]
            tt = ts.from_datetime(epoch).tt + t / 86400.0
            gmst = math.radians(ts.tt_jd(tt).gmst * 15.0)
            c, s = math.cos(gmst), math.sin(gmst)
            xe, ye, ze = c * y[0] + s * y[1], -s * y[0] + c * y[1], y[2]
            lat, lon, alt = ecef_to_geodetic(xe, ye, ze)
            w.writerow([f"{t:.1f}", *(f"{v:.6f}" for v in y), f"{lat:.9f}", f"{lon:.9f}", f"{alt:.4f}"])
    print(f"wrote {path.relative_to(ROOT)} ({len(sol.t)} rows)")


def sun_gmst_benchmark(ts, eph):
    earth, sun = eph["earth"], eph["sun"]
    dates = [
        (2000, 1, 1, 12, 0),
        (2006, 4, 2, 0, 0),
        (2022, 3, 20, 15, 33),
        (2022, 6, 17, 0, 0),
        (2022, 6, 21, 9, 14),
        (2022, 9, 23, 1, 4),
        (2026, 10, 6, 12, 0),
    ]
    path = OUT / "sun_gmst_skyfield.csv"
    with path.open("w", newline="") as fh:
        fh.write("# Skyfield GMST (IAU 2006, UT1 from IERS) and apparent Sun RA/Dec/distance (DE421, equinox of date)\n")
        w = csv.writer(fh)
        w.writerow(["year", "month", "day", "hour", "minute", "gmst_deg", "sun_ra_deg", "sun_dec_deg", "sun_dist_au"])
        for y, mo, d, h, mi in dates:
            t = ts.utc(y, mo, d, h, mi)
            ra, dec, dist = earth.at(t).observe(sun).apparent().radec(epoch="date")
            w.writerow([y, mo, d, h, mi, f"{t.gmst * 15.0:.9f}", f"{ra._degrees:.6f}", f"{dec.degrees:.6f}", f"{dist.au:.9f}"])
    print(f"wrote {path.relative_to(ROOT)} ({len(dates)} rows)")


def main():
    import argparse

    parser = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    parser.add_argument("--skip-sun", action="store_true", help="skip the Sun benchmark (needs the 17 MB DE421 download)")
    args = parser.parse_args()

    OUT.mkdir(parents=True, exist_ok=True)
    load = Loader(str(SKYFIELD_CACHE))
    ts = load.timescale()
    orbit_benchmark(ts)
    if not args.skip_sun:
        sun_gmst_benchmark(ts, load("de421.bsp"))


if __name__ == "__main__":
    main()
