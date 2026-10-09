import type { Metadata } from "next";

import RocketGameLoader from "@/components/game/RocketGameLoader";

export const metadata: Metadata = {
  title: "Rocket Builder · Prototype 1 · Space Learning Simulator",
  description: "Build a rocket, check live weather and launch readiness, and fly it to 10 km in a physics-based simulation.",
};

export default function RocketGamePage() {
  return <RocketGameLoader />;
}
