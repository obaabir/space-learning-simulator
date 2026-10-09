"use client";

import { useEffect, useState } from "react";

import Equation from "@/components/Equation";
import { loadSpaceCore } from "@/lib/spaceCore";

import { Ask, Panel, Slider, Stat } from "./ui";

const LIGHT_YEAR = 9.4607304725808e15;

interface LinkResult {
  path_loss_db: number;
  received_power_dbw: number;
  ebn0_db: number;
  margin_db: number;
  closes: boolean;
  light_time_s: number;
  tx_gain_dbi: number;
  rx_gain_dbi: number;
  equation: string;
}

const fmtPower = (w: number) => (w >= 1e6 ? `${(w / 1e6).toPrecision(3)} MW` : w >= 1e3 ? `${(w / 1e3).toPrecision(3)} kW` : `${w.toPrecision(3)} W`);
const fmtRate = (r: number) => (r >= 1e3 ? `${(r / 1e3).toPrecision(3)} kbit/s` : `${r.toPrecision(3)} bit/s`);

export default function SignalChapter() {
  const [power, setPower] = useState(1000);
  const [txDish, setTxDish] = useState(3);
  const [rxDish, setRxDish] = useState(30);
  const [lightYears, setLightYears] = useState(4.24);
  const [rate, setRate] = useState(100);
  const [result, setResult] = useState<LinkResult | null>(null);

  useEffect(() => {
    let live = true;
    loadSpaceCore().then((core) => {
      const r = JSON.parse(
        core.story_link_budget(
          JSON.stringify({
            tx_power_w: power,
            tx_dish_m: txDish,
            rx_dish_m: rxDish,
            frequency_hz: 1.42e9,
            distance_m: lightYears * LIGHT_YEAR,
            aperture_efficiency: 0.6,
            system_noise_temp_k: 20,
            data_rate_bps: rate,
            required_ebn0_db: 10,
          }),
        ),
      ) as LinkResult;
      if (live) setResult(r);
    });
    return () => {
      live = false;
    };
  }, [power, txDish, rxDish, lightYears, rate]);

  const years = result ? result.light_time_s / (365.25 * 86400) : 0;

  return (
    <div className="grid gap-4 lg:grid-cols-[20rem_1fr]">
      <Panel title="The aliens' radio (1.42 GHz hydrogen line)">
        <Slider label="Transmitter power" value={power} min={1} max={1e7} log onChange={setPower} format={fmtPower} />
        <Slider label="Their dish diameter" value={txDish} min={0.5} max={50} step={0.5} onChange={setTxDish} format={(v) => `${v} m`} />
        <Slider label="Home-world receiving dish" value={rxDish} min={5} max={500} step={5} onChange={setRxDish} format={(v) => `${v} m`} />
        <Slider label="Distance to home star" value={lightYears} min={1} max={1000} log onChange={setLightYears} format={(v) => `${v.toPrecision(3)} ly`} />
        <Slider label="Data rate" value={rate} min={0.01} max={1e5} log onChange={setRate} format={fmtRate} />
        <p className="text-[11px] text-slate-500">Receiver noise temperature 20 K; decoding needs Eb/N0 ≥ 10 dB.</p>
      </Panel>

      <div className="space-y-4">
        <div className="grid grid-cols-2 gap-3 md:grid-cols-4">
          <Stat label="Message heard?" value={result ? (result.closes ? "Yes" : "No") : "…"} tone={result?.closes ? "bad" : "good"} />
          <Stat label="Link margin" value={result ? `${result.margin_db.toFixed(1)} dB` : "…"} tone={result && result.margin_db >= 0 ? "bad" : "good"} />
          <Stat label="Spreading loss" value={result ? `${result.path_loss_db.toFixed(0)} dB` : "…"} />
          <Stat label="Travel time at light speed" value={result ? `${years.toPrecision(3)} yr` : "…"} />
        </div>
        {result && <Equation block tex={result.equation} />}
        <Ask>
          {result?.closes
            ? "The home world hears them. Every doubling of distance costs the same number of decibels. Why? And what does the travel time tell humanity about how much warning it gets?"
            : "The signal is lost in the noise. You could add power, enlarge a dish, or slow the data rate. Which one buys the most decibels for the least effort, and why does slowing down help at all?"}
        </Ask>
        <p className="text-[11px] text-slate-500">
          Friis transmission equation with parabolic antenna gain G = η(πD/λ)² (SMAD ch. 16). Real comparison: NASA&apos;s Deep Space Network
          still receives Voyager 1 at about 160 bit/s from more than 160 AU.
        </p>
      </div>
    </div>
  );
}
