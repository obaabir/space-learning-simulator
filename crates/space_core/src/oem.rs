//! CCSDS Orbit Ephemeris Message export (CCSDS 502.0-B-3, KVN format).

use alloc::format;
use alloc::string::String;

use crate::frames;
use crate::time;
use crate::State;

/// One ephemeris line: Julian Date (UTC) and state in the MOD-epoch frame.
pub struct OemPoint {
    pub jd_utc: f64,
    pub state: State,
}

/// Render an OEM in EME2000 (km, km/s). `epoch_jd` is the MOD-epoch frame's
/// defining epoch (the mission start), used to rotate back to EME2000.
pub fn write_oem(
    object_name: &str,
    object_id: &str,
    epoch_jd: f64,
    creation_jd: f64,
    points: &[OemPoint],
) -> String {
    let to_eme = frames::precession_j2000_to_mod(epoch_jd).transpose();
    let mut out = String::new();
    out += "CCSDS_OEM_VERS = 3.0\n";
    out += &format!("CREATION_DATE = {}\n", time::iso8601(creation_jd));
    out += "ORIGINATOR = SPACE-LEARNING-SIM\n\n";
    out += "META_START\n";
    out += &format!("OBJECT_NAME = {object_name}\n");
    out += &format!("OBJECT_ID = {object_id}\n");
    out += "CENTER_NAME = EARTH\n";
    out += "REF_FRAME = EME2000\n";
    out += "TIME_SYSTEM = UTC\n";
    if let (Some(first), Some(last)) = (points.first(), points.last()) {
        out += &format!("START_TIME = {}\n", time::iso8601(first.jd_utc));
        out += &format!("STOP_TIME = {}\n", time::iso8601(last.jd_utc));
    }
    out += "META_STOP\n\n";
    out += "COMMENT Propagated with space_core (Cowell, two-body + J2, DP5(4)).\n";
    out += "COMMENT Frame: MOD-of-epoch rotated to EME2000 with IAU-1976 precession.\n";
    for p in points {
        let r = to_eme.mul_vec(p.state.r) / 1000.0;
        let v = to_eme.mul_vec(p.state.v) / 1000.0;
        out += &format!(
            "{} {:.6} {:.6} {:.6} {:.9} {:.9} {:.9}\n",
            time::iso8601(p.jd_utc),
            r.x,
            r.y,
            r.z,
            v.x,
            v.y,
            v.z
        );
    }
    out
}
