// Minimal procedural glTF 2.0 (GLB) builder: lathe surfaces, boxes and beams
// with PBR materials. Units are metres, +Y is up (glTF convention; CesiumJS
// converts to its Z-up frame when the model is placed).

export type V3 = [number, number, number];

export interface Material {
  color: [number, number, number, number?];
  metallic: number;
  roughness: number;
  emissive?: V3;
  doubleSided?: boolean;
}

interface Primitive {
  pos: number[];
  nrm: number[];
  idx: number[];
}

const add = (a: V3, b: V3): V3 => [a[0] + b[0], a[1] + b[1], a[2] + b[2]];
const sub = (a: V3, b: V3): V3 => [a[0] - b[0], a[1] - b[1], a[2] - b[2]];
const mul = (a: V3, s: number): V3 => [a[0] * s, a[1] * s, a[2] * s];
const cross = (a: V3, b: V3): V3 => [a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0]];
const len = (a: V3) => Math.hypot(a[0], a[1], a[2]);
const unit = (a: V3): V3 => mul(a, 1 / len(a));

export interface LatheOptions {
  center?: V3;
  segments?: number;
  /** Start angle [rad] and sweep; a full revolution by default. */
  thetaStart?: number;
  thetaLength?: number;
}

export class MeshBuilder {
  private prims = new Map<string, Primitive>();

  constructor(private materials: Record<string, Material>) {}

  private prim(mat: string): Primitive {
    if (!this.materials[mat]) throw new Error(`unknown material ${mat}`);
    let p = this.prims.get(mat);
    if (!p) {
      p = { pos: [], nrm: [], idx: [] };
      this.prims.set(mat, p);
    }
    return p;
  }

  /**
   * Surface of revolution about the local Y axis. `profile` is a list of
   * (radius, height) points traversed bottom → top with the solid on the
   * left; repeat a point to make a sharp crease.
   */
  lathe(mat: string, profile: [number, number][], o: LatheOptions = {}): this {
    const c = o.center ?? [0, 0, 0];
    const seg = o.segments ?? 48;
    const t0 = o.thetaStart ?? 0;
    const tl = o.thetaLength ?? Math.PI * 2;
    const p = this.prim(mat);
    const base = p.pos.length / 3;
    const n = profile.length;

    // Per-profile-point normals in the (radial, y) plane.
    const segN = (i: number): [number, number] | null => {
      const dr = profile[i + 1][0] - profile[i][0];
      const dy = profile[i + 1][1] - profile[i][1];
      const l = Math.hypot(dr, dy);
      return l < 1e-9 ? null : [dy / l, -dr / l];
    };
    const normals: [number, number][] = profile.map((_, i) => {
      const before = i > 0 ? segN(i - 1) : null;
      const after = i < n - 1 ? segN(i) : null;
      const dupPrev = i > 0 && !before;
      const dupNext = i < n - 1 && !after;
      let a: [number, number] = [0, 0];
      if (before && !dupNext) a = [a[0] + before[0], a[1] + before[1]];
      if (after && !dupPrev) a = [a[0] + after[0], a[1] + after[1]];
      if (dupNext && before) a = before;
      if (dupPrev && after) a = after;
      const l = Math.hypot(a[0], a[1]) || 1;
      return [a[0] / l, a[1] / l];
    });

    for (let i = 0; i < n; i++) {
      for (let j = 0; j <= seg; j++) {
        const th = t0 + (tl * j) / seg;
        const s = Math.sin(th);
        const co = Math.cos(th);
        const [r, y] = profile[i];
        p.pos.push(c[0] + r * s, c[1] + y, c[2] + r * co);
        const [nr, ny] = normals[i];
        p.nrm.push(nr * s, ny, nr * co);
      }
    }
    const row = seg + 1;
    for (let i = 0; i < n - 1; i++) {
      if (!segN(i)) continue;
      for (let j = 0; j < seg; j++) {
        const a = base + i * row + j;
        const b = a + 1;
        const cc = a + row;
        const d = cc + 1;
        p.idx.push(a, b, cc, b, d, cc);
      }
    }
    return this;
  }

  cylinder(mat: string, base: V3, radius: number, height: number, segments = 32): this {
    return this.lathe(
      mat,
      [
        [0, 0],
        [radius, 0],
        [radius, 0],
        [radius, height],
        [radius, height],
        [0, height],
      ],
      { center: base, segments },
    );
  }

  sphere(mat: string, center: V3, radius: number, segments = 24): this {
    const prof: [number, number][] = [];
    for (let k = 0; k <= segments / 2; k++) {
      const a = -Math.PI / 2 + (Math.PI * k) / (segments / 2);
      prof.push([radius * Math.cos(a), radius * Math.sin(a)]);
    }
    return this.lathe(mat, prof, { center, segments });
  }

  /** Box with arbitrary right-handed axes (unit vectors) and half sizes. */
  orientedBox(mat: string, center: V3, axes: [V3, V3, V3], half: V3): this {
    const p = this.prim(mat);
    for (let k = 0; k < 3; k++) {
      for (const s of [1, -1]) {
        const nrm = mul(axes[k], s);
        let u = axes[(k + 1) % 3];
        let v = axes[(k + 2) % 3];
        let hu = half[(k + 1) % 3];
        let hv = half[(k + 2) % 3];
        if (s < 0) {
          [u, v] = [v, u];
          [hu, hv] = [hv, hu];
        }
        const fc = add(center, mul(nrm, half[k]));
        const base = p.pos.length / 3;
        for (const [a, b] of [
          [-1, -1],
          [1, -1],
          [1, 1],
          [-1, 1],
        ]) {
          const q = add(fc, add(mul(u, a * hu), mul(v, b * hv)));
          p.pos.push(...q);
          p.nrm.push(...nrm);
        }
        p.idx.push(base, base + 1, base + 2, base, base + 2, base + 3);
      }
    }
    return this;
  }

  /** Axis-aligned box (optionally rotated about Y by `rotY` radians). */
  box(mat: string, center: V3, size: V3, rotY = 0): this {
    const c = Math.cos(rotY);
    const s = Math.sin(rotY);
    return this.orientedBox(mat, center, [[c, 0, -s], [0, 1, 0], [s, 0, c]], [size[0] / 2, size[1] / 2, size[2] / 2]);
  }

  /** Square-section structural member from `a` to `b`. */
  beam(mat: string, a: V3, b: V3, width: number): this {
    const d = sub(b, a);
    const L = len(d);
    if (L < 1e-6) return this;
    const y = unit(d);
    const ref: V3 = Math.abs(y[1]) < 0.9 ? [0, 1, 0] : [1, 0, 0];
    const x = unit(cross(y, ref));
    const z = cross(x, y);
    return this.orientedBox(mat, mul(add(a, b), 0.5), [x, y, z], [width / 2, L / 2, width / 2]);
  }

  /** Non-empty primitives grouped by material name. */
  primitives(): { material: string; pos: number[]; nrm: number[]; idx: number[] }[] {
    return [...this.prims.entries()].filter(([, p]) => p.idx.length > 0).map(([material, p]) => ({ material, ...p }));
  }

  get materialTable(): Record<string, Material> {
    return this.materials;
  }

  /** Serialise to a binary glTF (GLB) with a single node. */
  toGlb(): ArrayBuffer {
    return writeGlb(this.materials, [{ name: "root", mesh: this }]);
  }
}

/** Scene node: optional mesh, translation (pivot) and child node indices. */
export interface GlbNode {
  name: string;
  mesh?: MeshBuilder;
  translation?: V3;
  children?: number[];
}

/** Rotation keyframes (quaternions x, y, z, w) for one node, LINEAR interpolation. */
export interface GlbChannel {
  node: number;
  times: number[];
  rotations: [number, number, number, number][];
}

export interface GlbAnimation {
  name: string;
  channels: GlbChannel[];
}

/**
 * Write a GLB with several nodes (node 0 is the scene root) and optional
 * rotation animations, e.g. a walking character with jointed limbs.
 */
export function writeGlb(materialsIn: Record<string, Material>, nodes: GlbNode[], animations: GlbAnimation[] = []): ArrayBuffer {
  const chunks: ArrayBuffer[] = [];
  const bufferViews: object[] = [];
  const accessors: object[] = [];
  const meshes: object[] = [];
  const matNames: string[] = [];
  let offset = 0;

  const pushView = (data: ArrayBuffer, target?: number) => {
    bufferViews.push({ buffer: 0, byteOffset: offset, byteLength: data.byteLength, ...(target ? { target } : {}) });
    chunks.push(data);
    offset += data.byteLength;
    const pad = (4 - (offset % 4)) % 4;
    if (pad) {
      chunks.push(new ArrayBuffer(pad));
      offset += pad;
    }
    return bufferViews.length - 1;
  };
  const matIndex = (name: string) => {
    let i = matNames.indexOf(name);
    if (i < 0) i = matNames.push(name) - 1;
    return i;
  };

  const nodeJson = nodes.map((n) => {
    const out: Record<string, unknown> = { name: n.name };
    if (n.translation) out.translation = n.translation;
    if (n.children?.length) out.children = n.children;
    const prims = n.mesh?.primitives() ?? [];
    if (prims.length) {
      const primitives = prims.map((p) => {
        const pos = new Float32Array(p.pos);
        const min = [Infinity, Infinity, Infinity];
        const max = [-Infinity, -Infinity, -Infinity];
        for (let i = 0; i < pos.length; i += 3) {
          for (let k = 0; k < 3; k++) {
            min[k] = Math.min(min[k], pos[i + k]);
            max[k] = Math.max(max[k], pos[i + k]);
          }
        }
        const vPos = pushView(pos.buffer, 34962);
        const vNrm = pushView(new Float32Array(p.nrm).buffer, 34962);
        const vIdx = pushView(new Uint32Array(p.idx).buffer, 34963);
        const count = pos.length / 3;
        accessors.push({ bufferView: vPos, componentType: 5126, count, type: "VEC3", min, max });
        accessors.push({ bufferView: vNrm, componentType: 5126, count, type: "VEC3" });
        accessors.push({ bufferView: vIdx, componentType: 5125, count: p.idx.length, type: "SCALAR" });
        const a = accessors.length;
        return { attributes: { POSITION: a - 3, NORMAL: a - 2 }, indices: a - 1, material: matIndex(p.material) };
      });
      meshes.push({ primitives });
      out.mesh = meshes.length - 1;
    }
    return out;
  });

  const animJson = animations.map((anim) => {
    const samplers: object[] = [];
    const channels: object[] = [];
    for (const ch of anim.channels) {
      const vT = pushView(new Float32Array(ch.times).buffer);
      accessors.push({
        bufferView: vT,
        componentType: 5126,
        count: ch.times.length,
        type: "SCALAR",
        min: [Math.min(...ch.times)],
        max: [Math.max(...ch.times)],
      });
      const input = accessors.length - 1;
      const vR = pushView(new Float32Array(ch.rotations.flat()).buffer);
      accessors.push({ bufferView: vR, componentType: 5126, count: ch.rotations.length, type: "VEC4" });
      samplers.push({ input, output: accessors.length - 1, interpolation: "LINEAR" });
      channels.push({ sampler: samplers.length - 1, target: { node: ch.node, path: "rotation" } });
    }
    return { name: anim.name, samplers, channels };
  });

  const materials = matNames.map((name) => {
    const mt = materialsIn[name];
    return {
      name,
      pbrMetallicRoughness: {
        baseColorFactor: [mt.color[0], mt.color[1], mt.color[2], mt.color[3] ?? 1],
        metallicFactor: mt.metallic,
        roughnessFactor: mt.roughness,
      },
      ...(mt.emissive ? { emissiveFactor: mt.emissive } : {}),
      ...((mt.color[3] ?? 1) < 1 ? { alphaMode: "BLEND" } : {}),
      doubleSided: mt.doubleSided ?? false,
    };
  });

  const json = {
    asset: { version: "2.0", generator: "space-learning-simulator procedural builder" },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: nodeJson,
    meshes,
    materials,
    accessors,
    bufferViews,
    buffers: [{ byteLength: offset }],
    ...(animJson.length ? { animations: animJson } : {}),
  };

  const enc = new TextEncoder().encode(JSON.stringify(json));
  const jsonLen = Math.ceil(enc.length / 4) * 4;
  const total = 12 + 8 + jsonLen + 8 + offset;
  const out = new ArrayBuffer(total);
  const dv = new DataView(out);
  const bytes = new Uint8Array(out);
  dv.setUint32(0, 0x46546c67, true); // "glTF"
  dv.setUint32(4, 2, true);
  dv.setUint32(8, total, true);
  dv.setUint32(12, jsonLen, true);
  dv.setUint32(16, 0x4e4f534a, true); // "JSON"
  bytes.set(enc, 20);
  bytes.fill(0x20, 20 + enc.length, 20 + jsonLen);
  let o = 20 + jsonLen;
  dv.setUint32(o, offset, true);
  dv.setUint32(o + 4, 0x004e4942, true); // "BIN "
  o += 8;
  for (const c of chunks) {
    bytes.set(new Uint8Array(c), o);
    o += c.byteLength;
  }
  return out;
}
