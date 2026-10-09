// Earth globe, cloud layer, atmospheric limb glow, starfield and Milky Way
// for the Rocket Builder's ascent to space. Display only: the flight itself
// comes from the physics core.
//
// Imagery: NASA GIBS Blue Marble (shaded relief + bathymetry, public domain)
// through the backend tile proxy (cached, with fallback). A global mosaic is
// sharpened by two higher-zoom patches around the launch site. Cloud layer,
// stars and nebulae are procedural visuals, not observations.
//
// Frame: the scene is a local east-up-south frame at the launch site; the
// globe is placed below it with the site on top (east = +x, north = −z).

import * as THREE from "three";

export const EARTH_RADIUS_M = 6_371_008.8;
const R = EARTH_RADIUS_M;
const GIBS_LAYER = "BlueMarble_ShadedRelief_Bathymetry";
const TILE = 256;
const CLOUD_ALT_M = 6000;
const ATMO_TOP_M = 120_000;
const SKY_RADIUS = 4e8;

// ------------------------------------------------------------------ imagery

interface Mosaic {
  texture: THREE.CanvasTexture;
  box: THREE.Vector4; // normalized Web-Mercator x0, y0, x1, y1 (y down)
}

function lonLatToTile(lat: number, lon: number, z: number): [number, number] {
  const n = 2 ** z;
  const x = ((lon + 180) / 360) * n;
  const la = THREE.MathUtils.degToRad(THREE.MathUtils.clamp(lat, -85.05, 85.05));
  const y = ((1 - Math.log(Math.tan(la) + 1 / Math.cos(la)) / Math.PI) / 2) * n;
  return [x, y];
}

function loadImage(url: string): Promise<HTMLImageElement | null> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = () => resolve(null);
    img.src = url;
  });
}

async function loadMosaic(z: number, x0: number, y0: number, nx: number, ny: number, anisotropy: number, signal: { cancelled: boolean }): Promise<Mosaic | null> {
  const canvas = document.createElement("canvas");
  canvas.width = nx * TILE;
  canvas.height = ny * TILE;
  const ctx = canvas.getContext("2d")!;
  ctx.fillStyle = "#0d2c52"; // missing tiles read as open ocean
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  const n = 2 ** z;
  const jobs: Promise<void>[] = [];
  for (let i = 0; i < nx; i++)
    for (let j = 0; j < ny; j++) {
      const tx = (((x0 + i) % n) + n) % n;
      const ty = y0 + j;
      if (ty < 0 || ty >= n) continue;
      jobs.push(
        loadImage(`/api/gibs/tiles/${GIBS_LAYER}/2004-08-01/${z}/${ty}/${tx}`).then((img) => {
          if (img) ctx.drawImage(img, i * TILE, j * TILE, TILE, TILE);
        }),
      );
    }
  await Promise.all(jobs);
  if (signal.cancelled) return null;
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = THREE.RepeatWrapping;
  texture.anisotropy = anisotropy;
  return { texture, box: new THREE.Vector4(x0 / n, y0 / n, (x0 + nx) / n, (y0 + ny) / n) };
}

// ------------------------------------------------------------------ shaders

const NOISE_GLSL = /* glsl */ `
float hash3(vec3 p) { p = fract(p * 0.3183099 + 0.1); p *= 17.0; return fract(p.x * p.y * p.z * (p.x + p.y + p.z)); }
float vnoise(vec3 x) {
  vec3 i = floor(x); vec3 f = fract(x); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(mix(hash3(i + vec3(0,0,0)), hash3(i + vec3(1,0,0)), f.x), mix(hash3(i + vec3(0,1,0)), hash3(i + vec3(1,1,0)), f.x), f.y),
             mix(mix(hash3(i + vec3(0,0,1)), hash3(i + vec3(1,0,1)), f.x), mix(hash3(i + vec3(0,1,1)), hash3(i + vec3(1,1,1)), f.x), f.y), f.z);
}
float fbm(vec3 p) { float a = 0.5, s = 0.0; for (int i = 0; i < 6; i++) { s += a * vnoise(p); p = p * 2.03 + vec3(1.7, 9.2, 3.1); a *= 0.5; } return s; }
`;

const LOGDEPTH_VERT_PARS = "#include <common>\n#include <logdepthbuf_pars_vertex>\n";
const LOGDEPTH_FRAG_PARS = "#include <common>\n#include <logdepthbuf_pars_fragment>\n";

function cloudMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    transparent: true,
    depthWrite: false,
    uniforms: { uSun: { value: new THREE.Vector3(0, 1, 0) }, uTime: { value: 0 }, uOpacity: { value: 0 } },
    vertexShader: `${LOGDEPTH_VERT_PARS}
      varying vec3 vDir; varying vec3 vN; varying vec3 vWorld;
      void main() {
        vDir = normalize(position);
        vN = normalize(mat3(modelMatrix) * position);
        vec4 w = modelMatrix * vec4(position, 1.0); vWorld = w.xyz;
        gl_Position = projectionMatrix * viewMatrix * w;
        #include <logdepthbuf_vertex>
      }`,
    fragmentShader: `${LOGDEPTH_FRAG_PARS}
      uniform vec3 uSun; uniform float uTime; uniform float uOpacity;
      varying vec3 vDir; varying vec3 vN; varying vec3 vWorld;
      ${NOISE_GLSL}
      void main() {
        #include <logdepthbuf_fragment>
        vec3 p = vDir * 22.0 + vec3(uTime * 0.0006, 0.0, uTime * 0.0004);
        float warp = fbm(p * 0.6);
        float n = fbm(p + warp * 1.6);
        float lat = abs(vDir.z);
        float band = 0.58 - 0.07 * smoothstep(0.15, 0.45, lat) + 0.05 * smoothstep(0.5, 0.8, lat);
        float c = smoothstep(band, band + 0.18, n);
        float detail = fbm(p * 4.0);
        c *= 0.75 + 0.35 * detail;
        float sun = dot(normalize(vN), uSun);
        float light = smoothstep(-0.12, 0.25, sun);
        vec3 lit = mix(vec3(1.0, 0.62, 0.42), vec3(1.0), smoothstep(0.0, 0.35, sun));
        vec3 col = lit * (0.25 + 0.85 * light) * (0.82 + 0.18 * detail);
        vec3 v = normalize(cameraPosition - vWorld);
        float rim = smoothstep(0.0, 0.25, dot(normalize(vN), v));
        gl_FragColor = vec4(col, clamp(c, 0.0, 1.0) * uOpacity * rim * max(light, 0.08));
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}

function atmosphereMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    side: THREE.BackSide,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: {
      uCenter: { value: new THREE.Vector3() },
      uSun: { value: new THREE.Vector3(0, 1, 0) },
      uIntensity: { value: 0 },
    },
    vertexShader: `${LOGDEPTH_VERT_PARS}
      varying vec3 vWorld;
      void main() {
        vec4 w = modelMatrix * vec4(position, 1.0); vWorld = w.xyz;
        gl_Position = projectionMatrix * viewMatrix * w;
        #include <logdepthbuf_vertex>
      }`,
    fragmentShader: `${LOGDEPTH_FRAG_PARS}
      uniform vec3 uCenter; uniform vec3 uSun; uniform float uIntensity;
      varying vec3 vWorld;
      void main() {
        #include <logdepthbuf_fragment>
        vec3 rd = normalize(vWorld - cameraPosition);
        vec3 oc = uCenter - cameraPosition;
        float tca = max(dot(oc, rd), 0.0);
        vec3 closest = cameraPosition + rd * tca;
        float h = length(closest - uCenter) - ${R.toFixed(1)};
        // Rayleigh-like optical path through an exponential atmosphere (visual scale height).
        float dens = exp(-max(h, 0.0) / 22000.0);
        vec3 n = normalize(closest - uCenter);
        float mu = dot(n, uSun);
        float lit = smoothstep(-0.28, 0.2, mu);
        vec3 blue = vec3(0.30, 0.56, 1.0);
        vec3 dusk = vec3(1.0, 0.48, 0.22);
        vec3 col = mix(dusk, blue, smoothstep(-0.08, 0.3, mu));
        // forward scattering toward the sun
        float fwd = pow(max(dot(rd, uSun), 0.0), 8.0) * 0.6;
        gl_FragColor = vec4(col * dens * lit * (1.0 + fwd) * uIntensity, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }`,
  });
}

function galaxyMaterial(): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    side: THREE.BackSide,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    uniforms: { uOpacity: { value: 0 } },
    vertexShader: `${LOGDEPTH_VERT_PARS}
      varying vec3 vDir;
      void main() {
        vDir = normalize(position);
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        #include <logdepthbuf_vertex>
      }`,
    fragmentShader: `${LOGDEPTH_FRAG_PARS}
      uniform float uOpacity; varying vec3 vDir;
      ${NOISE_GLSL}
      void main() {
        #include <logdepthbuf_fragment>
        vec3 d = normalize(vDir);
        vec3 gn = normalize(vec3(0.35, 0.62, -0.7));
        float b = dot(d, gn);
        float band = exp(-b * b / 0.018);
        float n = fbm(d * 6.0);
        float dust = smoothstep(0.45, 0.75, fbm(d * 11.0 + 3.0)) * exp(-b * b / 0.004);
        vec3 core = vec3(1.0, 0.86, 0.68);
        vec3 arm = vec3(0.55, 0.62, 0.95);
        float bulge = pow(max(dot(d, normalize(vec3(0.8, -0.2, 0.45))), 0.0), 6.0);
        vec3 col = mix(arm, core, bulge) * band * (0.35 + 0.9 * n) * (1.0 - 0.75 * dust);
        // faint emission nebulae
        float neb = smoothstep(0.62, 0.85, fbm(d * 3.5 + 11.0));
        col += vec3(0.75, 0.22, 0.42) * neb * 0.18 * (0.4 + band);
        float neb2 = smoothstep(0.66, 0.9, fbm(d * 4.2 - 7.0));
        col += vec3(0.2, 0.42, 0.85) * neb2 * 0.12;
        gl_FragColor = vec4(col * 0.45 * uOpacity, 1.0);
        #include <colorspace_fragment>
      }`,
  });
}

function starSprite(): THREE.Texture {
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const g = c.getContext("2d")!;
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, "rgba(255,255,255,1)");
  grad.addColorStop(0.25, "rgba(255,255,255,0.8)");
  grad.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

function starField(count: number, size: number, brightness: number, seed: number): THREE.Points {
  let s = seed;
  const rand = () => {
    s = (s * 1664525 + 1013904223) >>> 0;
    return s / 4294967296;
  };
  const pos = new Float32Array(count * 3);
  const col = new Float32Array(count * 3);
  const c = new THREE.Color();
  for (let i = 0; i < count; i++) {
    const u = rand() * 2 - 1;
    const a = rand() * Math.PI * 2;
    const r = Math.sqrt(1 - u * u);
    pos.set([r * Math.cos(a) * SKY_RADIUS * 0.9, u * SKY_RADIUS * 0.9, r * Math.sin(a) * SKY_RADIUS * 0.9], i * 3);
    // Colour by temperature: blue-white to orange.
    const t = rand();
    c.setHSL(t < 0.15 ? 0.6 : t < 0.8 ? 0.12 : 0.07, t < 0.15 ? 0.5 : t < 0.8 ? 0.1 : 0.6, 0.75 + rand() * 0.25);
    const k = brightness * (0.45 + rand() * 0.55);
    col.set([c.r * k, c.g * k, c.b * k], i * 3);
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.BufferAttribute(pos, 3));
  geo.setAttribute("color", new THREE.BufferAttribute(col, 3));
  const mat = new THREE.PointsMaterial({ size, sizeAttenuation: false, vertexColors: true, map: starSprite(), transparent: true, depthWrite: false, opacity: 0, fog: false });
  return new THREE.Points(geo, mat);
}

// ------------------------------------------------------------------ system

/** Rotation taking Earth-fixed (ECEF-direction) vectors into the local scene frame at (lat, lon). */
function ecefToScene(latDeg: number, lonDeg: number): THREE.Matrix4 {
  const la = THREE.MathUtils.degToRad(latDeg);
  const lo = THREE.MathUtils.degToRad(lonDeg);
  const up = new THREE.Vector3(Math.cos(la) * Math.cos(lo), Math.cos(la) * Math.sin(lo), Math.sin(la));
  const east = new THREE.Vector3(-Math.sin(lo), Math.cos(lo), 0);
  const north = new THREE.Vector3(-Math.sin(la) * Math.cos(lo), -Math.sin(la) * Math.sin(lo), Math.cos(la));
  return new THREE.Matrix4().set(east.x, east.y, east.z, 0, up.x, up.y, up.z, 0, -north.x, -north.y, -north.z, 0, 0, 0, 0, 1);
}

export class EarthSystem {
  /** Globe, cloud layer and atmosphere (Earth-fixed). */
  readonly earth = new THREE.Group();
  /** Stars and galaxy (follow the camera). */
  readonly sky = new THREE.Group();

  private globeMat: THREE.MeshStandardMaterial;
  private globeUniforms = {
    uGlobal: { value: null as THREE.Texture | null },
    uP1: { value: null as THREE.Texture | null },
    uP2: { value: null as THREE.Texture | null },
    uP1Box: { value: new THREE.Vector4(0, 0, 0, 0) },
    uP2Box: { value: new THREE.Vector4(0, 0, 0, 0) },
    uHas: { value: new THREE.Vector3(0, 0, 0) },
    uSunView: { value: new THREE.Vector3(0, 1, 0) },
  };
  private cap: THREE.Mesh | null = null;
  private clouds: THREE.Mesh;
  private cloudMat = cloudMaterial();
  private atmoMat = atmosphereMaterial();
  private galaxyMat = galaxyMaterial();
  private stars: THREE.Points[];
  private loadSignal = { cancelled: false };
  private anisotropy: number;
  private blank: THREE.Texture;

  constructor(renderer: THREE.WebGLRenderer) {
    this.anisotropy = Math.min(8, renderer.capabilities.getMaxAnisotropy());
    this.earth.position.set(0, -R - 1.5, 0);

    const blank = document.createElement("canvas");
    blank.width = blank.height = 2;
    blank.getContext("2d")!.fillStyle = "#123a66";
    blank.getContext("2d")!.fillRect(0, 0, 2, 2);
    const blankTex = new THREE.CanvasTexture(blank);
    blankTex.colorSpace = THREE.SRGBColorSpace;
    this.blank = blankTex;
    this.globeUniforms.uGlobal.value = blankTex;
    this.globeUniforms.uP1.value = blankTex;
    this.globeUniforms.uP2.value = blankTex;

    this.globeMat = new THREE.MeshStandardMaterial({ color: 0xffffff, roughness: 0.92, metalness: 0 });
    this.globeMat.onBeforeCompile = (shader) => {
      Object.assign(shader.uniforms, this.globeUniforms);
      shader.vertexShader = shader.vertexShader
        .replace("#include <common>", "#include <common>\nvarying vec3 vEcef;")
        .replace("#include <begin_vertex>", "#include <begin_vertex>\nvEcef = position;");
      shader.fragmentShader = shader.fragmentShader
        .replace(
          "#include <common>",
          `#include <common>
          varying vec3 vEcef;
          uniform sampler2D uGlobal; uniform sampler2D uP1; uniform sampler2D uP2;
          uniform vec4 uP1Box; uniform vec4 uP2Box; uniform vec3 uHas; uniform vec3 uSunView;
          vec4 patchSample(sampler2D t, vec4 box, vec2 m, out float w) {
            float lx = mod(m.x - box.x, 1.0) / (box.z - box.x);
            float ly = (m.y - box.y) / (box.w - box.y);
            float e = min(min(lx, 1.0 - lx), min(ly, 1.0 - ly));
            w = smoothstep(0.0, 0.12, e) * step(0.0, e);
            return texture(t, vec2(lx, 1.0 - ly));
          }`,
        )
        .replace(
          "#include <map_fragment>",
          `vec3 dE = normalize(vEcef);
          float lat = asin(clamp(dE.z, -1.0, 1.0));
          float lon = atan(dE.y, dE.x);
          float latc = clamp(lat, -1.4844, 1.4844);
          vec2 merc = vec2(lon / 6.28318530718 + 0.5, 0.5 - log(tan(0.78539816339 + latc * 0.5)) / 6.28318530718);
          vec2 guv = vec2(merc.x, 1.0 - merc.y);
          vec2 gdx = dFdx(guv); vec2 gdy = dFdy(guv);
          if (abs(gdx.x) > 0.5) gdx.x -= sign(gdx.x);
          if (abs(gdy.x) > 0.5) gdy.x -= sign(gdy.x);
          vec3 surf = textureGrad(uGlobal, guv, gdx, gdy).rgb;
          float w1 = 0.0; float w2 = 0.0;
          if (uHas.x > 0.5) { vec3 c1 = patchSample(uP1, uP1Box, merc, w1).rgb; surf = mix(surf, c1, w1); }
          if (uHas.y > 0.5) { vec3 c2 = patchSample(uP2, uP2Box, merc, w2).rgb; surf = mix(surf, c2, w2); }
          float polar = smoothstep(1.47, 1.5, abs(lat));
          surf = mix(surf, lat < 0.0 ? vec3(0.86, 0.9, 0.95) : vec3(0.72, 0.8, 0.88), polar);
          diffuseColor.rgb *= min(surf * 1.35, vec3(1.0));
          float waterMask = smoothstep(0.02, 0.08, surf.b - max(surf.r, surf.g));`,
        )
        .replace("#include <roughnessmap_fragment>", "#include <roughnessmap_fragment>\nroughnessFactor = mix(roughnessFactor, 0.42, waterMask);")
        .replace(
          "#include <opaque_fragment>",
          `{
            vec3 vdir = normalize(vViewPosition);
            float fres = pow(1.0 - clamp(dot(normal, vdir), 0.0, 1.0), 3.0);
            float sunL = smoothstep(-0.2, 0.3, dot(normal, uSunView));
            outgoingLight = mix(outgoingLight, vec3(0.28, 0.5, 0.95) * sunL, fres * 0.5 * sunL);
          }
          #include <opaque_fragment>`,
        );
    };

    const globe = new THREE.Mesh(new THREE.SphereGeometry(R, 256, 128), this.globeMat);
    globe.renderOrder = 0;
    this.earth.add(globe);

    this.clouds = new THREE.Mesh(new THREE.SphereGeometry(R + CLOUD_ALT_M, 192, 96), this.cloudMat);
    this.clouds.renderOrder = 1;
    this.earth.add(this.clouds);

    const atmo = new THREE.Mesh(new THREE.SphereGeometry(R + ATMO_TOP_M, 128, 64), this.atmoMat);
    atmo.renderOrder = 2;
    this.earth.add(atmo);

    for (const o of this.earth.children) o.frustumCulled = false;

    const galaxy = new THREE.Mesh(new THREE.SphereGeometry(SKY_RADIUS, 64, 32), this.galaxyMat);
    galaxy.renderOrder = -3;
    this.stars = [starField(7000, 1.4, 0.7, 11), starField(1600, 2.2, 1.0, 23), starField(160, 3.4, 1.0, 37)];
    for (const st of this.stars) st.renderOrder = -2;
    this.sky.add(galaxy, ...this.stars);
    this.sky.traverse((o) => (o.frustumCulled = false));
    this.earth.visible = false;
    this.sky.visible = false;

    // Global mosaic (zoom 3: 8×8 tiles) loads once.
    const signal = { cancelled: false };
    void loadMosaic(3, 0, 0, 8, 8, this.anisotropy, signal).then((m) => {
      if (m) this.globeUniforms.uGlobal.value = m.texture;
    });
  }

  /** Orient the globe under the launch site and load sharper imagery around it. */
  setLocation(latDeg: number, lonDeg: number) {
    const m = ecefToScene(latDeg, lonDeg);
    this.earth.quaternion.setFromRotationMatrix(m);

    // Dense cap under the site so the curved surface stays accurate near the pad.
    if (this.cap) {
      this.earth.remove(this.cap);
      this.cap.geometry.dispose();
    }
    const capGeo = new THREE.SphereGeometry(R, 256, 64, 0, Math.PI * 2, 0, 0.25);
    capGeo.applyMatrix4(m.clone().transpose());
    this.cap = new THREE.Mesh(capGeo, this.globeMat);
    this.cap.frustumCulled = false;
    this.earth.add(this.cap);

    this.loadSignal.cancelled = true;
    const signal = { cancelled: false };
    this.loadSignal = signal;
    this.globeUniforms.uHas.value.set(0, 0, 0);
    const patch = async (z: number, n: number, slot: 1 | 2) => {
      const [x, y] = lonLatToTile(latDeg, lonDeg, z);
      const x0 = Math.floor(x - n / 2 + 0.5);
      const y0 = Math.max(0, Math.min(2 ** z - n, Math.floor(y - n / 2 + 0.5)));
      const m2 = await loadMosaic(z, x0, y0, n, n, this.anisotropy, signal);
      if (!m2 || signal.cancelled) return;
      const u = this.globeUniforms;
      if (slot === 1) {
        if (u.uP1.value !== this.blank) u.uP1.value?.dispose();
        u.uP1.value = m2.texture;
        u.uP1Box.value.copy(m2.box);
        u.uHas.value.x = 1;
      } else {
        if (u.uP2.value !== this.blank) u.uP2.value?.dispose();
        u.uP2.value = m2.texture;
        u.uP2Box.value.copy(m2.box);
        u.uHas.value.y = 1;
      }
    };
    void patch(6, 4, 1).then(() => patch(8, 4, 2));
  }

  /** Per-frame update. `altitude` is the camera height above the site (m). */
  update(camera: THREE.Camera, altitude: number, sunDirWorld: THREE.Vector3, time: number, daylight: number) {
    this.sky.position.copy(camera.position);
    const show = altitude > 600;
    this.earth.visible = show;
    if (show) {
      const sunView = sunDirWorld.clone().transformDirection(camera.matrixWorldInverse);
      this.globeUniforms.uSunView.value.copy(sunView);
      this.cloudMat.uniforms.uSun.value.copy(sunDirWorld);
      this.cloudMat.uniforms.uTime.value = time;
      this.cloudMat.uniforms.uOpacity.value = THREE.MathUtils.smoothstep(altitude, 4000, 16000) * 0.85;
      this.clouds.visible = altitude > 4000;
      this.atmoMat.uniforms.uCenter.value.copy(this.earth.position);
      this.atmoMat.uniforms.uSun.value.copy(sunDirWorld);
      this.atmoMat.uniforms.uIntensity.value = THREE.MathUtils.smoothstep(altitude, 9000, 45000) * 1.25;
    }
    // Stars appear as the sky darkens (night, or above the bulk of the air).
    const airGlow = daylight * Math.exp(-altitude / 9000);
    const starA = THREE.MathUtils.clamp(1 - airGlow * 10, 0, 1) * THREE.MathUtils.smoothstep(altitude, 3000, 25000);
    this.sky.visible = starA > 0.01;
    for (const st of this.stars) (st.material as THREE.PointsMaterial).opacity = starA;
    this.galaxyMat.uniforms.uOpacity.value = starA * 0.9;
  }

  dispose() {
    this.loadSignal.cancelled = true;
    this.earth.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh) m.geometry.dispose();
    });
    this.sky.traverse((o) => {
      const m = o as THREE.Mesh;
      if (m.isMesh || (o as THREE.Points).isPoints) m.geometry.dispose();
    });
    this.globeMat.dispose();
    this.cloudMat.dispose();
    this.atmoMat.dispose();
    this.galaxyMat.dispose();
  }
}

/** Circular orbital speed at altitude h above a spherical Earth (μ from CLAUDE.md). */
export function circularSpeed(altitudeM: number): number {
  return Math.sqrt(3.986004418e14 / (R + altitudeM));
}
