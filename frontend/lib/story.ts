// Story Campaign "The Thaw": fiction wraps the chapters, every mechanic is
// computed by the tested physics core (crates/space_core). Chapters marked
// `kind: "narrative"` are story-only: the simulator models physics, not alien
// biology.

export type ChapterKind = "narrative" | "thaw" | "signal" | "thirst" | "intercept";

export interface Chapter {
  id: string;
  number: number;
  title: string;
  kind: ChapterKind;
  story: string[];
  /** One-line statement of the real science in this chapter. */
  science?: string;
}

export const CHAPTERS: Chapter[] = [
  {
    id: "stranded",
    number: 0,
    title: "Stranded",
    kind: "narrative",
    story: [
      "Thousands of years ago, two aliens crossed the stars in a small UFO and set down in a narrow valley between two mountains.",
      "Moments after landing, an earthquake shook the valley. Rock and ice slid over the craft, crushing its antenna. Buried and silent, they could not call home.",
      "Centuries passed. Snow piled up and turned to glacier ice. Humans spread across the Earth, built cities, and never knew that two travellers were sleeping inside the mountain.",
    ],
  },
  {
    id: "thaw",
    number: 1,
    title: "The Thaw",
    kind: "thaw",
    story: [
      "Far in the future, global warming reaches the high mountains. Summer after summer the ice above the valley gets thinner.",
      "One day the last of the glacier melts away and the two mountains are bare again. The aliens break out.",
    ],
    science:
      "Glaciologists estimate melt with the positive-degree-day model: every day above 0 °C melts ice in proportion to how warm it is. How fast the ice disappears depends on the warming scenario humanity chooses.",
  },
  {
    id: "signal",
    number: 2,
    title: "The Signal",
    kind: "signal",
    story: [
      "Free at last, the aliens repair their transmitter and aim it at their home star.",
      "Radio waves spread out as they travel, so the signal grows weaker with every light-year. Will anyone at home hear it?",
    ],
    science:
      "A radio link budget adds up transmitter power, antenna gains and the spreading loss over distance, then compares the received energy per bit with the noise. Nothing travels faster than light, so the message takes years to arrive.",
  },
  {
    id: "thirst",
    number: 3,
    title: "The Thirst",
    kind: "thirst",
    story: [
      "Their civilisation answers. A fleet arrives and begins to drain Earth's oceans, pumping seawater up into their ships.",
      "How much water would they have to take before people on the coast noticed the sea going down?",
    ],
    science:
      "The ocean covers about 362 million km². Removing a volume of water lowers global sea level by that volume divided by the ocean's area.",
  },
  {
    id: "specimens",
    number: 4,
    title: "The Specimens",
    kind: "narrative",
    story: [
      "Scientists capture several invaders and study their biology. Ordinary weapons do nothing: the aliens' bodies resist almost everything found on Earth.",
      "The only weakness is in the aliens themselves. Working from their own biological samples, researchers create a counter-agent, a kind of vaccine that turns the invaders' biology against them.",
      "The counter-agent works only if it reaches the aliens inside their ships. Someone has to fly up and deliver it.",
    ],
    science: "This chapter is story only. The simulator models physics, not alien biology.",
  },
  {
    id: "intercept",
    number: 5,
    title: "Intercept",
    kind: "intercept",
    story: [
      "Engineers build an interceptor rocket shaped like the alien craft, so it can slip close without raising the alarm.",
      "Matching orbit with a UFO is not like driving up to a car: speed up and you rise into a higher, slower orbit and fall behind. The crew must approach to within 1–2 km, hold position, then launch the counter-agent probe into the UFO.",
    ],
    science:
      "Spacecraft rendezvous uses the Clohessy–Wiltshire equations, the same physics used to dock with the International Space Station. Getting to the UFO's orbit in the first place uses a Hohmann transfer.",
  },
  {
    id: "last-stand",
    number: 6,
    title: "Last Stand",
    kind: "narrative",
    story: [
      "The probe strikes home and the counter-agent spreads through the alien ship. The invaders fight back with everything they have.",
      "Humanity answers with protective technology built from captured alien materials and weapons, and with the one thing the invaders never expected: their own biology turned against them.",
      "The fleet breaks apart and withdraws. Earth is saved, and the two mountains stand bare under the Sun, a reminder of what was hidden in the ice.",
    ],
  },
];

/** IPCC AR6 SPM Table SPM.1: best-estimate warming in 2081–2100 vs 1850–1900. */
export const SCENARIOS = [
  { id: "SSP1-2.6", label: "Low emissions (SSP1-2.6)", warming2100: 1.8 },
  { id: "SSP2-4.5", label: "Intermediate (SSP2-4.5)", warming2100: 2.7 },
  { id: "SSP5-8.5", label: "Very high emissions (SSP5-8.5)", warming2100: 4.4 },
] as const;

/** Observed warming 2011–2020 vs 1850–1900 (IPCC AR6 SPM A.1.2). */
export const WARMING_TO_DATE = 1.09;
/** Years from the 2011–2020 reference decade to 2081–2100. */
export const YEARS_TO_2090 = 75;
