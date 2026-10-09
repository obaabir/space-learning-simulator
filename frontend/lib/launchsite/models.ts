// Procedural 3D models for the fictional Corvane Gulf Launch Complex.
// Dimensions are realistic for their vehicle class; the designs are original.
// Local frame: metres, +Y up, origin at the model's ground/base centre.

import { type Material, MeshBuilder, type V3 } from "./gltf";

const MATERIALS: Record<string, Material> = {
  // Polished 300-series stainless: bright, slightly bluish; partly
  // metallic so it stays bright under CesiumJS image-based lighting.
  steel: { color: [0.93, 0.94, 0.96], metallic: 0.7, roughness: 0.28 },
  weld: { color: [0.6, 0.61, 0.63], metallic: 1, roughness: 0.45 },
  steelDark: { color: [0.42, 0.42, 0.43], metallic: 1, roughness: 0.5 },
  frost: { color: [0.95, 0.96, 0.98], metallic: 0, roughness: 0.9 },
  tile: { color: [0.05, 0.05, 0.06], metallic: 0, roughness: 0.85 },
  white: { color: [0.93, 0.94, 0.95], metallic: 0, roughness: 0.45 },
  soot: { color: [0.55, 0.53, 0.5], metallic: 0, roughness: 0.8 },
  black: { color: [0.07, 0.07, 0.08], metallic: 0.1, roughness: 0.6 },
  titanium: { color: [0.55, 0.56, 0.58], metallic: 1, roughness: 0.6 },
  engine: { color: [0.3, 0.27, 0.25], metallic: 1, roughness: 0.4 },
  structure: { color: [0.3, 0.31, 0.33], metallic: 0.7, roughness: 0.55 },
  galvanized: { color: [0.5, 0.52, 0.55], metallic: 0.75, roughness: 0.45 },
  mountGray: { color: [0.66, 0.67, 0.69], metallic: 0.5, roughness: 0.5 },
  legCladding: { color: [0.8, 0.81, 0.82], metallic: 0.3, roughness: 0.55 },
  orange: { color: [0.95, 0.38, 0.06], metallic: 0.2, roughness: 0.5 },
  fence: { color: [0.25, 0.26, 0.27, 0.55], metallic: 0.5, roughness: 0.6, doubleSided: true },
  concrete: { color: [0.63, 0.62, 0.59], metallic: 0, roughness: 0.95 },
  concreteDark: { color: [0.36, 0.35, 0.34], metallic: 0, roughness: 0.95 },
  red: { color: [0.72, 0.12, 0.1], metallic: 0.3, roughness: 0.5 },
  glass: { color: [0.18, 0.28, 0.36], metallic: 0.9, roughness: 0.08 },
  cladding: { color: [0.87, 0.88, 0.89], metallic: 0.4, roughness: 0.5 },
  claddingGray: { color: [0.62, 0.64, 0.66], metallic: 0.4, roughness: 0.5 },
  door: { color: [0.25, 0.27, 0.3], metallic: 0.6, roughness: 0.5 },
  accent: { color: [0.04, 0.23, 0.55], metallic: 0.2, roughness: 0.4 },
  tank: { color: [0.9, 0.9, 0.9], metallic: 0.2, roughness: 0.4 },
  paintWhite: { color: [0.97, 0.97, 0.97], metallic: 0, roughness: 0.7 },
};

const builder = () => new MeshBuilder(MATERIALS);
const deg = Math.PI / 180;

/** Tangent-ogive nose profile from radius R at y0, length L. */
function ogive(R: number, L: number, y0: number, steps = 16, inset = 0): [number, number][] {
  const rho = (R * R + L * L) / (2 * R);
  const out: [number, number][] = [];
  for (let k = 0; k <= steps; k++) {
    const h = (L * k) / steps;
    const r = Math.max(0, Math.sqrt(Math.max(0, rho * rho - h * h)) + R - rho);
    out.push([k === steps ? 0 : r + inset, y0 + h]);
  }
  return out;
}

function engineBell(b: MeshBuilder, at: V3, rExit: number, height: number) {
  b.lathe(
    "engine",
    [
      [0, 0],
      [rExit, 0],
      [rExit, 0],
      [rExit * 0.55, height * 0.6],
      [rExit * 0.4, height],
      [0, height],
    ],
    { center: at, segments: 20 },
  );
}

// ------------------------------------------------------------------ Halcyon

/**
 * Black-tiled upper stage with its base at `y0` (8 m diameter, 48 m tall).
 * Thermal-protection tiles cover everything except a narrow steel strip on
 * the +X (leeward) side; forward and aft flaps stick out along ±Z.
 */
function upperStage(b: MeshBuilder, y0: number) {
  const R = 4;
  b.lathe("steel", [[0, y0], [R, y0], [R, y0], [R, y0 + 34], ...ogive(R, 12, y0 + 34)]);
  // Tiles: all but a 50° strip centred on +X (θ = 90°).
  b.lathe(
    "tile",
    [
      [R + 0.05, y0 + 0.3],
      [R + 0.05, y0 + 34],
    ],
    { thetaStart: 115 * deg, thetaLength: 310 * deg, segments: 56 },
  );
  b.lathe("tile", [[R + 0.05, y0 + 34], ...ogive(R, 12, y0 + 34, 18, 0.05).slice(1)], { segments: 56 });
  for (const s of [1, -1]) {
    // Aft flaps: large, near the base.
    b.box("tile", [0, y0 + 5.5, s * (R + 1.8)], [0.6, 11, 3.6]);
    b.box("tile", [0, y0 + 4.2, s * (R + 4.4)], [0.55, 7, 1.8]);
    b.box("steelDark", [0, y0 + 10.6, s * (R + 0.6)], [1.6, 1.4, 1.2]); // hinge fairing
    // Forward flaps: on the nose, swept back.
    b.box("tile", [0, y0 + 38.5, s * (R + 0.6)], [0.5, 8, 3]);
    b.box("tile", [0, y0 + 37.2, s * (R + 2.6)], [0.45, 5, 1.6]);
  }
}

/**
 * Halcyon super-heavy: 8 m stainless-steel booster (66 m, 29 engines) with a
 * 48 m black-tiled reusable upper stage. Base of the booster at y = 0;
 * total 114.5 m.
 */
export function halcyonStack(): ArrayBuffer {
  const b = builder();
  const R = 4;
  // Booster engines: 20 outer, 8 inner, 1 centre.
  for (let k = 0; k < 20; k++) {
    const a = (k / 20) * 2 * Math.PI;
    engineBell(b, [3.2 * Math.sin(a), -1.6, 3.2 * Math.cos(a)], 0.55, 1.6);
  }
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * 2 * Math.PI;
    engineBell(b, [1.7 * Math.sin(a), -1.4, 1.7 * Math.cos(a)], 0.6, 1.4);
  }
  engineBell(b, [0, -1.4, 0], 0.6, 1.4);
  // Engine skirt and stainless body with circumferential weld seams every
  // 1.83 m (one rolled steel ring).
  b.lathe("steelDark", [
    [0, 0],
    [R, 0],
    [R, 0],
    [R, 2],
  ]);
  b.lathe("steel", [
    [R, 2],
    [R, 66],
  ]);
  for (let y = 3.6; y < 65.5; y += 1.83) {
    b.lathe(
      "weld",
      [
        [R + 0.015, y],
        [R + 0.015, y + 0.07],
      ],
      { segments: 56 },
    );
  }
  // Raceway and conduit.
  b.box("steelDark", [0, 34, R + 0.25], [0.9, 62, 0.5]);
  b.box("weld", [(R + 0.18) * Math.sin(200 * deg), 34, (R + 0.18) * Math.cos(200 * deg)], [0.4, 60, 0.4], 200 * deg);
  // Grid fins near the top.
  for (const a of [45, 135, 225, 315]) {
    const r = R + 2.4;
    b.box("titanium", [r * Math.sin(a * deg), 61.8, r * Math.cos(a * deg)], [4.8, 3.6, 0.45], a * deg);
    b.box("steelDark", [(R + 0.3) * Math.sin(a * deg), 61.8, (R + 0.3) * Math.cos(a * deg)], [1.4, 2.2, 0.6], a * deg);
  }
  // Ribbed hot-staging ring: dark vents between bright ribs.
  b.lathe("black", [
    [R - 0.1, 66.3],
    [R - 0.1, 68.2],
  ]);
  b.lathe("steel", [
    [R, 66],
    [R, 66.3],
  ]);
  b.lathe("steel", [
    [R, 68.2],
    [R, 68.5],
  ]);
  for (let k = 0; k < 28; k++) {
    const a = (k / 28) * 2 * Math.PI;
    b.box("steel", [R * Math.sin(a), 67.25, R * Math.cos(a)], [0.45, 1.9, 0.35], a);
  }
  upperStage(b, 68.5);
  return b.toGlb();
}

// ------------------------------------------------------------------ Meridian

/**
 * Meridian medium-lift: 3.9 m kerosene/oxygen booster with 9 engines, grid
 * fins and folded landing legs; second stage and 5.2 m payload fairing.
 * Engine exits at y = 0; height 63 m. `flightProven` adds re-entry soot.
 */
export function meridian(flightProven = true): ArrayBuffer {
  const b = builder();
  const R = 1.95;
  for (let k = 0; k < 8; k++) {
    const a = (k / 8) * 2 * Math.PI + Math.PI / 8;
    engineBell(b, [1.25 * Math.sin(a), 0, 1.25 * Math.cos(a)], 0.45, 1.2);
  }
  engineBell(b, [0, 0, 0], 0.45, 1.2);
  b.lathe("black", [
    [0, 1.2],
    [R, 1.2],
    [R, 1.2],
    [R, 1.9],
  ]);
  b.lathe("white", [
    [R, 1.9],
    [R, 41],
  ]);
  if (flightProven) {
    b.lathe("soot", [
      [R + 0.01, 1.9],
      [R + 0.01, 12],
    ]);
    b.lathe("soot", [[R + 0.01, 36], [R + 0.01, 41]], { thetaStart: 0, thetaLength: Math.PI });
  }
  b.lathe("frost", [
    [R + 0.015, 14],
    [R + 0.015, 27],
  ]);
  b.lathe("accent", [
    [R + 0.02, 30],
    [R + 0.02, 30.8],
  ]);
  // Folded landing legs and grid fins.
  for (const a of [0, 90, 180, 270]) {
    const s = Math.sin(a * deg);
    const c = Math.cos(a * deg);
    b.beam("black", [(R + 0.25) * s, 1.4, (R + 0.25) * c], [(R + 0.25) * s, 13, (R + 0.25) * c], 0.7);
    b.box("black", [(R + 0.35) * s, 1.2, (R + 0.35) * c], [1.1, 0.4, 1.1], a * deg);
    const g = a + 45;
    const r = R + 0.8;
    b.box("titanium", [r * Math.sin(g * deg), 39.6, r * Math.cos(g * deg)], [1.5, 1.2, 0.15], g * deg);
  }
  // Interstage, second stage, fairing.
  b.lathe("black", [
    [R, 41],
    [R, 45],
  ]);
  b.lathe("white", [
    [R, 45],
    [R, 53],
    [2.6, 54.2],
    [2.6, 54.2],
    [2.6, 58.5],
    ...ogive(2.6, 4.5, 58.5),
  ]);
  b.box("accent", [0, 56.2, 2.61], [0.6, 2.8, 0.05]);
  return b.toGlb();
}

// ------------------------------------------------------------------ Pads

function lattice(
  b: MeshBuilder,
  cx: number,
  cz: number,
  w: number,
  d: number,
  y0: number,
  h: number,
  bay: number,
  member: number,
  mat = "structure",
) {
  const corners: [number, number][] = [
    [cx - w / 2, cz - d / 2],
    [cx + w / 2, cz - d / 2],
    [cx + w / 2, cz + d / 2],
    [cx - w / 2, cz + d / 2],
  ];
  for (const [x, z] of corners) b.beam(mat, [x, y0, z], [x, y0 + h, z], member * 1.4);
  const levels = Math.round(h / bay);
  for (let l = 0; l <= levels; l++) {
    const y = y0 + (h * l) / levels;
    for (let k = 0; k < 4; k++) {
      const [x1, z1] = corners[k];
      const [x2, z2] = corners[(k + 1) % 4];
      b.beam(mat, [x1, y, z1], [x2, y, z2], member);
      if (l < levels) {
        const yn = y0 + (h * (l + 1)) / levels;
        const [xa, za] = l % 2 ? [x1, z1] : [x2, z2];
        const [xb, zb] = l % 2 ? [x2, z2] : [x1, z1];
        b.beam(mat, [xa, y, za], [xb, yn, zb], member * 0.7);
      }
    }
  }
}

/**
 * Pad A: orbital launch mount (ring table on six clad legs, top at y = 21)
 * with deluge plate, and a 146 m galvanised integration tower beside it (+X)
 * with catch arms, quick-disconnect arm, blast walls, ground-support
 * containers, a boom lift and a mobile crane. Origin at the mount centre.
 */
export const PAD_A_MOUNT_HEIGHT = 21;
export function padA(): ArrayBuffer {
  const b = builder();
  // 280 × 260 m pad; top at 0.38 m so it sits just under the propellant farm's
  // pad (0.40 m) where the two overlap, avoiding flicker.
  b.box("concrete", [0, 0.19, 0], [280, 0.38, 260]);
  b.box("concreteDark", [0, 0.42, 0], [32, 0.04, 32]);
  b.cylinder("steelDark", [0, 0.4, 0], 8.5, 0.5, 40);
  // Launch mount: six thick clad legs and a heavy ring table with clamps.
  for (let k = 0; k < 6; k++) {
    const a = (k / 6) * 2 * Math.PI + Math.PI / 6;
    b.cylinder("legCladding", [8.3 * Math.sin(a), 0.4, 8.3 * Math.cos(a)], 1.8, 17.8, 24);
  }
  b.lathe("mountGray", [
    [5.4, 18],
    [10.6, 18],
    [10.6, 18],
    [10.6, 21],
    [10.6, 21],
    [5.4, 21],
    [5.4, 21],
    [5.4, 18],
  ]);
  b.lathe("steelDark", [
    [10.6, 19.2],
    [10.9, 19.2],
    [10.9, 19.2],
    [10.9, 20.2],
  ]);
  for (let k = 0; k < 20; k++) {
    const a = (k / 20) * 2 * Math.PI;
    b.box("steelDark", [4.7 * Math.sin(a), 21.7, 4.7 * Math.cos(a)], [1.1, 1.5, 0.9], a);
  }
  // Booster quick-disconnect on the tower side.
  b.box("steelDark", [6.6, 23, 0], [2.6, 4, 3.4]);

  // Integration tower, 6 m from the vehicle.
  const tx = 16;
  const face = tx - 6;
  lattice(b, tx, 0, 12, 12, 0.4, 146, 7.3, 1.0, "galvanized");
  b.box("galvanized", [tx, 147, 0], [13, 2, 13]);
  b.box("galvanized", [tx - 1, 150.5, 0], [8, 5, 6]);
  b.beam("galvanized", [tx + 3, 148, 3], [tx + 3, 160, 3], 0.4); // lightning mast
  // Catch arms ("chopsticks") on their carriage, raised to the upper stage.
  b.box("black", [face - 1, 115, 0], [2.2, 10, 15]);
  for (const s of [1, -1]) {
    b.beam("black", [face - 1.5, 115, s * 6.5], [-7, 115, s * 5.6], 2.2);
    b.beam("black", [face - 1.5, 112, s * 6.5], [-1, 115, s * 5.8], 0.5); // truss chord
    b.box("black", [-7, 115, s * 5.6], [2.6, 2.6, 2.4]);
  }
  // Upper-stage quick-disconnect arm with diagonal brace.
  b.beam("galvanized", [face, 95, 0], [4.6, 95, 0], 1.8);
  b.beam("galvanized", [face, 86, 0], [5.6, 95, 0], 0.7);
  // Pipes from the propellant farm (−X side).
  for (const z of [-3, 0, 3]) b.beam("steel", [-70, 1.2, z], [-8, 1.2, z * 0.6], 0.7);

  // Black blast walls around the mount.
  b.box("black", [-26, 1.6, 0], [1.2, 2.4, 44]);
  b.box("black", [0, 1.6, -30], [36, 2.4, 1.2]);
  b.box("black", [6, 1.6, 30], [48, 2.4, 1.2]);
  // Ground-support equipment containers and a gas tank.
  for (let i = 0; i < 4; i++) b.box("paintWhite", [36 + i * 7, 1.85, -38], [6, 2.9, 2.5]);
  for (let i = 0; i < 3; i++) b.box("cladding", [40 + i * 8, 2.4, 38], [7, 4, 6]);
  b.cylinder("tank", [62, 0.4, 44], 2.2, 22, 20);
  // Orange boom lift reaching the booster.
  b.box("orange", [-20, 1.4, -16], [3, 2, 6.5]);
  b.beam("orange", [-20, 2.6, -15], [-6.5, 26, -5], 0.55);
  b.box("orange", [-6, 26.5, -4.6], [2, 1.2, 1.8]);
  // White mobile crane boom leaning towards the tower.
  b.box("paintWhite", [38, 2, 22], [7, 3.2, 12]);
  b.beam("paintWhite", [37, 3.6, 21], [27, 74, 10], 1.1);
  b.beam("paintWhite", [27, 74, 10], [21.5, 104, 5], 0.7);
  // Perimeter fence with a 24 m gate on the west (road) side.
  for (const [cx, cz, w, d] of [
    [0, -128, 278, 0.06],
    [0, 128, 278, 0.06],
    [-138, -70, 0.06, 116],
    [-138, 70, 0.06, 116],
    [138, 0, 0.06, 256],
  ])
    b.box("fence", [cx, 1.4, cz], [w, 2, d]);
  return b.toGlb();
}

/** Pad B: medium-lift pad with launch table (top y = 6), service tower, flame trench, four lightning masts and a water tower. */
export const PAD_B_TABLE_HEIGHT = 6;
export function padB(): ArrayBuffer {
  const b = builder();
  b.box("concrete", [0, 0.2, 0], [110, 0.4, 110]);
  b.box("black", [0, 0.25, 22], [9, 0.45, 34]); // flame trench exit
  for (const [x, z] of [
    [-3.5, -3.5],
    [3.5, -3.5],
    [3.5, 3.5],
    [-3.5, 3.5],
  ])
    b.box("structure", [x, 3, z], [1.2, 6, 1.2]);
  for (const s of [1, -1]) {
    b.box("structure", [0, 5.6, s * 3.5], [8.2, 0.8, 1]);
    b.box("structure", [s * 3.5, 5.6, 0], [1, 0.8, 8.2]);
  }
  lattice(b, -6.5, 0, 3, 4, 6, 68, 4, 0.35);
  for (const y of [22, 44, 62]) b.beam("structure", [-5, y, 0], [-2.2, y, 0], 0.5);
  for (const [x, z] of [
    [-40, -40],
    [40, -40],
    [40, 40],
    [-40, 40],
  ]) {
    b.cylinder("structure", [x, 0.4, z], 0.7, 84, 12);
    b.cylinder("red", [x, 84.4, z], 0.9, 3, 12);
  }
  for (const [a, c] of [
    [
      [-40, 86, -40],
      [40, 86, 40],
    ],
    [
      [40, 86, -40],
      [-40, 86, 40],
    ],
  ] as [V3, V3][])
    b.beam("structure", a, c, 0.08);
  // Sound-suppression water tower (north-east corner, clear of the usual view).
  const [wx, wz] = [34, -28];
  for (const [dx, dz] of [
    [-4, -4],
    [4, -4],
    [4, 4],
    [-4, 4],
  ])
    b.beam("structure", [wx + dx, 0.4, wz + dz], [wx + dx * 0.6, 34, wz + dz * 0.6], 0.7);
  b.cylinder("tank", [wx, 34, wz], 5, 12, 24);
  b.lathe("tank", [[5, 46], ...ogive(5, 3, 46).slice(1)], { center: [wx, 0, wz] });
  return b.toGlb();
}

/** Propellant farm: vertical methane / oxygen / nitrogen tanks and two LOX spheres. */
export function tankFarm(): ArrayBuffer {
  const b = builder();
  b.box("concrete", [0, 0.2, 0], [70, 0.4, 55]);
  for (let i = 0; i < 4; i++) {
    for (const z of [-12, 0]) {
      const x = -24 + i * 9;
      b.cylinder("tank", [x, 0.4, z], 3.2, 26, 28);
      b.lathe("tank", [[3.2, 26.4], ...ogive(3.2, 1.6, 26.4).slice(1)], { center: [x, 0, z], segments: 28 });
      b.beam("steel", [x, 2, z + 3.2], [x, 2, 14], 0.5);
    }
  }
  for (const x of [14, 28]) {
    for (const [dx, dz] of [
      [-4, -4],
      [4, -4],
      [4, 4],
      [-4, 4],
    ])
      b.beam("structure", [x + dx, 0.4, 12 + dz], [x + dx * 0.6, 6, 12 + dz * 0.6], 0.6);
    b.sphere("frost", [x, 13, 12], 7.5, 28);
  }
  b.beam("steel", [-30, 2, 14], [34, 2, 14], 0.8);
  return b.toGlb();
}

/** Recovery landing zone: concrete disc with painted markings. */
export function landingZone(): ArrayBuffer {
  const b = builder();
  b.cylinder("concrete", [0, 0, 0], 42, 0.3, 64);
  b.lathe(
    "paintWhite",
    [
      [33, 0.32],
      [30, 0.32],
    ],
    { segments: 64 },
  );
  b.box("paintWhite", [0, 0.32, 0], [26, 0.02, 3]);
  b.box("paintWhite", [0, 0.32, 0], [3, 0.02, 26]);
  return b.toGlb();
}

// ------------------------------------------------------------------ Campus

function building(b: MeshBuilder, c: V3, size: V3, wall: string, doorFace: "x" | "z" = "z", doorW = 0.6, doorH = 0.85) {
  const [w, h, d] = size;
  b.box(wall, [c[0], c[1] + h / 2, c[2]], size);
  b.box("claddingGray", [c[0], c[1] + h + 0.5, c[2]], [w + 0.6, 1, d + 0.6]);
  if (doorFace === "z") b.box("door", [c[0], c[1] + (h * doorH) / 2, c[2] + d / 2 + 0.15], [w * doorW, h * doorH, 0.3]);
  else b.box("door", [c[0] + w / 2 + 0.15, c[1] + (h * doorH) / 2, c[2]], [0.3, h * doorH, d * doorW]);
}

/** Block-letter strokes on a unit cell (x right, y up). */
const GLYPHS: Record<string, [number, number, number, number][]> = {
  Z: [[0, 1, 1, 1], [1, 1, 0, 0], [0, 0, 1, 0]],
  E: [[0, 0, 0, 1], [0, 1, 1, 1], [0, 0.5, 0.8, 0.5], [0, 0, 1, 0]],
  N: [[0, 0, 0, 1], [0, 1, 1, 0], [1, 0, 1, 1]],
  I: [[0.5, 0, 0.5, 1]],
  T: [[0, 1, 1, 1], [0.5, 1, 0.5, 0]],
  H: [[0, 0, 0, 1], [1, 0, 1, 1], [0, 0.5, 1, 0.5]],
  X: [[0, 0, 1, 1], [0, 1, 1, 0]],
};

/**
 * Raised lettering on a +Z-facing wall. Text reads left→right along +X for a
 * viewer looking at the wall; `centre` is the middle of the text line.
 */
function lettering(b: MeshBuilder, text: string, centre: V3, height: number, mat: string) {
  const w = height * 0.68;
  const gap = height * 0.3;
  const stroke = height * 0.15;
  const adv = (ch: string) => (ch === " " ? w * 0.7 : ch === "I" ? stroke * 2 : w) + gap;
  const total = [...text].reduce((t, ch) => t + adv(ch), -gap);
  let x0 = centre[0] - total / 2;
  for (const ch of text) {
    const cw = ch === "I" ? stroke * 2 : w;
    for (const [ax, ay, bx, by] of GLYPHS[ch] ?? []) {
      const p = (u: number, v: number): V3 => [x0 + (cw === w ? u * w : stroke), centre[1] - height / 2 + v * height, centre[2]];
      b.beam(mat, p(ax, ay), p(bx, by), stroke);
    }
    x0 += adv(ch);
  }
}

/**
 * ZENITH X headquarters: long white office block (70 × 17 × 32 m, same
 * footprint as before) with dark glass window bands, a black accent stripe,
 * glass entrance under a cantilevered canopy, rooftop plant and raised
 * lettering on the +Z (front) facade. `base` is the ground-floor centre.
 */
function headquarters(b: MeshBuilder, base: V3) {
  const [cx, y0, cz] = base;
  const [W, H, D] = [70, 17, 32];
  const front = cz + D / 2;
  const back = cz - D / 2;
  b.box("paintWhite", [cx, y0 + H / 2, cz], [W, H, D]);
  b.box("paintWhite", [cx, y0 + H + 0.3, cz], [W + 0.6, 0.6, D + 0.6]); // parapet
  // Ribbon windows wrapping the building.
  for (const y of [3.6, 8.6]) {
    b.box("glass", [cx, y0 + y, front + 0.06], [W - 4, 2.6, 0.2]);
    b.box("glass", [cx, y0 + y, back - 0.06], [W - 4, 2.6, 0.2]);
    b.box("glass", [cx + W / 2 + 0.06, y0 + y, cz], [0.2, 2.6, D - 4]);
    b.box("glass", [cx - W / 2 - 0.06, y0 + y, cz], [0.2, 2.6, D - 4]);
  }
  // Black accent stripe under the roofline and the company name above the windows.
  b.box("black", [cx, y0 + H - 1.1, front + 0.07], [W + 0.2, 0.7, 0.2]);
  lettering(b, "ZENITH X", [cx, y0 + 12.4, front + 0.25], 3.4, "black");
  // Double-height glass entrance with a cantilevered canopy (above head height).
  b.box("glass", [cx, y0 + 3.6, front + 0.08], [14, 7.2, 0.25]);
  b.box("door", [cx, y0 + 1.4, front + 0.12], [4.4, 2.8, 0.2]);
  b.box("paintWhite", [cx, y0 + 7.7, front + 4], [18, 0.45, 8]);
  // Rooftop plant.
  for (const dx of [-20, -6, 8, 22]) b.box("claddingGray", [cx + dx, y0 + H + 1.6, cz - 4], [6, 2.6, 5]);
}

/** Production campus: two vehicle high bays, a mega bay, a hangar and HQ. */
export function campus(): ArrayBuffer {
  const b = builder();
  b.box("concrete", [0, 0.2, 0], [330, 0.4, 230]);
  building(b, [-100, 0.4, -40], [34, 84, 30], "cladding", "x", 0.55, 0.92);
  building(b, [-55, 0.4, -40], [34, 84, 30], "cladding", "x", 0.55, 0.92);
  b.box("accent", [-100 + 17.4, 70, -40], [0.3, 4, 30]);
  b.box("accent", [-55 + 17.4, 70, -40], [0.3, 4, 30]);
  building(b, [10, 0.4, -50], [62, 96, 46], "cladding", "x", 0.6, 0.93);
  b.box("accent", [10 + 31.4, 82, -50], [0.3, 6, 46]);
  // Hangar with low-pitched roof.
  b.box("claddingGray", [-60, 11.4, 55], [80, 22, 45]);
  b.beam("claddingGray", [-100, 22.4, 55], [-20, 22.4, 55], 6);
  b.box("door", [-60, 9, 77.7], [60, 17, 0.4]);
  headquarters(b, [70, 0.4, 60]);
  // Parking lot markings.
  b.box("concreteDark", [130, 0.43, 60], [50, 0.05, 40]);
  for (let i = 0; i < 9; i++) b.box("paintWhite", [110 + i * 5, 0.47, 60], [0.15, 0.02, 34]);
  return b.toGlb();
}

/** Upper stage on a stand outside the high bays, awaiting rollout. */
export function shipOnStand(): ArrayBuffer {
  const b = builder();
  for (let k = 0; k < 4; k++) {
    const a = (k / 4) * 2 * Math.PI + Math.PI / 4;
    b.box("structure", [5 * Math.sin(a), 3, 5 * Math.cos(a)], [1.4, 6, 1.4], a);
  }
  upperStage(b, 6);
  return b.toGlb();
}
