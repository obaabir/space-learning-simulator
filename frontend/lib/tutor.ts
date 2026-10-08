// Rule-based Socratic prompts generated from mission telemetry.
//
// CLAUDE.md §5.4: the tutor never gives a numerical answer ("set inclination
// to 97.8°"). It points at the telemetry and asks the student to reason about
// the physics. This is a deterministic stand-in for the LLM tutor endpoint.

import type { DesignInputs, MissionResult } from "./types";

export interface TutorPrompt {
  id: string;
  observe: string;
  ask: string;
}

export function socraticPrompts(r: MissionResult, d: DesignInputs): TutorPrompt[] {
  const out: TutorPrompt[] = [];
  const codes = new Set(r.limit_states.map((l) => l.code));
  const outcomes = r.passes.map((p) => p.outcome);
  const count = (o: string) => outcomes.filter((x) => x === o).length;

  if (codes.has("SUBORBITAL") || codes.has("REENTRY")) {
    out.push({
      id: "suborbital",
      observe: "Your perigee lies inside the atmosphere, so the vehicle comes back down.",
      ask: "Compare your speed with the circular speed √(μ/r) shown in the drawer. Which term of the energy equation ε = v²/2 − μ/r must grow for the orbit to stay above the air?",
    });
  }
  if (codes.has("MASS_OVER_LIMIT")) {
    out.push({
      id: "mass",
      observe: "The spacecraft is heavier than the launch allocation.",
      ask: "Which line of the mass budget dominates? Which of your choices sets it, and what capability would you give up by changing it?",
    });
  }
  if (codes.has("ARRAY_OVER_LIMIT") || codes.has("BATTERY_OVER_LIMIT")) {
    out.push({
      id: "envelope",
      observe: "Part of the power system no longer fits the fixed resource envelope.",
      ask: "If you cannot add more area or capacity, what else in P_net = P_solar − P_payload − P_bus could you change?",
    });
  }
  if (codes.has("BATTERY_DEPTH_OF_DISCHARGE") || codes.has("NEGATIVE_ENERGY_BALANCE")) {
    out.push({
      id: "power",
      observe: "The battery hit its depth-of-discharge floor and the payload was switched off.",
      ask: "Look at the power chart during an eclipse: where does the energy come from when P_solar is zero? Which two levers decide how much of that energy the payload consumes per orbit?",
    });
  }
  if (r.summary.passes === 0) {
    out.push({
      id: "no-access",
      observe: "The sensor never saw the Sylhet Basin during the run.",
      ask: "What is the highest latitude your ground track reaches, and which orbital element controls it? How far apart are neighbouring tracks compared with what your sensor can see?",
    });
  }
  if (count("cloud_obscured") + count("rain_obscured") > 0) {
    out.push({
      id: "clouds",
      observe: "Optical passes reached the target but saw only cloud tops.",
      ask: "Check the cloud fraction on those passes. Why do clouds stop visible light, and is there a part of the electromagnetic spectrum whose wavelength is much longer than a raindrop?",
    });
  }
  if (count("target_in_darkness") > 0) {
    out.push({
      id: "darkness",
      observe: "Some passes happened while the basin was dark or in twilight.",
      ask: "At what local solar time does your orbit cross Bangladesh? J₂ makes the orbit plane drift: how fast does it drift for your inclination, and how fast does the Sun appear to move around the sky?",
    });
  }
  if (d.payload === "sar" && r.summary.successful_images > 0) {
    out.push({
      id: "sar-cost",
      observe: "SAR imaged the flood through the monsoon.",
      ask: "What did that capability cost you in mass and power compared with the optical sensor? How would you justify the trade to a mission review board?",
    });
  }
  if (out.length === 0) {
    out.push({
      id: "reflect",
      observe: "The mission closed: power, mass and coverage all work.",
      ask: "How often did you image the basin? A flood can double in area within a day: is that revisit good enough, and what would you change to improve it?",
    });
  }
  return out;
}
