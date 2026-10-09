// Procedural high-detail rocket, fairing and payload models for the Rocket
// Builder. Original designs (stainless hull with hexagonal heat-shield tiles);
// no third-party assets, names or logos. Geometry is in metres, +Y up, in the
// physical layout frame; the scene draws it at VISUAL_SCALE (display only —
// mass, drag and flight come from the physics core with the catalog sizes).

import * as THREE from "three";

import type { LayoutPart } from "./assembly";

export const VISUAL_SCALE = 2.5;

const PROPELLANT_BAND: Record<string, number> = { kerolox: 0x3b82f6, methalox: 0x22c55e, hydrolox: 0xf97316, solid: 0xe5e7eb };

// ------------------------------------------------------------------ textures

function makeCanvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return [c, c.getContext("2d")!];
}

function canvasTexture(c: HTMLCanvasElement, srgb: boolean): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  t.wrapS = THREE.RepeatWrapping;
  t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

/** Seeded PRNG so textures look the same on every load. */
function rng(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
}

interface HullTextures {
  color: THREE.CanvasTexture;
  orm: THREE.CanvasTexture; // G = roughness, B = metalness (three.js convention)
  bump: THREE.CanvasTexture;
  /** Physical length (in circumferences) covered by one texture repeat along v. */
  aspect: number;
}

let hullCache: HullTextures | null = null;

/** Stainless hull: one half covered with hexagonal heat-shield tiles. u spans the circumference. */
function hullTextures(): HullTextures {
  if (hullCache) return hullCache;
  const W = 1024;
  const cols = 48; // tile columns around the full circumference (tiles on half)
  const s = W / (1.5 * cols); // hex circumradius (flat-top)
  const rowH = Math.sqrt(3) * s;
  const rows = 42;
  const H = Math.round(rows * rowH);
  const [cc, c] = makeCanvas(W, H);
  const [oc, o] = makeCanvas(W, H);
  const [bc, b] = makeCanvas(W, H);
  const rand = rng(7);

  // Brushed stainless base.
  c.fillStyle = "#b8bdc3";
  c.fillRect(0, 0, W, H);
  for (let i = 0; i < 2600; i++) {
    const x = rand() * W;
    const l = 20 + rand() * 140;
    const y = rand() * H;
    const v = 170 + Math.floor(rand() * 60);
    c.strokeStyle = `rgba(${v},${v + 3},${v + 8},${0.12 + rand() * 0.18})`;
    c.lineWidth = 0.6 + rand() * 0.8;
    c.beginPath();
    c.moveTo(x, y);
    c.lineTo(x + (rand() - 0.5) * 2, y + l);
    c.stroke();
  }
  o.fillStyle = "rgb(0,80,255)";
  o.fillRect(0, 0, W, H);
  for (let i = 0; i < 1800; i++) {
    const v = 60 + Math.floor(rand() * 50);
    o.fillStyle = `rgb(0,${v},255)`;
    o.fillRect(rand() * W, rand() * H, 1 + rand() * 2, 10 + rand() * 60);
  }
  b.fillStyle = "#c8c8c8";
  b.fillRect(0, 0, W, H);
  // Ring weld seams (three barrel sections per repeat).
  for (let k = 0; k < 3; k++) {
    const y = Math.round((k * H) / 3) + 2;
    c.fillStyle = "rgba(90,95,102,0.75)";
    c.fillRect(0, y, W, 3);
    c.fillStyle = "rgba(235,238,242,0.5)";
    c.fillRect(0, y + 3, W, 1);
    b.fillStyle = "#8a8a8a";
    b.fillRect(0, y, W, 3);
  }

  // Hexagonal tiles on the windward half (u < 0.5).
  const hex = (ctx: CanvasRenderingContext2D, x: number, y: number, r: number) => {
    ctx.beginPath();
    for (let k = 0; k < 6; k++) {
      const a = (Math.PI / 3) * k;
      const px = x + r * Math.cos(a);
      const py = y + r * Math.sin(a);
      if (k === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    }
    ctx.closePath();
  };
  for (let col = 0; col < cols / 2; col++) {
    const x = s + col * 1.5 * s;
    for (let row = -1; row <= rows; row++) {
      const y = row * rowH + (col % 2 ? rowH / 2 : 0);
      for (const yy of [y, y + H, y - H]) {
        if (yy < -rowH || yy > H + rowH) continue;
        // gap (felt) outline
        hex(c, x, yy, s);
        c.fillStyle = "#2c2d30";
        c.fill();
        hex(o, x, yy, s);
        o.fillStyle = "rgb(0,230,0)";
        o.fill();
        hex(b, x, yy, s);
        b.fillStyle = "#202020";
        b.fill();
        // tile face
        const tone = 22 + Math.floor(rand() * 14);
        hex(c, x, yy, s - 1.4);
        c.fillStyle = `rgb(${tone},${tone + 1},${tone + 3})`;
        c.fill();
        hex(o, x, yy, s - 1.4);
        o.fillStyle = `rgb(0,${200 + Math.floor(rand() * 30)},0)`;
        o.fill();
        hex(b, x, yy, s - 1.4);
        b.fillStyle = "#e0e0e0";
        b.fill();
      }
    }
  }
  hullCache = { color: canvasTexture(cc, true), orm: canvasTexture(oc, false), bump: canvasTexture(bc, false), aspect: H / W };
  return hullCache;
}

let stripeCache: THREE.CanvasTexture | null = null;
/** Regenerative-cooling tube ribs for nozzle bells (bump map). */
function tubeRibs(): THREE.CanvasTexture {
  if (stripeCache) return stripeCache;
  const [cv, c] = makeCanvas(512, 8);
  for (let x = 0; x < 512; x++) {
    const v = Math.round(128 + 127 * Math.cos((x / 512) * Math.PI * 2 * 96));
    c.fillStyle = `rgb(${v},${v},${v})`;
    c.fillRect(x, 0, 1, 8);
  }
  stripeCache = canvasTexture(cv, false);
  return stripeCache;
}

let weaveCache: THREE.CanvasTexture | null = null;
function carbonWeave(): THREE.CanvasTexture {
  if (weaveCache) return weaveCache;
  const [cv, c] = makeCanvas(256, 256);
  const n = 16;
  const sz = 256 / n;
  for (let i = 0; i < n; i++)
    for (let j = 0; j < n; j++) {
      const horiz = (i + j) % 2 === 0;
      const g = c.createLinearGradient(i * sz, j * sz, horiz ? i * sz : (i + 1) * sz, horiz ? (j + 1) * sz : j * sz);
      g.addColorStop(0, "#1b1d21");
      g.addColorStop(0.5, "#3a3e45");
      g.addColorStop(1, "#1b1d21");
      c.fillStyle = g;
      c.fillRect(i * sz, j * sz, sz, sz);
    }
  weaveCache = canvasTexture(cv, true);
  weaveCache.repeat.set(6, 3);
  return weaveCache;
}

let foilCache: THREE.CanvasTexture | null = null;
/** Crinkled gold multi-layer insulation. */
function goldFoil(): THREE.CanvasTexture {
  if (foilCache) return foilCache;
  const [cv, c] = makeCanvas(512, 512);
  const rand = rng(21);
  c.fillStyle = "#c9972f";
  c.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 900; i++) {
    const x = rand() * 512;
    const y = rand() * 512;
    const a = rand() * Math.PI;
    const l = 10 + rand() * 50;
    const light = rand() > 0.5;
    c.strokeStyle = light ? `rgba(255,226,140,${0.25 + rand() * 0.4})` : `rgba(110,70,10,${0.2 + rand() * 0.35})`;
    c.lineWidth = 1 + rand() * 3;
    c.beginPath();
    c.moveTo(x, y);
    c.lineTo(x + Math.cos(a) * l, y + Math.sin(a) * l);
    c.stroke();
  }
  foilCache = canvasTexture(cv, true);
  return foilCache;
}

let cellCache: THREE.CanvasTexture | null = null;
function solarCells(): THREE.CanvasTexture {
  if (cellCache) return cellCache;
  const [cv, c] = makeCanvas(512, 512);
  c.fillStyle = "#c7ccd3";
  c.fillRect(0, 0, 512, 512);
  const nx = 8;
  const ny = 10;
  const w = 512 / nx;
  const h = 512 / ny;
  for (let i = 0; i < nx; i++)
    for (let j = 0; j < ny; j++) {
      const x = i * w + 2;
      const y = j * h + 2;
      const g = c.createLinearGradient(x, y, x + w, y + h);
      g.addColorStop(0, "#14234f");
      g.addColorStop(1, "#0b1533");
      c.fillStyle = g;
      c.fillRect(x, y, w - 4, h - 4);
      c.strokeStyle = "rgba(160,175,200,0.35)";
      c.lineWidth = 1;
      for (let k = 1; k < 4; k++) {
        c.beginPath();
        c.moveTo(x, y + (k * (h - 4)) / 4);
        c.lineTo(x + w - 4, y + (k * (h - 4)) / 4);
        c.stroke();
      }
    }
  cellCache = canvasTexture(cv, true);
  return cellCache;
}

// ------------------------------------------------------------------ environment maps

function gradientEnv(renderer: THREE.WebGLRenderer, stops: [number, string][]): THREE.Texture {
  const [cv, c] = makeCanvas(256, 128);
  const g = c.createLinearGradient(0, 0, 0, 128);
  for (const [o, col] of stops) g.addColorStop(o, col);
  c.fillStyle = g;
  c.fillRect(0, 0, 256, 128);
  const t = new THREE.CanvasTexture(cv);
  t.mapping = THREE.EquirectangularReflectionMapping;
  t.colorSpace = THREE.SRGBColorSpace;
  const pmrem = new THREE.PMREMGenerator(renderer);
  const env = pmrem.fromEquirectangular(t).texture;
  pmrem.dispose();
  t.dispose();
  return env;
}

export interface EnvMaps {
  air: THREE.Texture;
  space: THREE.Texture;
}

/** Reflection environments for the metallic hull: sky over ground, and black space over the Earth. */
export function makeEnvMaps(renderer: THREE.WebGLRenderer): EnvMaps {
  return {
    air: gradientEnv(renderer, [
      [0, "#5d8fd6"],
      [0.42, "#cfe2f5"],
      [0.5, "#f2f4f2"],
      [0.56, "#7a7a66"],
      [1, "#3b3d33"],
    ]),
    space: gradientEnv(renderer, [
      [0, "#000000"],
      [0.48, "#05070c"],
      [0.52, "#6fa6e8"],
      [0.62, "#1d4f8f"],
      [1, "#0c2547"],
    ]),
  };
}

// ------------------------------------------------------------------ materials

function stainless(L: number, r: number, env: THREE.Texture | null, tiles = true): THREE.MeshPhysicalMaterial {
  const h = hullTextures();
  const rep = L / (2 * Math.PI * r * h.aspect);
  const tex = (t: THREE.CanvasTexture) => {
    const c = t.clone();
    c.repeat.set(1, rep);
    c.needsUpdate = true;
    return c;
  };
  const m = new THREE.MeshPhysicalMaterial({
    color: 0xffffff,
    map: tiles ? tex(h.color) : null,
    roughnessMap: tiles ? tex(h.orm) : null,
    metalnessMap: tiles ? tex(h.orm) : null,
    bumpMap: tiles ? tex(h.bump) : null,
    bumpScale: 0.6,
    metalness: 1,
    roughness: 1,
    clearcoat: 0.25,
    clearcoatRoughness: 0.35,
    envMap: env,
    envMapIntensity: 1.1,
  });
  if (!tiles) {
    m.color.set(0xc3c8ce);
    m.roughness = 0.3;
  }
  return m;
}

const darkMetal = (env: THREE.Texture | null) => new THREE.MeshStandardMaterial({ color: 0x2b2e33, roughness: 0.5, metalness: 0.7, envMap: env });
const composite = (env: THREE.Texture | null) =>
  new THREE.MeshPhysicalMaterial({ color: 0xf1f2f4, roughness: 0.42, metalness: 0, clearcoat: 0.6, clearcoatRoughness: 0.25, envMap: env, envMapIntensity: 0.8 });

// ------------------------------------------------------------------ parts

export interface PartModel {
  /** Meshes that belong to the catalog part (highlighted in the builder). */
  meshes: THREE.Mesh[];
  /** Objects to add to the stage group. */
  objects: THREE.Object3D[];
  /** Nozzle interior materials that glow while the engine fires. */
  glow: THREE.MeshStandardMaterial[];
  /** Fairing halves (payload and nose parts): [+X half meshes, −X half meshes]. */
  halves?: [THREE.Mesh[], THREE.Mesh[]];
}

function shadow<T extends THREE.Object3D>(o: T): T {
  o.traverse((c) => {
    if ((c as THREE.Mesh).isMesh) c.castShadow = true;
  });
  return o;
}

function bellProfile(rt: number, re: number, len: number): THREE.Vector2[] {
  const pts: THREE.Vector2[] = [];
  const n = 28;
  for (let i = 0; i <= n; i++) {
    const t = i / n; // 0 at exit (bottom), 1 at throat (top)
    const radius = rt + (re - rt) * Math.pow(1 - t, 0.55);
    pts.push(new THREE.Vector2(radius, t * len));
  }
  return pts;
}

function engineModel(p: LayoutPart, env: THREE.Texture | null): PartModel {
  const r = p.radius;
  const L = p.length;
  const meshes: THREE.Mesh[] = [];
  const objects: THREE.Object3D[] = [];
  const glow: THREE.MeshStandardMaterial[] = [];
  const bellLen = L * 0.55;
  const rt = r * 0.2;
  const re = r * 0.72;

  // Aft skirt (open at the bottom) with its heat shield.
  const skirt = new THREE.Mesh(new THREE.CylinderGeometry(r, r, L * 0.45, 48, 1, true), stainless(L * 0.45, r, env));
  skirt.material.side = THREE.DoubleSide;
  skirt.position.y = p.y0 + bellLen + L * 0.225;
  meshes.push(skirt);
  const shieldGeo = new THREE.RingGeometry(rt * 1.9, r, 48, 1);
  shieldGeo.rotateX(Math.PI / 2);
  const shield = new THREE.Mesh(shieldGeo, new THREE.MeshStandardMaterial({ color: 0x1d1e21, roughness: 0.9, metalness: 0.1, side: THREE.DoubleSide }));
  shield.position.y = p.y0 + bellLen + 0.002;
  meshes.push(shield);

  // Bell: ribbed outer wall and a sooty inner wall that glows while firing.
  const prof = bellProfile(rt, re, bellLen);
  const ribs = tubeRibs().clone();
  ribs.needsUpdate = true;
  const outer = new THREE.Mesh(
    new THREE.LatheGeometry(prof, 64),
    new THREE.MeshStandardMaterial({ color: 0x7a6250, roughness: 0.32, metalness: 0.95, bumpMap: ribs, bumpScale: 1.2, envMap: env }),
  );
  outer.position.y = p.y0;
  meshes.push(outer);
  const innerMat = new THREE.MeshStandardMaterial({ color: 0x24201d, roughness: 0.8, metalness: 0.3, side: THREE.BackSide, emissive: 0xff6a1a, emissiveIntensity: 0 });
  const inner = new THREE.Mesh(new THREE.LatheGeometry(prof.map((v) => new THREE.Vector2(v.x * 0.985, v.y)), 48), innerMat);
  inner.position.y = p.y0;
  objects.push(inner);
  glow.push(innerMat);
  const lip = new THREE.Mesh(new THREE.TorusGeometry(re, re * 0.025, 8, 64), new THREE.MeshStandardMaterial({ color: 0x9a8370, roughness: 0.3, metalness: 1, envMap: env }));
  lip.rotation.x = Math.PI / 2;
  lip.position.y = p.y0;
  objects.push(lip);

  // Combustion chamber, turbopump and feed lines visible through the shield opening.
  const chamberMat = new THREE.MeshStandardMaterial({ color: 0x8d7a68, roughness: 0.35, metalness: 0.95, envMap: env });
  const chamber = new THREE.Mesh(new THREE.CylinderGeometry(rt * 1.45, rt, L * 0.12, 32), chamberMat);
  chamber.position.y = p.y0 + bellLen + L * 0.06;
  objects.push(chamber);
  const pumpMat = new THREE.MeshStandardMaterial({ color: 0x5b6068, roughness: 0.4, metalness: 0.9, envMap: env });
  const pump = new THREE.Mesh(new THREE.CylinderGeometry(rt * 0.55, rt * 0.55, L * 0.16, 20), pumpMat);
  pump.position.set(rt * 1.9, p.y0 + bellLen + L * 0.12, 0);
  objects.push(pump);
  const curve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(rt * 1.9, p.y0 + bellLen + L * 0.05, 0),
    new THREE.Vector3(rt * 1.6, p.y0 + bellLen + L * 0.01, rt * 0.6),
    new THREE.Vector3(rt * 1.1, p.y0 + bellLen + L * 0.02, rt * 0.9),
  ]);
  objects.push(new THREE.Mesh(new THREE.TubeGeometry(curve, 16, rt * 0.16, 8), pumpMat));
  const gimbal = new THREE.Mesh(new THREE.BoxGeometry(rt * 1.2, L * 0.05, rt * 1.2), darkMetal(env));
  gimbal.position.y = p.y0 + bellLen + L * 0.14;
  objects.push(gimbal);

  objects.push(...meshes);
  return { meshes, objects: objects.map(shadow), glow };
}

function solidModel(p: LayoutPart, env: THREE.Texture | null): PartModel {
  const r = p.radius;
  const L = p.length;
  const meshes: THREE.Mesh[] = [];
  const casing = new THREE.Mesh(new THREE.CylinderGeometry(r, r, L * 0.85, 48), composite(env));
  casing.position.y = p.y0 + L * 0.575;
  meshes.push(casing);
  for (let k = 0; k < 4; k++) {
    const band = new THREE.Mesh(new THREE.CylinderGeometry(r * 1.006, r * 1.006, L * 0.025, 48), darkMetal(env));
    band.position.y = p.y0 + L * (0.2 + k * 0.2);
    meshes.push(band);
  }
  const nozzle = new THREE.Mesh(
    new THREE.LatheGeometry(bellProfile(r * 0.22, r * 0.58, L * 0.15), 48),
    new THREE.MeshStandardMaterial({ color: 0x3a3532, roughness: 0.6, metalness: 0.5, side: THREE.DoubleSide, envMap: env }),
  );
  nozzle.position.y = p.y0;
  meshes.push(nozzle);
  const innerMat = new THREE.MeshStandardMaterial({ color: 0x1b1816, roughness: 0.9, side: THREE.BackSide, emissive: 0xff7a2a, emissiveIntensity: 0 });
  const inner = new THREE.Mesh(new THREE.LatheGeometry(bellProfile(r * 0.215, r * 0.57, L * 0.15), 32), innerMat);
  inner.position.y = p.y0;
  return { meshes, objects: [...meshes, inner].map(shadow), glow: [innerMat] };
}

function tankModel(p: LayoutPart, env: THREE.Texture | null): PartModel {
  const r = p.radius;
  const L = p.length;
  const meshes: THREE.Mesh[] = [];
  const hull = new THREE.Mesh(new THREE.CylinderGeometry(r, r, L, 64, 1), stainless(L, r, env));
  hull.position.y = p.y0 + L / 2;
  meshes.push(hull);
  for (const y of [p.y0 + 0.015, p.y0 + L - 0.015]) {
    const ring = new THREE.Mesh(new THREE.CylinderGeometry(r * 1.004, r * 1.004, 0.03, 64, 1, true), stainless(0.03, r, env, false));
    ring.material.color.set(0x8e949b);
    ring.position.y = y;
    meshes.push(ring);
  }
  // Propellant identification band and the cable raceway on the leeward side.
  const band = new THREE.Mesh(
    new THREE.CylinderGeometry(r * 1.003, r * 1.003, 0.025, 64, 1, true, Math.PI * 1.05, Math.PI * 0.9),
    new THREE.MeshStandardMaterial({ color: PROPELLANT_BAND[p.propellant ?? "kerolox"], roughness: 0.5, side: THREE.DoubleSide }),
  );
  band.position.y = p.y0 + L - 0.07;
  meshes.push(band);
  const raceway = new THREE.Mesh(new THREE.BoxGeometry(0.03, L * 0.96, 0.05), stainless(L, r, env, false));
  raceway.position.set(-r - 0.012, p.y0 + L / 2, 0);
  meshes.push(raceway);
  return { meshes, objects: meshes.map(shadow), glow: [] };
}

function structureModel(p: LayoutPart, env: THREE.Texture | null): PartModel {
  const r = p.radius;
  const L = p.length;
  const meshes: THREE.Mesh[] = [];
  const weave = carbonWeave().clone();
  weave.needsUpdate = true;
  const body = new THREE.Mesh(
    new THREE.CylinderGeometry(r, r, L, 48),
    new THREE.MeshPhysicalMaterial({ color: 0xffffff, map: weave, roughness: 0.45, metalness: 0.2, clearcoat: 0.8, clearcoatRoughness: 0.2, envMap: env }),
  );
  body.position.y = p.y0 + L / 2;
  meshes.push(body);
  // Attitude-control (RCS) thruster pods and vent ports.
  const podMat = darkMetal(env);
  for (let k = 0; k < 4; k++) {
    const a = (k * Math.PI) / 2 + Math.PI / 4;
    const pod = new THREE.Mesh(new THREE.BoxGeometry(0.06, L * 0.45, 0.07), podMat);
    pod.position.set(Math.sin(a) * (r + 0.02), p.y0 + L / 2, Math.cos(a) * (r + 0.02));
    pod.rotation.y = a;
    meshes.push(pod);
    const noz = new THREE.Mesh(new THREE.ConeGeometry(0.012, 0.03, 10, 1, true), podMat);
    noz.rotation.z = Math.PI / 2;
    noz.position.copy(pod.position).add(new THREE.Vector3(Math.cos(a) * 0.04, 0, -Math.sin(a) * 0.04));
    meshes.push(noz);
  }
  return { meshes, objects: meshes.map(shadow), glow: [] };
}

function finsModel(p: LayoutPart, env: THREE.Texture | null): PartModel {
  const r = p.radius;
  const span = p.fins === "large" ? 0.55 : 0.3;
  const shape = new THREE.Shape();
  shape.moveTo(0, 0);
  shape.lineTo(span, p.length * 0.08);
  shape.lineTo(span, p.length * 0.42);
  shape.lineTo(0, p.length);
  shape.lineTo(0, 0);
  const geo = new THREE.ExtrudeGeometry(shape, { depth: 0.028, bevelEnabled: true, bevelThickness: 0.008, bevelSize: 0.008, bevelSegments: 2 });
  const meshes: THREE.Mesh[] = [];
  const objects: THREE.Object3D[] = [];
  for (let i = 0; i < 4; i++) {
    const fin = new THREE.Mesh(geo, stainless(p.length, r, env, false));
    fin.position.set(r - 0.01, p.y0, -0.014);
    fin.castShadow = true;
    const pivot = new THREE.Group();
    pivot.add(fin);
    pivot.rotation.y = (i * Math.PI) / 2 + Math.PI / 4;
    meshes.push(fin);
    objects.push(pivot);
  }
  return { meshes, objects, glow: [] };
}

/** One part of the fairing (payload barrel or nose), split into two clamshell halves. */
function fairingModel(p: LayoutPart, env: THREE.Texture | null): PartModel {
  const r = p.radius;
  let pts: THREE.Vector2[];
  if (p.kind === "payload") pts = [new THREE.Vector2(r, 0), new THREE.Vector2(r, p.length)];
  else {
    pts = [];
    const n = 32;
    for (let i = 0; i <= n; i++) {
      const h = (p.length * i) / n;
      let rr: number;
      if (p.shape === "cone") rr = r * (1 - h / p.length);
      else if (p.shape === "blunt") rr = r * Math.sqrt(Math.max(0, 1 - (h / p.length) ** 2));
      else {
        const rho = (r * r + p.length * p.length) / (2 * r);
        rr = Math.sqrt(Math.max(0, rho * rho - h * h)) + r - rho;
      }
      pts.push(new THREE.Vector2(Math.max(0.0005, i === n ? 0.0005 : rr), h));
    }
  }
  const gap = 0.004;
  const half = (start: number) => {
    const m = new THREE.Mesh(new THREE.LatheGeometry(pts, 32, start + gap, Math.PI - 2 * gap), composite(env));
    m.material.side = THREE.DoubleSide;
    m.position.y = p.y0;
    m.castShadow = true;
    return m;
  };
  const a = half(0);
  const b = half(Math.PI);
  const extra: THREE.Mesh[] = [];
  if (p.kind === "payload") {
    // Separation rail along each seam and a thin base ring.
    for (const [x, side] of [
      [0, a],
      [Math.PI, b],
    ] as const) {
      const rail = new THREE.Mesh(new THREE.BoxGeometry(0.012, p.length, 0.02), darkMetal(env));
      rail.position.set(0, p.y0 + p.length / 2, Math.cos(x) * (r + 0.004));
      rail.userData.half = side;
      extra.push(rail);
    }
  }
  return { meshes: [a, b], objects: [], glow: [], halves: [[a, ...extra.filter((e) => e.userData.half === a)], [b, ...extra.filter((e) => e.userData.half === b)]] };
}

export function buildPart(p: LayoutPart, env: THREE.Texture | null): PartModel {
  switch (p.kind) {
    case "engine":
      return engineModel(p, env);
    case "solid":
      return solidModel(p, env);
    case "tank":
      return tankModel(p, env);
    case "structure":
      return structureModel(p, env);
    case "fins":
      return finsModel(p, env);
    case "payload":
    case "nose":
      return fairingModel(p, env);
  }
}

// ------------------------------------------------------------------ payloads

export interface PayloadModel {
  group: THREE.Group;
  /** Solar-wing hinge chains: folded angle → 0 when deployed. */
  hinges: { obj: THREE.Object3D; folded: number }[];
  label: string;
}

function satellite(env: THREE.Texture | null): PayloadModel {
  const g = new THREE.Group();
  const foil = goldFoil();
  const mli = new THREE.MeshStandardMaterial({ color: 0xffffff, map: foil, bumpMap: foil, bumpScale: 1.5, roughness: 0.38, metalness: 0.55, envMap: env, envMapIntensity: 0.9 });
  const white = new THREE.MeshStandardMaterial({ color: 0xe9ecef, roughness: 0.35, metalness: 0.1, envMap: env });
  const metal = darkMetal(env);

  const adapter = new THREE.Mesh(new THREE.CylinderGeometry(0.12, 0.16, 0.06, 32), metal);
  adapter.position.y = 0.03;
  g.add(adapter);
  const bus = new THREE.Mesh(new THREE.BoxGeometry(0.3, 0.4, 0.3), mli);
  bus.position.y = 0.26;
  g.add(bus);
  const deck = new THREE.Mesh(new THREE.BoxGeometry(0.31, 0.015, 0.31), white);
  deck.position.y = 0.4675;
  g.add(deck);
  const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.012, 0.012, 0.08, 10), metal);
  mast.position.set(0.04, 0.515, 0.02);
  g.add(mast);
  const dishPts: THREE.Vector2[] = [];
  for (let i = 0; i <= 12; i++) {
    const x = (0.11 * i) / 12;
    dishPts.push(new THREE.Vector2(x, (x * x) / 0.3));
  }
  const dish = new THREE.Mesh(new THREE.LatheGeometry(dishPts, 32), new THREE.MeshStandardMaterial({ color: 0xf3f4f6, roughness: 0.4, side: THREE.DoubleSide, envMap: env }));
  dish.position.set(0.04, 0.555, 0.02);
  g.add(dish);
  const feed = new THREE.Mesh(new THREE.CylinderGeometry(0.006, 0.006, 0.045, 8), metal);
  feed.position.set(0.04, 0.58, 0.02);
  g.add(feed);
  for (const [x, z] of [
    [-0.1, -0.1],
    [-0.1, 0.06],
  ]) {
    const tracker = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.024, 0.05, 16), new THREE.MeshStandardMaterial({ color: 0x111317, roughness: 0.6 }));
    tracker.position.set(x, 0.5, z);
    g.add(tracker);
  }
  for (const [x, z] of [
    [-0.12, -0.12],
    [0.12, -0.12],
    [0.12, 0.12],
    [-0.12, 0.12],
  ]) {
    const thr = new THREE.Mesh(new THREE.ConeGeometry(0.012, 0.025, 10, 1, true), metal);
    thr.position.set(x, 0.07, z);
    thr.rotation.x = Math.PI;
    g.add(thr);
  }

  // Two solar wings, three panels each, accordion-folded against the bus sides.
  const cells = solarCells();
  const panelMat = new THREE.MeshStandardMaterial({ color: 0xffffff, map: cells, roughness: 0.25, metalness: 0.6, envMap: env });
  const backMat = new THREE.MeshStandardMaterial({ color: 0x9aa0a8, roughness: 0.6, metalness: 0.3 });
  const hinges: PayloadModel["hinges"] = [];
  const a = 0.32;
  const t = 0.006;
  for (const side of [1, -1]) {
    const wing = new THREE.Group();
    wing.position.set(0, 0.09, 0);
    wing.rotation.y = side > 0 ? 0 : Math.PI;
    g.add(wing);
    let parent: THREE.Object3D = wing;
    let x0 = 0.152;
    for (let i = 0; i < 3; i++) {
      const hinge = new THREE.Group();
      hinge.position.set(x0, i === 0 ? 0 : i % 2 ? t * 1.2 : -t * 1.2, 0);
      parent.add(hinge);
      const panel = new THREE.Mesh(new THREE.BoxGeometry(a, t, 0.26), [backMat, backMat, panelMat, backMat, backMat, backMat]);
      panel.position.x = a / 2;
      hinge.add(panel);
      hinges.push({ obj: hinge, folded: i === 0 ? Math.PI / 2 : i % 2 ? -Math.PI : Math.PI });
      parent = hinge;
      x0 = a;
    }
  }
  g.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) o.castShadow = true;
  });
  return { group: g, hinges, label: "Small satellite" };
}

function cargoPod(env: THREE.Texture | null, length: number, r: number): PayloadModel {
  const g = new THREE.Group();
  const h = length * 0.85;
  const body = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.8, r * 0.8, h, 40), new THREE.MeshPhysicalMaterial({ color: 0xeceef1, roughness: 0.35, clearcoat: 0.5, envMap: env }));
  body.position.y = 0.04 + h / 2;
  g.add(body);
  for (let k = 0; k < 3; k++) {
    const band = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.81, r * 0.81, 0.025, 40), darkMetal(env));
    band.position.y = 0.04 + (h * (k + 0.5)) / 3;
    g.add(band);
  }
  const hatch = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.35, r * 0.35, 0.03, 32), darkMetal(env));
  hatch.position.y = 0.04 + h + 0.015;
  g.add(hatch);
  const adapter = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.5, r * 0.6, 0.04, 32), darkMetal(env));
  adapter.position.y = 0.02;
  g.add(adapter);
  return { group: g, hinges: [], label: "Cargo module" };
}

function ballast(env: THREE.Texture | null, length: number, r: number): PayloadModel {
  const g = new THREE.Group();
  const h = length * 0.8;
  const block = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.7, r * 0.7, h, 8), new THREE.MeshStandardMaterial({ color: 0x6b7280, roughness: 0.45, metalness: 0.85, envMap: env }));
  block.position.y = 0.03 + h / 2;
  g.add(block);
  const adapter = new THREE.Mesh(new THREE.CylinderGeometry(r * 0.45, r * 0.55, 0.03, 24), darkMetal(env));
  adapter.position.y = 0.015;
  g.add(adapter);
  return { group: g, hinges: [], label: "Test mass" };
}

export function buildPayload(payloadName: string, length: number, r: number, env: THREE.Texture | null): PayloadModel {
  const m = /satellite/i.test(payloadName) ? satellite(env) : /cargo/i.test(payloadName) ? cargoPod(env, length, r) : ballast(env, length, r);
  for (const h of m.hinges) h.obj.rotation.z = h.folded;
  m.group.traverse((o) => {
    if ((o as THREE.Mesh).isMesh) o.castShadow = true;
  });
  return m;
}
