//! Electrical power subsystem: solar array generation and battery state of
//! energy. Default parameters follow Wertz et al., *Space Mission
//! Engineering: The New SMAD*, ch. 21 (triple-junction GaAs cells).

use crate::constants::{AU, SOLAR_CONSTANT};

#[derive(Clone, Copy, Debug, PartialEq)]
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
pub struct PowerConfig {
    /// Solar array area [m²].
    pub array_area: f64,
    /// Cell conversion efficiency η (SMAD: 0.28 for triple-junction GaAs).
    pub cell_efficiency: f64,
    /// Inherent degradation I_d (packing, wiring, temperature; SMAD: 0.77).
    pub inherent_degradation: f64,
    /// Mean cosine loss of the array pointing (1.0 = ideal Sun tracking).
    pub pointing_factor: f64,
    /// Usable battery capacity at 100 % state of energy [Wh].
    pub battery_capacity_wh: f64,
    /// Maximum allowed depth of discharge (LEO Li-ion ≈ 0.3–0.4).
    pub max_depth_of_discharge: f64,
    /// Charge efficiency (energy stored / energy supplied).
    pub charge_efficiency: f64,
    /// Discharge efficiency (energy delivered / energy drawn).
    pub discharge_efficiency: f64,
    /// Constant bus load (avionics, ADCS, thermal, comms) [W].
    pub bus_power: f64,
}

impl Default for PowerConfig {
    fn default() -> Self {
        Self {
            array_area: 2.5,
            cell_efficiency: 0.28,
            inherent_degradation: 0.77,
            pointing_factor: 1.0,
            battery_capacity_wh: 1200.0,
            max_depth_of_discharge: 0.4,
            charge_efficiency: 0.95,
            discharge_efficiency: 0.95,
            bus_power: 150.0,
        }
    }
}

impl PowerConfig {
    /// P_solar = S · (1 AU / d)² · A · η · I_d · cosθ · ν [W]
    ///
    /// `illumination` is the visible solar-disk fraction ν ∈ [0, 1];
    /// `sun_distance` is in metres.
    pub fn solar_power(&self, illumination: f64, sun_distance: f64) -> f64 {
        let flux = SOLAR_CONSTANT * (AU / sun_distance) * (AU / sun_distance);
        flux * self.array_area
            * self.cell_efficiency
            * self.inherent_degradation
            * self.pointing_factor
            * illumination
    }

    /// Minimum allowed stored energy [Wh].
    pub fn floor_wh(&self) -> f64 {
        self.battery_capacity_wh * (1.0 - self.max_depth_of_discharge)
    }
}

/// Battery energy bookkeeping.
#[derive(Clone, Copy, Debug, PartialEq)]
#[cfg_attr(feature = "serde", derive(serde::Serialize, serde::Deserialize))]
pub struct Battery {
    pub energy_wh: f64,
}

impl Battery {
    /// Advance by `dt` seconds with net power P_net = P_solar − P_payload − P_bus.
    /// Surplus charges the battery (× η_c, clipped at capacity); deficit
    /// discharges it (÷ η_d). Returns the energy that could not be stored [Wh].
    pub fn apply(&mut self, cfg: &PowerConfig, p_net: f64, dt: f64) -> f64 {
        let de = p_net * dt / 3600.0;
        if de >= 0.0 {
            let stored = de * cfg.charge_efficiency;
            let room = cfg.battery_capacity_wh - self.energy_wh;
            if stored > room {
                self.energy_wh = cfg.battery_capacity_wh;
                return (stored - room) / cfg.charge_efficiency;
            }
            self.energy_wh += stored;
        } else {
            self.energy_wh += de / cfg.discharge_efficiency;
        }
        0.0
    }

    pub fn state_of_energy(&self, cfg: &PowerConfig) -> f64 {
        self.energy_wh / cfg.battery_capacity_wh
    }
}
