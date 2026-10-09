// Walkable crew member for the Corvane Gulf Launch Complex: a procedural,
// animated glTF astronaut plus simple ground/collision rules for the site.
// Character locomotion is gameplay, not simulated science, so it lives here
// rather than in the Rust physics core.

import { type GlbAnimation, type GlbChannel, type Material, MeshBuilder, writeGlb } from "./gltf";

const MATERIALS: Record<string, Material> = {
  suit: { color: [0.93, 0.93, 0.92], metallic: 0, roughness: 0.75 },
  suitShade: { color: [0.78, 0.79, 0.8], metallic: 0, roughness: 0.8 },
  helmet: { color: [0.96, 0.96, 0.97], metallic: 0.1, roughness: 0.35 },
  visor: { color: [0.55, 0.42, 0.12], metallic: 1, roughness: 0.08 },
  accent: { color: [0.04, 0.23, 0.55], metallic: 0.2, roughness: 0.4 },
  pack: { color: [0.62, 0.64, 0.67], metallic: 0.3, roughness: 0.5 },
  boot: { color: [0.22, 0.23, 0.25], metallic: 0, roughness: 0.8 },
};

/** Hip and shoulder pivots (metres, +X forward, +Y up, +Z to the right). */
const HIP_Y = 0.95;
const SHOULDER_Y = 1.47;

const rotZ = (a: number): [number, number, number, number] => [0, 0, Math.sin(a / 2), Math.cos(a / 2)];

function swing(node: number, times: number[], angles: number[]): GlbChannel {
  return { node, times, rotations: angles.map(rotZ) };
}

/**
 * Build the crew member: node 0 root, 1 torso, 2 head, 3/4 legs, 5/6 arms.
 * Animations: "walk" (1 s stride cycle) and "idle" (gentle arm sway).
 */
export function characterGlb(): ArrayBuffer {
  const torso = new MeshBuilder(MATERIALS)
    .box("suitShade", [0, 1.0, 0], [0.26, 0.2, 0.36])
    .box("suit", [0, 1.27, 0], [0.28, 0.5, 0.42])
    .box("pack", [-0.23, 1.28, 0], [0.18, 0.52, 0.36])
    .box("accent", [0.145, 1.32, 0], [0.02, 0.14, 0.2])
    .box("accent", [0, 1.12, 0], [0.29, 0.04, 0.43])
    .cylinder("suitShade", [0, 1.51, 0], 0.12, 0.09, 20);
  const head = new MeshBuilder(MATERIALS)
    .sphere("helmet", [0, 0.11, 0], 0.17, 24)
    .sphere("visor", [0.045, 0.115, 0], 0.145, 24);
  const leg = () =>
    new MeshBuilder(MATERIALS)
      .cylinder("suit", [0, -0.86, 0], 0.085, 0.86, 16)
      .sphere("suitShade", [0.02, -0.45, 0], 0.09, 12)
      .box("boot", [0.04, -0.88, 0], [0.28, 0.12, 0.14]);
  const arm = () =>
    new MeshBuilder(MATERIALS)
      .sphere("suit", [0, 0, 0], 0.09, 14)
      .cylinder("suit", [0, -0.58, 0], 0.065, 0.58, 14)
      .box("accent", [0, -0.2, 0], [0.14, 0.04, 0.14])
      .sphere("boot", [0, -0.63, 0], 0.075, 12);

  const nodes = [
    { name: "root", children: [1, 2, 3, 4, 5, 6] },
    { name: "torso", mesh: torso },
    { name: "head", mesh: head, translation: [0, 1.6, 0] as [number, number, number] },
    { name: "legL", mesh: leg(), translation: [0, HIP_Y, -0.11] as [number, number, number] },
    { name: "legR", mesh: leg(), translation: [0, HIP_Y, 0.11] as [number, number, number] },
    { name: "armL", mesh: arm(), translation: [0, SHOULDER_Y, -0.27] as [number, number, number] },
    { name: "armR", mesh: arm(), translation: [0, SHOULDER_Y, 0.27] as [number, number, number] },
  ];

  const t = [0, 0.25, 0.5, 0.75, 1];
  const legA = 0.5;
  const armA = 0.4;
  const idleT = [0, 1.5, 3];
  const animations: GlbAnimation[] = [
    {
      name: "walk",
      channels: [
        swing(3, t, [legA, 0, -legA, 0, legA]),
        swing(4, t, [-legA, 0, legA, 0, -legA]),
        swing(5, t, [-armA, 0, armA, 0, -armA]),
        swing(6, t, [armA, 0, -armA, 0, armA]),
      ],
    },
    {
      name: "idle",
      channels: [
        swing(3, idleT, [0, 0, 0]),
        swing(4, idleT, [0, 0, 0]),
        swing(5, idleT, [0.04, -0.04, 0.04]),
        swing(6, idleT, [-0.04, 0.04, -0.04]),
      ],
    },
  ];
  return writeGlb(MATERIALS, nodes, animations);
}

// ------------------------------------------------------------------ Site rules

/** Axis-aligned rectangle in site ENU metres: [eastMin, eastMax, northMin, northMax]. */
type Rect = [number, number, number, number];
type Circle = { e: number; n: number; r: number };

/** Character radius used for collisions [m]. */
const BODY_R = 0.3;

const PAD_A = { e: 300, n: 260 };
const TANKS = { e: 190, n: 260 };
const PAD_B = { e: 300, n: -320 };
const CAMPUS = { e: -720, n: 40 };

/**
 * Model-local (x, z) → site (east, north) for a placement at heading 0.
 * CesiumJS uses glTF +Z as forward, so model +X points north and +Z east.
 */
const at = (o: { e: number; n: number }, x: number, z: number) => ({ e: o.e + z, n: o.n + x });
/** Box of size w (along model x) × d (along model z) → site rectangle. */
const rect = (o: { e: number; n: number }, x: number, z: number, w: number, d: number): Rect => {
  const c = at(o, x, z);
  return [c.e - d / 2, c.e + d / 2, c.n - w / 2, c.n + w / 2];
};

const RECTS: Rect[] = [
  // Pad A: tower, blast walls, ground equipment, pipes, perimeter fence (gate on the west side).
  rect(PAD_A, 16, 0, 12, 12),
  rect(PAD_A, -26, 0, 1.2, 44),
  rect(PAD_A, 0, -30, 36, 1.2),
  rect(PAD_A, 6, 30, 48, 1.2),
  rect(PAD_A, 46.5, -38, 27, 2.5),
  rect(PAD_A, 50, 38, 27, 6),
  rect(PAD_A, -20, -16, 3, 6.5),
  rect(PAD_A, 38, 22, 7, 12),
  rect(PAD_A, -39, 0, 62, 7),
  rect(PAD_A, 0, -128, 278, 0.6),
  rect(PAD_A, 0, 128, 278, 0.6),
  rect(PAD_A, -138, -70, 0.6, 116),
  rect(PAD_A, -138, 70, 0.6, 116),
  rect(PAD_A, 138, 0, 0.6, 256),
  // Propellant farm pipe rack.
  rect(TANKS, 2, 14, 64, 0.8),
  // Pad B service tower.
  rect(PAD_B, -6.5, 0, 3, 4),
  // Campus buildings.
  rect(CAMPUS, -100, -40, 34, 30),
  rect(CAMPUS, -55, -40, 34, 30),
  rect(CAMPUS, 10, -50, 62, 46),
  rect(CAMPUS, -60, 55, 80, 45),
  rect(CAMPUS, 70, 60, 70, 32),
];

const CIRCLES: Circle[] = [
  // Launch-mount legs (you can walk underneath the mount between them).
  ...Array.from({ length: 6 }, (_, k) => {
    const a = (k / 6) * 2 * Math.PI + Math.PI / 6;
    return { ...at(PAD_A, 8.3 * Math.sin(a), 8.3 * Math.cos(a)), r: 1.8 };
  }),
  { ...at(PAD_A, 62, 44), r: 2.2 },
  // Propellant tanks and sphere supports.
  ...Array.from({ length: 8 }, (_, k) => ({ ...at(TANKS, -24 + (k % 4) * 9, k < 4 ? -12 : 0), r: 3.2 })),
  { ...at(TANKS, 14, 12), r: 5 },
  { ...at(TANKS, 28, 12), r: 5 },
  // Pad B launch-table legs, lightning masts, water-tower legs.
  ...[-3.5, 3.5].flatMap((x) => [-3.5, 3.5].map((z) => ({ ...at(PAD_B, x, z), r: 0.6 }))),
  ...[-40, 40].flatMap((x) => [-40, 40].map((z) => ({ ...at(PAD_B, x, z), r: 0.7 }))),
  ...[-4, 4].flatMap((dx) => [-4, 4].map((dz) => ({ ...at(PAD_B, 34 + dx, -28 + dz), r: 0.4 }))),
  // Upper stage on its stand, recovered booster.
  { e: -620, n: 120, r: 6 },
  { e: -800, n: -58, r: 3 },
];

/** Concrete aprons: [rect, surface height above the grass]. */
const APRONS: [Rect, number][] = [
  [rect(TANKS, 0, 0, 70, 55), 0.4],
  [rect(PAD_A, 0, 0, 280, 260), 0.38],
  [rect(PAD_B, 0, 0, 110, 110), 0.4],
  [rect(CAMPUS, 0, 0, 330, 230), 0.4],
];

export function groundHeight(e: number, n: number): number {
  for (const [[e0, e1, n0, n1], h] of APRONS) if (e >= e0 && e <= e1 && n >= n0 && n <= n1) return h;
  if (Math.hypot(e - 60, n + 760) <= 42) return 0.3; // landing zone
  return 0;
}

export function blocked(e: number, n: number): boolean {
  for (const [e0, e1, n0, n1] of RECTS) {
    if (e >= e0 - BODY_R && e <= e1 + BODY_R && n >= n0 - BODY_R && n <= n1 + BODY_R) return true;
  }
  for (const c of CIRCLES) if (Math.hypot(e - c.e, n - c.n) < c.r + BODY_R) return true;
  return false;
}

// ------------------------------------------------------------------ Movement

export interface WalkInput {
  /** Joystick vector, x right / y forward, each −1…1. */
  joyX: number;
  joyY: number;
  keys: Set<string>;
  run: boolean;
  jump: boolean;
}

export interface WalkState {
  e: number;
  n: number;
  /** Feet height above the ellipsoid [m]. */
  h: number;
  vUp: number;
  /** Model heading [rad] (0 = facing east, clockwise). */
  heading: number;
  speed: number;
}

export const WALK_SPEED = 4;
export const RUN_SPEED = 12;
const JUMP_SPEED = 4.2;
const G = 9.81;
const TURN_RATE = 10;

export function spawnState(): WalkState {
  // On the Pad A apron, south-west of the mount with a clear line to it.
  const e = 262;
  const n = 226;
  return { e, n, h: groundHeight(e, n), vUp: 0, heading: Math.atan2(-(PAD_A.n - n), PAD_A.e - e), speed: 0 };
}

export function readInput(i: WalkInput): { x: number; y: number } {
  let x = 0;
  let y = 0;
  if (i.keys.has("w") || i.keys.has("arrowup")) y += 1;
  if (i.keys.has("s") || i.keys.has("arrowdown")) y -= 1;
  if (i.keys.has("d") || i.keys.has("arrowright")) x += 1;
  if (i.keys.has("a") || i.keys.has("arrowleft")) x -= 1;
  if (x === 0 && y === 0) return { x: i.joyX, y: i.joyY };
  const m = Math.hypot(x, y);
  return { x: x / m, y: y / m };
}

/**
 * Advance the character by `dt` seconds. Movement is relative to the camera
 * heading `camHeading` (0 = looking north, clockwise). Jumps follow
 * h(t) = v₀t − ½gt² with g = 9.81 m/s².
 */
export function step(s: WalkState, input: WalkInput, camHeading: number, dt: number): WalkState {
  const { x, y } = readInput(input);
  const mag = Math.min(1, Math.hypot(x, y));
  const run = input.run || input.keys.has("shift");
  const speed = mag * (run ? RUN_SPEED : WALK_SPEED);
  let { e, n, heading } = s;

  if (mag > 0.05) {
    const fe = Math.sin(camHeading);
    const fn = Math.cos(camHeading);
    const re = Math.cos(camHeading);
    const rn = -Math.sin(camHeading);
    const de = (fe * y + re * x) / mag;
    const dn = (fn * y + rn * x) / mag;
    const ne = e + de * speed * dt;
    const nn = n + dn * speed * dt;
    // Slide along obstacles: try the full move, then each axis alone.
    if (!blocked(ne, nn)) [e, n] = [ne, nn];
    else if (!blocked(ne, n)) e = ne;
    else if (!blocked(e, nn)) n = nn;
    const target = Math.atan2(-dn, de);
    let d = target - heading;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    heading += d * Math.min(1, TURN_RATE * dt);
  }

  const ground = groundHeight(e, n);
  let { h, vUp } = s;
  const onGround = h <= ground + 0.01;
  if (input.jump && onGround) vUp = JUMP_SPEED;
  input.jump = false;
  vUp -= G * dt;
  h += vUp * dt;
  if (h <= ground) {
    h = ground;
    vUp = 0;
  }
  return { e, n, h, vUp, heading, speed };
}
