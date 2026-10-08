"""Checks on the independent Python reference implementation and Skyfield."""

import math

import pytest

from tools import generate_benchmarks as gb


def test_heikkinen_matches_vallado_example_3_3():
    lat, lon, h = gb.ecef_to_geodetic(6524.834e3, 6862.875e3, 6448.296e3)
    assert lat == pytest.approx(34.352496, abs=1e-4)
    assert lon == pytest.approx(46.4464, abs=1e-4)
    assert h / 1e3 == pytest.approx(5085.22, abs=0.01)


def test_python_sso_rate_matches_claude_target():
    a = gb.A_WGS84 + 600e3
    n = math.sqrt(gb.MU / a**3)
    rate = -1.5 * n * gb.J2 * (gb.A_WGS84 / a) ** 2 * math.cos(math.radians(97.79))
    assert math.degrees(rate) * 86400 == pytest.approx(0.9856, abs=1e-3)


def test_skyfield_gmst_matches_vallado_example_3_5():
    from skyfield.api import load

    t = load.timescale().ut1(1992, 8, 20, 12, 14, 0)
    assert t.gmst * 15.0 == pytest.approx(152.578787810, abs=1e-5)


def test_benchmark_file_present():
    path = gb.OUT / "orbit_420km_51.6deg_j2_72h.csv"
    assert path.is_file(), "run backend/tools/generate_benchmarks.py"
