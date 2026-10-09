// Three.js game world for the Rocket Builder (Prototype 1). Rendering and
// input only: rocket performance and flight come from the Rust core.
// Frame: x = east, y = up, z = south (north = −z). Units: metres.

import * as THREE from "three";
import { OrbitControls } from "three/addons/controls/OrbitControls.js";
import { Sky } from "three/addons/objects/Sky.js";

import type { LayoutPart } from "./assembly";
import { circularSpeed, EarthSystem } from "./earth";
import { type FlightResult, type FlightSample, sampleAt } from "./flight";
import { buildPart, buildPayload, type EnvMaps, makeEnvMaps, type PayloadModel, VISUAL_SCALE } from "./rocketModel";

export type CameraMode = "third" | "orbit" | "rocket";

export interface SceneCallbacks {
  onNearStation(near: boolean): void;
  onInteract(): void;
  onCycleMode(): void;
  onTelemetry(s: FlightSample): void;
  onFlightEnd(): void;
  onPointerLock(locked: boolean): void;
  /** Flight milestones (stage separation, entering space, fairing, payload deployment). */
  onEvent?(e: FlightEvent): void;
}

export interface FlightEvent {
  kind: "stage" | "space" | "fairing" | "deploy";
  title: string;
  detail?: string;
}

const KARMAN_LINE_M = 100_000;
const S = VISUAL_SCALE;

interface Separated {
  obj: THREE.Object3D;
  rel: THREE.Vector3;
  vel: THREE.Vector3;
  t0: number;
  side: number;
}

export interface EnvironmentState {
  sunElevationDeg: number;
  sunAzimuthDeg: number;
  /** 0..1, null when unknown. */
  cloudCover: number | null;
  precipitationMm: number | null;
  visibilityM: number | null;
  /** Wind the air moves toward [m/s]. */
  windEast: number;
  windNorth: number;
}

const MOUNT_TOP = 2.0;
const STATION = new THREE.Vector3(-8, 0, 6);
const SPAWN = new THREE.Vector3(-14, 0, 15);
const PAD_HALF = 15;
const PAD_TOP = 0.3;
const CHAR_RADIUS = 0.35;
const WALK = 4.5;
const SPRINT = 9;
const JUMP_V = 5;
const G = 9.81;

interface Box2 {
  minX: number;
  maxX: number;
  minZ: number;
  maxZ: number;
  top: number;
}

function isTyping(e: Event): boolean {
  const t = e.target as HTMLElement | null;
  if (!t) return false;
  const tag = t.tagName;
  return tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || t.isContentEditable;
}

function cloudTexture(): THREE.Texture {
  const c = document.createElement("canvas");
  c.width = c.height = 128;
  const g = c.getContext("2d")!;
  for (let i = 0; i < 14; i++) {
    const x = 30 + Math.random() * 68;
    const y = 45 + Math.random() * 38;
    const r = 18 + Math.random() * 26;
    const grad = g.createRadialGradient(x, y, 0, x, y, r);
    grad.addColorStop(0, "rgba(255,255,255,0.85)");
    grad.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = grad;
    g.fillRect(0, 0, 128, 128);
  }
  return new THREE.CanvasTexture(c);
}

function softTexture(): THREE.Texture {
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const g = c.getContext("2d")!;
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, "rgba(255,255,255,1)");
  grad.addColorStop(1, "rgba(255,255,255,0)");
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  return new THREE.CanvasTexture(c);
}

function signTexture(text: string, sub: string): THREE.Texture {
  const c = document.createElement("canvas");
  c.width = 512;
  c.height = 160;
  const g = c.getContext("2d")!;
  g.fillStyle = "#0b1d3a";
  g.fillRect(0, 0, 512, 160);
  g.fillStyle = "#38bdf8";
  g.fillRect(0, 150, 512, 10);
  g.fillStyle = "#ffffff";
  g.font = "bold 54px sans-serif";
  g.textAlign = "center";
  g.fillText(text, 256, 75);
  g.font = "28px sans-serif";
  g.fillStyle = "#93c5fd";
  g.fillText(sub, 256, 122);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  return t;
}

export class GameScene {
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera: THREE.PerspectiveCamera;
  private orbit: OrbitControls;
  private clock = new THREE.Clock();
  private raf = 0;
  private disposed = false;

  private sky = new Sky();
  private sun = new THREE.DirectionalLight(0xffffff, 3);
  private hemi = new THREE.HemisphereLight(0xbfd8ff, 0x55603a, 0.6);
  private siteLights: THREE.PointLight[] = [];
  private clouds = new THREE.Group();
  private rain: THREE.LineSegments | null = null;
  private dust: THREE.Points;
  private windsock = new THREE.Group();
  private flag: THREE.Mesh;
  private env: EnvironmentState = { sunElevationDeg: 45, sunAzimuthDeg: 150, cloudCover: null, precipitationMm: null, visibilityM: null, windEast: 0, windNorth: 0 };

  private character = new THREE.Group();
  private limbs: { legL: THREE.Object3D; legR: THREE.Object3D; armL: THREE.Object3D; armR: THREE.Object3D };
  private charVel = new THREE.Vector3();
  private charYaw = 0;
  private walkPhase = 0;
  private keys = new Set<string>();
  private movementEnabled = true;
  private nearStation = false;

  private mode: CameraMode = "third";
  private camYaw = Math.PI * 0.25;
  private camPitch = -0.18;
  private camDist = 7;
  private rocketCam = { yaw: 0.6, pitch: -0.08, dist: 28 };
  private rocketCamSm = { yaw: 0.6, pitch: -0.08, dist: 28 };
  private pan = new THREE.Vector3();
  private panSm = new THREE.Vector3();
  private panning = false;
  private drag: { x: number; y: number } | null = null;

  private colliders: Box2[] = [];
  private solids: THREE.Object3D[] = [];
  private raycaster = new THREE.Raycaster();

  private rocket = new THREE.Group();
  private stageGroups: THREE.Group[] = [];
  private topGroup = new THREE.Group();
  private rocketHeight = 0;
  private partMeshes = new Map<string, THREE.Mesh[]>();
  private highlight: string | null = null;
  private plume: THREE.Mesh;
  private plumeLight = new THREE.PointLight(0xffaa55, 0, 60, 1.5);
  private smoke: THREE.Sprite[] = [];
  private smokeTex = softTexture();

  private flight: FlightResult | null = null;
  private flightTime = 0;
  private timeScale = 1;
  private detachedGroups: { group: THREE.Group; track: [number, number, number, number][]; t0: number }[] = [];
  private flightEnded = false;
  private lastTelemetry = 0;

  // Detailed model, fairing and payload.
  private envMaps: EnvMaps;
  private envInSpace = false;
  private envMaterials: THREE.MeshStandardMaterial[] = [];
  private glow = new Map<number, THREE.MeshStandardMaterial[]>();
  private fairing: THREE.Group[] = [];
  private payload: PayloadModel | null = null;
  private plan = { spaceT: null as number | null, fairingT: null as number | null, deployT: null as number | null };
  private spaceAnnounced = false;
  private fairingOut: Separated[] = [];
  private payloadOut: (Separated & { model: PayloadModel }) | null = null;

  // Ascent to space: globe, sky fade and altitude-dependent lighting.
  private earth: EarthSystem;
  private worldObjects: THREE.Object3D[] = [];
  private skyBase = { rayleigh: 1.6, mie: 0.005 };
  private skyCloudBase: number | null = null;
  private lightBase = { sun: 3.2, hemi: 0.6, day: 1 };
  private fogBase = 0;

  constructor(
    private container: HTMLElement,
    private cb: SceneCallbacks,
  ) {
    this.renderer = new THREE.WebGLRenderer({ antialias: true, logarithmicDepthBuffer: true });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 2));
    this.renderer.setSize(container.clientWidth, container.clientHeight);
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.55;
    container.appendChild(this.renderer.domElement);
    this.renderer.domElement.style.display = "block";

    this.camera = new THREE.PerspectiveCamera(60, container.clientWidth / container.clientHeight, 0.1, 1e9);
    this.orbit = new OrbitControls(this.camera, this.renderer.domElement);
    this.orbit.enabled = false;
    this.orbit.enableDamping = true;
    this.orbit.minDistance = 3;
    this.orbit.maxDistance = 90;
    this.orbit.maxPolarAngle = Math.PI * 0.49;

    this.envMaps = makeEnvMaps(this.renderer);
    this.buildWorld();
    this.limbs = this.buildCharacter();
    this.camYaw = this.charYaw; // start behind the character, looking at the pad
    this.plume = this.buildPlume();
    this.dust = this.buildDust();
    this.flag = this.buildFlagAndSock();
    // Everything built so far except sky and lights is the local site, hidden high above it.
    const keep = new Set<THREE.Object3D>([this.sky, this.sun, this.sun.target, this.hemi, this.plume, this.plumeLight]);
    this.worldObjects = this.scene.children.filter((o) => !keep.has(o));
    this.earth = new EarthSystem(this.renderer);
    this.scene.add(this.earth.earth, this.earth.sky);
    this.scene.add(this.rocket);
    this.rocket.position.set(0, MOUNT_TOP, 0);
    this.applyEnvironment();

    this.bindInput();
    window.addEventListener("resize", this.onResize);
    this.loop();
  }

  // ------------------------------------------------------------ world

  private buildWorld() {
    const s = this.scene;
    this.sky.scale.setScalar(450_000);
    const u = this.sky.material.uniforms;
    u.turbidity.value = 6;
    u.rayleigh.value = 1.6;
    u.mieCoefficient.value = 0.005;
    u.mieDirectionalG.value = 0.8;
    s.add(this.sky);

    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    const sc = this.sun.shadow.camera;
    sc.left = -45;
    sc.right = 45;
    sc.top = 45;
    sc.bottom = -45;
    sc.near = 1;
    sc.far = 300;
    this.sun.shadow.bias = -0.0005;
    s.add(this.sun, this.sun.target, this.hemi);

    // Ground with gentle colour variation, and distant hills.
    const groundGeo = new THREE.PlaneGeometry(8000, 8000, 160, 160);
    groundGeo.rotateX(-Math.PI / 2);
    const colors: number[] = [];
    const pos = groundGeo.attributes.position;
    const c = new THREE.Color();
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const z = pos.getZ(i);
      const n = Math.sin(x * 0.013) * Math.cos(z * 0.011) + Math.sin(x * 0.051 + z * 0.037) * 0.4;
      c.setRGB(0.32 + n * 0.03, 0.42 + n * 0.04, 0.22 + n * 0.02);
      colors.push(c.r, c.g, c.b);
    }
    groundGeo.setAttribute("color", new THREE.Float32BufferAttribute(colors, 3));
    const ground = new THREE.Mesh(groundGeo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1 }));
    ground.receiveShadow = true;
    s.add(ground);

    const hillMat = new THREE.MeshStandardMaterial({ color: 0x5d6b4a, roughness: 1, flatShading: true });
    for (let i = 0; i < 26; i++) {
      const a = (i / 26) * Math.PI * 2 + Math.random() * 0.1;
      const d = 2200 + Math.random() * 1400;
      const h = 120 + Math.random() * 380;
      const hill = new THREE.Mesh(new THREE.ConeGeometry(300 + Math.random() * 400, h, 7), hillMat);
      hill.position.set(Math.cos(a) * d, h / 2 - 5, Math.sin(a) * d);
      s.add(hill);
    }

    const concrete = new THREE.MeshStandardMaterial({ color: 0x9a9893, roughness: 0.95 });
    const steel = new THREE.MeshStandardMaterial({ color: 0x8b9199, metalness: 0.7, roughness: 0.4 });
    const dark = new THREE.MeshStandardMaterial({ color: 0x2a2d31, roughness: 0.8 });

    // Launch pad and mount.
    const pad = new THREE.Mesh(new THREE.BoxGeometry(PAD_HALF * 2, PAD_TOP, PAD_HALF * 2), concrete);
    pad.position.y = PAD_TOP / 2;
    pad.receiveShadow = true;
    s.add(pad);
    const plate = new THREE.Mesh(new THREE.CylinderGeometry(2.6, 2.6, 0.06, 32), dark);
    plate.position.y = PAD_TOP + 0.03;
    s.add(plate);
    for (const [x, z] of [
      [-1.1, -1.1],
      [1.1, -1.1],
      [1.1, 1.1],
      [-1.1, 1.1],
    ]) {
      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.35, MOUNT_TOP - PAD_TOP, 0.35), steel);
      leg.position.set(x, PAD_TOP + (MOUNT_TOP - PAD_TOP) / 2, z);
      leg.castShadow = true;
      s.add(leg);
      this.solids.push(leg);
    }
    const table = new THREE.Mesh(new THREE.BoxGeometry(2.8, 0.22, 2.8), steel);
    table.position.y = MOUNT_TOP - 0.11;
    table.castShadow = true;
    s.add(table);
    this.solids.push(table);
    this.colliders.push({ minX: -1.6, maxX: 1.6, minZ: -1.6, maxZ: 1.6, top: 99 });

    // Launch tower (lattice) with umbilical arms.
    const tower = new THREE.Group();
    const tw = 1.6;
    const th = 26;
    const tx = 3.4;
    for (const [x, z] of [
      [-tw / 2, -tw / 2],
      [tw / 2, -tw / 2],
      [tw / 2, tw / 2],
      [-tw / 2, tw / 2],
    ]) {
      const col = new THREE.Mesh(new THREE.BoxGeometry(0.16, th, 0.16), steel);
      col.position.set(x, th / 2, z);
      tower.add(col);
    }
    for (let y = 1.6; y < th; y += 1.6) {
      for (const [w, d, x, z] of [
        [tw, 0.08, 0, -tw / 2],
        [tw, 0.08, 0, tw / 2],
        [0.08, tw, -tw / 2, 0],
        [0.08, tw, tw / 2, 0],
      ]) {
        const b = new THREE.Mesh(new THREE.BoxGeometry(w, 0.08, d), steel);
        b.position.set(x, y, z);
        tower.add(b);
      }
      const diag = new THREE.Mesh(new THREE.BoxGeometry(0.06, Math.hypot(tw, 1.6), 0.06), steel);
      diag.position.set(0, y - 0.8, -tw / 2);
      diag.rotation.z = Math.atan2(tw, 1.6) * (Math.round(y / 1.6) % 2 ? 1 : -1);
      tower.add(diag);
    }
    for (const y of [6, 12, 18]) {
      const arm = new THREE.Mesh(new THREE.BoxGeometry(tx - 0.5, 0.18, 0.3), dark);
      arm.position.set(-(tx - 0.5) / 2 - tw / 2 + 0.1, y, 0);
      tower.add(arm);
    }
    const beacon = new THREE.Mesh(new THREE.SphereGeometry(0.22, 12, 8), new THREE.MeshStandardMaterial({ color: 0xff3b30, emissive: 0xff2010, emissiveIntensity: 2 }));
    beacon.position.set(0, th + 0.3, 0);
    tower.add(beacon);
    tower.position.set(tx, PAD_TOP, 0);
    tower.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) o.castShadow = true;
    });
    s.add(tower);
    this.solids.push(tower);
    this.colliders.push({ minX: tx - tw / 2 - 0.1, maxX: tx + tw / 2 + 0.1, minZ: -tw / 2 - 0.1, maxZ: tw / 2 + 0.1, top: 99 });

    // Assembly hangar.
    const hangar = new THREE.Group();
    const hw = 16;
    const hd = 12;
    const hh = 11;
    const wallMat = new THREE.MeshStandardMaterial({ color: 0xdfe3e8, roughness: 0.6, metalness: 0.2 });
    const body = new THREE.Mesh(new THREE.BoxGeometry(hw, hh, hd), wallMat);
    body.position.y = hh / 2;
    hangar.add(body);
    const door = new THREE.Mesh(new THREE.BoxGeometry(0.2, hh * 0.8, hd * 0.7), dark);
    door.position.set(hw / 2 + 0.1, hh * 0.4, 0);
    hangar.add(door);
    const stripe = new THREE.Mesh(new THREE.BoxGeometry(hw + 0.1, 0.6, hd + 0.1), new THREE.MeshStandardMaterial({ color: 0x1d4ed8 }));
    stripe.position.y = hh - 1.2;
    hangar.add(stripe);
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(9, 2.8), new THREE.MeshBasicMaterial({ map: signTexture("ROCKET ASSEMBLY", "Builder station ▸ press E at the console") }));
    sign.position.set(hw / 2 + 0.22, hh - 3, 0);
    sign.rotation.y = Math.PI / 2;
    hangar.add(sign);
    hangar.position.set(-30, 0, 4);
    hangar.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) {
        o.castShadow = true;
        o.receiveShadow = true;
      }
    });
    s.add(hangar);
    this.solids.push(hangar);
    this.colliders.push({ minX: -30 - hw / 2, maxX: -30 + hw / 2 + 0.3, minZ: 4 - hd / 2, maxZ: 4 + hd / 2, top: 99 });

    // Builder console with interaction marker.
    const console_ = new THREE.Group();
    const desk = new THREE.Mesh(new THREE.BoxGeometry(1.4, 1.0, 0.8), dark);
    desk.position.y = 0.5;
    console_.add(desk);
    const screen = new THREE.Mesh(new THREE.BoxGeometry(1.2, 0.7, 0.06), new THREE.MeshStandardMaterial({ color: 0x0ea5e9, emissive: 0x0ea5e9, emissiveIntensity: 1.2 }));
    screen.position.set(0, 1.4, -0.2);
    screen.rotation.x = -0.25;
    console_.add(screen);
    const ring = new THREE.Mesh(new THREE.TorusGeometry(1.6, 0.05, 8, 48), new THREE.MeshBasicMaterial({ color: 0x38bdf8 }));
    ring.rotation.x = -Math.PI / 2;
    ring.position.y = 0.05;
    ring.name = "station-ring";
    console_.add(ring);
    console_.position.copy(STATION);
    console_.position.y = PAD_TOP;
    s.add(console_);
    this.solids.push(desk);
    this.colliders.push({ minX: STATION.x - 0.75, maxX: STATION.x + 0.75, minZ: STATION.z - 0.45, maxZ: STATION.z + 0.45, top: 99 });

    // Props: propellant tanks and containers.
    const tankMat = new THREE.MeshStandardMaterial({ color: 0xf1f3f5, roughness: 0.5, metalness: 0.2 });
    for (const [x, z] of [
      [12, -8],
      [12, -4],
    ]) {
      const t = new THREE.Mesh(new THREE.CylinderGeometry(1.2, 1.2, 6, 24), tankMat);
      t.position.set(x, PAD_TOP + 3, z);
      t.castShadow = true;
      s.add(t);
      this.solids.push(t);
      this.colliders.push({ minX: x - 1.3, maxX: x + 1.3, minZ: z - 1.3, maxZ: z + 1.3, top: 99 });
    }
    const crateMat = new THREE.MeshStandardMaterial({ color: 0x3b6e8f, roughness: 0.7 });
    for (const [x, z, r] of [
      [-6, -11, 0.2],
      [-2, -12, 0],
    ]) {
      const box = new THREE.Mesh(new THREE.BoxGeometry(6, 2.6, 2.4), crateMat);
      box.position.set(x, PAD_TOP + 1.3, z);
      box.rotation.y = r;
      box.castShadow = true;
      s.add(box);
      this.solids.push(box);
      this.colliders.push({ minX: x - 3.1, maxX: x + 3.1, minZ: z - 1.4, maxZ: z + 1.4, top: 99 });
    }

    // Site lights (noticeable at night).
    for (const [x, y, z] of [
      [3.4, 26.5, 0],
      [-22, 9, 4],
      [-8, 3, 6],
    ]) {
      const l = new THREE.PointLight(0xfff1d0, 0, 45, 1.6);
      l.position.set(x, y, z);
      s.add(l);
      this.siteLights.push(l);
    }

    s.add(this.clouds);
  }

  private buildFlagAndSock(): THREE.Mesh {
    const pole = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 6, 8), new THREE.MeshStandardMaterial({ color: 0xcccccc }));
    pole.position.set(10, 3, -12);
    this.scene.add(pole);
    const sock = new THREE.Mesh(new THREE.ConeGeometry(0.35, 2.2, 12, 1, true), new THREE.MeshStandardMaterial({ color: 0xff6a00, side: THREE.DoubleSide }));
    sock.rotation.z = -Math.PI / 2; // wide mouth at the pole, tail points downwind
    sock.position.x = 1.1;
    this.windsock.add(sock);
    this.windsock.position.set(10, 5.8, -12);
    this.scene.add(this.windsock);

    const flagPole = new THREE.Mesh(new THREE.CylinderGeometry(0.05, 0.05, 8, 8), new THREE.MeshStandardMaterial({ color: 0xcccccc }));
    flagPole.position.set(-14, 4, -6);
    this.scene.add(flagPole);
    const flagGeo = new THREE.PlaneGeometry(2.4, 1.5, 16, 6);
    flagGeo.translate(1.2, 0, 0);
    const flag = new THREE.Mesh(flagGeo, new THREE.MeshStandardMaterial({ color: 0x1d4ed8, side: THREE.DoubleSide }));
    flag.position.set(-14, 7.2, -6);
    this.scene.add(flag);
    flag.userData.base = Float32Array.from(flagGeo.attributes.position.array as Float32Array);
    return flag;
  }

  private buildDust(): THREE.Points {
    const n = 500;
    const p = new Float32Array(n * 3);
    for (let i = 0; i < n; i++) {
      p[i * 3] = (Math.random() - 0.5) * 120;
      p[i * 3 + 1] = Math.random() * 3;
      p[i * 3 + 2] = (Math.random() - 0.5) * 120;
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute("position", new THREE.BufferAttribute(p, 3));
    const pts = new THREE.Points(geo, new THREE.PointsMaterial({ color: 0xd8cfb8, size: 0.08, transparent: true, opacity: 0.6 }));
    this.scene.add(pts);
    return pts;
  }

  private buildCharacter() {
    const suit = new THREE.MeshStandardMaterial({ color: 0xf3f4f6, roughness: 0.7 });
    const accent = new THREE.MeshStandardMaterial({ color: 0x1d4ed8, roughness: 0.6 });
    const visor = new THREE.MeshStandardMaterial({ color: 0x8a6a1a, metalness: 1, roughness: 0.1 });
    const c = this.character;
    const torso = new THREE.Mesh(new THREE.BoxGeometry(0.46, 0.62, 0.3), suit);
    torso.position.y = 1.26;
    const belt = new THREE.Mesh(new THREE.BoxGeometry(0.47, 0.07, 0.31), accent);
    belt.position.y = 0.99;
    const pack = new THREE.Mesh(new THREE.BoxGeometry(0.38, 0.5, 0.18), new THREE.MeshStandardMaterial({ color: 0x9aa1aa }));
    pack.position.set(0, 1.28, 0.24);
    const head = new THREE.Mesh(new THREE.SphereGeometry(0.17, 20, 16), suit);
    head.position.y = 1.72;
    const vis = new THREE.Mesh(new THREE.SphereGeometry(0.15, 20, 16, -Math.PI * 0.75, Math.PI * 0.5, Math.PI * 0.3, Math.PI * 0.35), visor);
    vis.position.set(0, 1.72, -0.035);
    c.add(torso, belt, pack, head, vis);
    const limb = (x: number, y: number, len: number, r: number) => {
      const pivot = new THREE.Group();
      pivot.position.set(x, y, 0);
      const m = new THREE.Mesh(new THREE.CapsuleGeometry(r, len - 2 * r, 4, 10), suit);
      m.position.y = -len / 2;
      pivot.add(m);
      c.add(pivot);
      return pivot;
    };
    const legs = { legL: limb(-0.12, 0.95, 0.92, 0.085), legR: limb(0.12, 0.95, 0.92, 0.085) };
    const arms = { armL: limb(-0.3, 1.52, 0.66, 0.065), armR: limb(0.3, 1.52, 0.66, 0.065) };
    c.traverse((o) => {
      if ((o as THREE.Mesh).isMesh) o.castShadow = true;
    });
    c.position.copy(SPAWN);
    this.charYaw = Math.atan2(-(0 - SPAWN.x), -(0 - SPAWN.z)); // face the pad
    this.scene.add(c);
    return { ...legs, ...arms };
  }

  private buildPlume(): THREE.Mesh {
    const geo = new THREE.ConeGeometry(0.28, 3.2, 20, 1, true);
    geo.translate(0, -1.6, 0);
    const mat = new THREE.MeshBasicMaterial({ color: 0xffb04a, transparent: true, opacity: 0.85, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
    const plume = new THREE.Mesh(geo, mat);
    plume.visible = false;
    this.scene.add(plume, this.plumeLight);
    return plume;
  }

  // ------------------------------------------------------------ rocket

  setRocket(parts: LayoutPart[], height: number) {
    this.rocket.clear();
    this.stageGroups = [];
    this.topGroup = new THREE.Group();
    this.partMeshes.clear();
    this.glow.clear();
    this.rocketHeight = height * S;
    this.rocket.scale.setScalar(S);
    const stages = Math.max(0, ...parts.map((p) => p.stage)) + 1;
    for (let k = 0; k < stages; k++) {
      const g = new THREE.Group();
      this.stageGroups.push(g);
      this.rocket.add(g);
    }
    this.rocket.add(this.topGroup);
    const env = this.envInSpace ? this.envMaps.space : this.envMaps.air;

    // Fairing: payload barrel + nose as two clamshell halves hinged at their base.
    this.fairing = [new THREE.Group(), new THREE.Group()];
    this.payload = null;
    let fairingBase = Infinity;
    for (const p of parts) {
      const g = p.stage >= 0 ? this.stageGroups[p.stage] : this.topGroup;
      const m = buildPart(p, env);
      if (m.halves) {
        fairingBase = Math.min(fairingBase, p.y0);
        this.fairing[0].add(...m.halves[0]);
        this.fairing[1].add(...m.halves[1]);
      } else g.add(...m.objects);
      if (m.glow.length) this.glow.set(p.stage, [...(this.glow.get(p.stage) ?? []), ...m.glow]);
      this.partMeshes.set(p.key, m.meshes);
      if (p.kind === "payload") {
        this.payload = buildPayload(p.label, p.length, p.radius, env);
        this.payload.group.position.y = p.y0;
        this.topGroup.add(this.payload.group);
      }
    }
    if (Number.isFinite(fairingBase)) {
      for (const half of this.fairing) {
        for (const c of half.children) c.position.y -= fairingBase;
        half.position.y = fairingBase;
        this.topGroup.add(half);
      }
    }
    this.envMaterials = [];
    this.rocket.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (!mesh.isMesh) return;
      for (const mat of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
        if ((mat as THREE.MeshStandardMaterial).envMap) this.envMaterials.push(mat as THREE.MeshStandardMaterial);
      }
    });
    this.setHighlight(this.highlight);
  }

  /** Place the globe under the launch site (degrees). */
  setLocation(latDeg: number, lonDeg: number) {
    this.earth.setLocation(latDeg, lonDeg);
  }

  setHighlight(key: string | null) {
    this.highlight = key;
    for (const [k, meshes] of this.partMeshes) {
      for (const m of meshes) {
        const mat = m.material as THREE.MeshStandardMaterial;
        mat.emissive = new THREE.Color(k === key ? 0x2563eb : 0x000000);
        mat.emissiveIntensity = k === key ? 0.9 : 0;
      }
    }
  }

  // ------------------------------------------------------------ environment

  setEnvironment(env: EnvironmentState) {
    this.env = env;
    this.applyEnvironment();
  }

  /** Cheap update of sun position only (called as local time advances). */
  setSun(elevationDeg: number, azimuthDeg: number) {
    this.env = { ...this.env, sunElevationDeg: elevationDeg, sunAzimuthDeg: azimuthDeg };
    this.applySun();
  }

  private applySun() {
    const e = this.env;
    const el = (e.sunElevationDeg * Math.PI) / 180;
    const az = (e.sunAzimuthDeg * Math.PI) / 180;
    const dir = new THREE.Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el));
    this.sky.material.uniforms.sunPosition.value.copy(dir);
    const cloud = e.cloudCover ?? 0.2;
    const day = THREE.MathUtils.clamp((e.sunElevationDeg + 4) / 14, 0, 1);
    this.sun.intensity = 3.2 * day * (1 - 0.65 * cloud);
    this.sun.color.setHSL(0.1, 0.5 * (1 - day) + 0.15, 0.6 + 0.35 * day);
    this.hemi.intensity = 0.12 + 0.75 * day * (1 - 0.3 * cloud);
    this.lightBase = { sun: this.sun.intensity, hemi: this.hemi.intensity, day };
    this.renderer.toneMappingExposure = 0.3 + 0.3 * day;
    for (const l of this.siteLights) l.intensity = (1 - day) * 60;
    if (this.scene.fog) (this.scene.fog as THREE.FogExp2).color.setHSL(0.58, 0.15, 0.08 + 0.6 * day * (1 - 0.3 * cloud));
  }

  private applyEnvironment() {
    const e = this.env;
    const el = (e.sunElevationDeg * Math.PI) / 180;
    const az = (e.sunAzimuthDeg * Math.PI) / 180;
    const dir = new THREE.Vector3(Math.sin(az) * Math.cos(el), Math.sin(el), -Math.cos(az) * Math.cos(el));
    this.sky.material.uniforms.sunPosition.value.copy(dir);
    const cloud = e.cloudCover ?? 0.2;
    this.sky.material.uniforms.turbidity.value = 4 + cloud * 10;
    this.sky.material.uniforms.rayleigh.value = 1.2 + cloud * 1.5;
    this.skyBase = { rayleigh: this.sky.material.uniforms.rayleigh.value, mie: this.sky.material.uniforms.mieCoefficient.value };

    const day = THREE.MathUtils.clamp((e.sunElevationDeg + 4) / 14, 0, 1); // twilight ramp
    this.sun.position.copy(dir.clone().multiplyScalar(150));
    this.sun.intensity = 3.2 * day * (1 - 0.65 * cloud);
    this.sun.color.setHSL(0.1, 0.5 * (1 - day) + 0.15, 0.6 + 0.35 * day);
    this.hemi.intensity = 0.12 + 0.75 * day * (1 - 0.3 * cloud);
    this.lightBase = { sun: this.sun.intensity, hemi: this.hemi.intensity, day };
    this.renderer.toneMappingExposure = 0.3 + 0.3 * day;
    for (const l of this.siteLights) l.intensity = (1 - day) * 60;

    // Fog from visibility (Koschmieder: 2 % contrast at V); light haze otherwise.
    const vis = e.visibilityM ?? 30_000;
    const fogColor = new THREE.Color().setHSL(0.58, 0.15, 0.08 + 0.6 * day * (1 - 0.3 * cloud));
    this.scene.fog = new THREE.FogExp2(fogColor, 1.98 / Math.max(300, Math.min(vis, 60_000)));
    this.fogBase = (this.scene.fog as THREE.FogExp2).density;

    // Clouds.
    this.clouds.clear();
    const tex = cloudTexture();
    const count = Math.round(cloud * 90);
    const grey = 1 - 0.45 * Math.min(1, (e.precipitationMm ?? 0) / 2);
    for (let i = 0; i < count; i++) {
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: tex, color: new THREE.Color(grey, grey, grey * 1.02), transparent: true, opacity: 0.55 + 0.35 * cloud, depthWrite: false, fog: false }));
      const size = 500 + Math.random() * 900;
      sp.scale.set(size, size * 0.45, 1);
      sp.position.set((Math.random() - 0.5) * 9000, 900 + Math.random() * 900, (Math.random() - 0.5) * 9000);
      this.clouds.add(sp);
    }

    // Rain.
    if (this.rain) {
      this.scene.remove(this.rain);
      this.rain.geometry.dispose();
      this.rain = null;
    }
    const mm = e.precipitationMm ?? 0;
    if (mm > 0) {
      const n = Math.round(THREE.MathUtils.clamp(mm * 3000, 800, 7000));
      const p = new Float32Array(n * 6);
      for (let i = 0; i < n; i++) {
        const x = (Math.random() - 0.5) * 60;
        const y = Math.random() * 30;
        const z = (Math.random() - 0.5) * 60;
        p.set([x, y, z, x, y - 0.5, z], i * 6);
      }
      const geo = new THREE.BufferGeometry();
      geo.setAttribute("position", new THREE.BufferAttribute(p, 3));
      this.rain = new THREE.LineSegments(geo, new THREE.LineBasicMaterial({ color: 0xaab8c8, transparent: true, opacity: 0.55 }));
      this.scene.add(this.rain);
    }

    // Windsock points downwind; droops in calm air.
    const speed = Math.hypot(e.windEast, e.windNorth);
    this.windsock.rotation.y = Math.atan2(e.windNorth, e.windEast); // +x toward (east, north→−z)
    this.windsock.children[0].rotation.y = 0;
    this.windsock.rotation.z = -THREE.MathUtils.lerp(1.2, 0, Math.min(1, speed / 8));
  }

  // ------------------------------------------------------------ modes

  setMode(mode: CameraMode) {
    if (this.mode === mode) return;
    this.mode = mode;
    this.orbit.enabled = mode === "orbit";
    if (mode === "orbit") {
      if (document.pointerLockElement) document.exitPointerLock();
      this.orbit.target.set(0, MOUNT_TOP + this.rocketHeight / 2, 0);
      const d = Math.max(8, this.rocketHeight * 1.6);
      this.camera.position.set(-d * 0.75, MOUNT_TOP + this.rocketHeight * 0.6, d * 0.65);
      this.orbit.update();
    }
    if (mode === "rocket" && document.pointerLockElement) document.exitPointerLock();
    if (mode === "rocket") Object.assign(this.rocketCamSm, this.rocketCam);
  }

  getMode() {
    return this.mode;
  }

  setMovementEnabled(on: boolean) {
    this.movementEnabled = on;
    if (!on) this.keys.clear();
  }

  // ------------------------------------------------------------ flight

  startFlight(result: FlightResult) {
    this.resetRocket();
    this.flight = result;
    this.flightTime = 0;
    this.flightEnded = false;
    this.detachedGroups = [];
    this.pan.set(0, 0, 0);
    this.panSm.set(0, 0, 0);
    if (this.rocketCam.dist < this.rocketHeight * 1.8) this.rocketCam.dist = this.rocketHeight * 2.2;

    // Milestones from the computed trajectory: crossing 100 km, fairing jettison
    // there, and payload release after engine cutoff while still in space.
    const smp = result.samples;
    const space = smp.find((x) => x.up >= KARMAN_LINE_M);
    const end = smp.length ? smp[smp.length - 1].t : 0;
    let cutoff = 0;
    for (const x of smp) if (x.thrust > 0) cutoff = x.t;
    const hasFairing = this.fairing.some((h) => h.children.length > 0);
    this.plan.spaceT = space ? space.t : null;
    this.plan.fairingT = space && hasFairing ? space.t : null;
    const deployT = this.plan.fairingT !== null ? Math.max(this.plan.fairingT + 6, cutoff + 2) : null;
    const at = deployT !== null ? sampleAt(smp, deployT) : null;
    this.plan.deployT = this.payload && deployT !== null && deployT < end - 3 && at && at.up >= KARMAN_LINE_M ? deployT : null;
    this.spaceAnnounced = false;
  }

  setTimeScale(s: number) {
    this.timeScale = s;
  }

  resetRocket() {
    this.flight = null;
    for (const d of this.detachedGroups) this.scene.remove(d.group);
    this.detachedGroups = [];
    for (const g of this.stageGroups) {
      if (g.parent !== this.rocket) {
        this.scene.remove(g);
        g.position.set(0, 0, 0);
        g.scale.setScalar(1);
        this.rocket.add(g);
      }
      g.rotation.set(0, 0, 0);
      g.visible = true;
    }
    // Separated fairing halves and payload (the stack is rebuilt on the next design update).
    for (const f of this.fairingOut) this.scene.remove(f.obj);
    this.fairingOut = [];
    if (this.payloadOut) this.scene.remove(this.payloadOut.obj);
    this.payloadOut = null;
    for (const mats of this.glow.values()) for (const m of mats) m.emissiveIntensity = 0;
    this.rocket.position.set(0, MOUNT_TOP, 0);
    this.plume.visible = false;
    this.plumeLight.intensity = 0;
    for (const s of this.smoke) this.scene.remove(s);
    this.smoke = [];
  }

  private updateFlight(dt: number) {
    const f = this.flight;
    if (!f) return;
    this.flightTime += dt * this.timeScale;
    const s = sampleAt(f.samples, this.flightTime);
    if (!s) return;
    const horiz = Math.hypot(s.east, s.north);
    const baseY = horiz < 12 ? MOUNT_TOP : 0;
    this.rocket.position.set(s.east, baseY + s.up, -s.north);

    // Stage separation: hand the spent stage over to its own ballistic track.
    for (const d of f.detached) {
      const k = d.stage - 1;
      const g = this.stageGroups[k];
      if (g && g.parent === this.rocket && this.flightTime >= d.separation_t) {
        this.rocket.remove(g);
        this.scene.add(g);
        g.scale.setScalar(S);
        this.detachedGroups.push({ group: g, track: d.track, t0: d.separation_t });
        for (const m of this.glow.get(k) ?? []) m.emissiveIntensity = 0;
        this.cb.onEvent?.({ kind: "stage", title: `STAGE ${d.stage} SEPARATION` });
      }
    }
    for (const d of this.detachedGroups) {
      const tr = d.track;
      if (tr.length === 0) continue;
      let i = tr.findIndex((p) => p[0] >= this.flightTime);
      if (i < 0) i = tr.length - 1;
      const p = tr[i];
      d.group.position.set(p[1], (Math.hypot(p[1], p[2]) < 12 ? MOUNT_TOP : 0) + p[3], -p[2]);
      d.group.rotation.z = Math.min(Math.PI / 2, (this.flightTime - d.t0) * 0.6); // tumble
    }

    // Plume under the lowest attached stage.
    const active = s.stage > 0 ? this.stageGroups[s.stage - 1] : null;
    const burning = s.thrust > 0 && active !== null;
    this.plume.visible = burning;
    if (burning && active) {
      const box = new THREE.Box3().setFromObject(active);
      const y = box.min.y;
      const expand = 1 + 2.2 * (1 - Math.min(1, s.density / 1.2));
      this.plume.position.set(this.rocket.position.x, y, this.rocket.position.z);
      this.plume.scale.set(expand * S, (1 + Math.random() * 0.15 + (expand - 1) * 0.6) * S, expand * S);
      this.plumeLight.position.set(this.rocket.position.x, y - S, this.rocket.position.z);
      this.plumeLight.intensity = 80 + Math.random() * 40;
      if (s.up < 3000 && Math.random() < 0.7) {
        const mat = new THREE.SpriteMaterial({ map: this.smokeTex, color: 0xe8e8e8, transparent: true, opacity: 0.5, depthWrite: false });
        const sp = new THREE.Sprite(mat);
        sp.position.set(this.rocket.position.x + (Math.random() - 0.5) * 0.4 * S, y - 1.5 * S, this.rocket.position.z + (Math.random() - 0.5) * 0.4 * S);
        sp.scale.setScalar(1.5 * S);
        sp.userData.age = 0;
        this.scene.add(sp);
        this.smoke.push(sp);
      }
    } else {
      this.plumeLight.intensity = 0;
    }
    for (const [k, mats] of this.glow) for (const m of mats) m.emissiveIntensity = burning && k === s.stage - 1 ? 2.2 + Math.random() * 0.6 : 0;

    this.updateMilestones(s);

    const now = performance.now();
    if (now - this.lastTelemetry > 100) {
      this.lastTelemetry = now;
      this.cb.onTelemetry(s);
    }
    const end = f.samples.length ? f.samples[f.samples.length - 1].t : 0;
    if (!this.flightEnded && this.flightTime >= end + 1.5) {
      this.flightEnded = true;
      this.plume.visible = false;
      this.cb.onFlightEnd();
    }
  }

  private updateMilestones(s: FlightSample) {
    const t = this.flightTime;
    const p = this.plan;
    if (p.spaceT !== null && !this.spaceAnnounced && t >= p.spaceT) {
      this.spaceAnnounced = true;
      if (p.fairingT === null) this.cb.onEvent?.({ kind: "space", title: "ENTERING SPACE", detail: "Crossing the 100 km Kármán line." });
    }
    if (p.fairingT !== null && this.fairingOut.length === 0 && t >= p.fairingT) {
      this.fairing.forEach((half, i) => {
        if (half.children.length === 0) return;
        this.scene.attach(half);
        const side = i === 0 ? 1 : -1;
        this.fairingOut.push({ obj: half, rel: half.position.clone().sub(this.rocket.position), vel: new THREE.Vector3(2.4 * side, 0.4, 0), t0: t, side });
      });
      this.cb.onEvent?.({ kind: "fairing", title: "FAIRING SEPARATION", detail: `Altitude ${(s.up / 1000).toFixed(1)} km · above the 100 km Kármán line, the payload no longer needs aerodynamic protection.` });
    }
    if (p.deployT !== null && !this.payloadOut && this.payload && t >= p.deployT) {
      const g = this.payload.group;
      this.scene.attach(g);
      this.payloadOut = { obj: g, rel: g.position.clone().sub(this.rocket.position), vel: new THREE.Vector3(0.15, 0.7, 0.1), t0: t, side: 1, model: this.payload };
      const vh = Math.hypot(s.v_east, s.v_north);
      const vc = circularSpeed(s.up);
      this.cb.onEvent?.({
        kind: "deploy",
        title: `${this.payload.label.toUpperCase()} DEPLOYED · SUBORBITAL`,
        detail: `Horizontal speed ${vh.toFixed(0)} m/s vs ${(vc / 1000).toFixed(2)} km/s needed for a circular orbit at ${(s.up / 1000).toFixed(0)} km (v = √(μ/r)). This rocket climbs vertically, so the payload falls back with it.`,
      });
    }
    // Separated pieces share the stage's ballistic path plus their separation velocity.
    for (const f of this.fairingOut) {
      const dt = t - f.t0;
      f.obj.position.copy(this.rocket.position).add(f.rel).addScaledVector(f.vel, dt);
      f.obj.rotation.z = -f.side * (Math.min(1.25, dt * 0.9) + dt * 0.04);
    }
    const po = this.payloadOut;
    if (po) {
      const dt = t - po.t0;
      po.obj.position.copy(this.rocket.position).add(po.rel).addScaledVector(po.vel, dt);
      po.obj.rotation.y = dt * 0.06;
      const u = THREE.MathUtils.smoothstep(dt, 2, 9);
      for (const h of po.model.hinges) h.obj.rotation.z = h.folded * (1 - u);
    }
  }

  private updateSmoke(dt: number) {
    const wind = new THREE.Vector3(this.env.windEast, 0, -this.env.windNorth);
    this.smoke = this.smoke.filter((sp) => {
      sp.userData.age += dt;
      const age = sp.userData.age as number;
      sp.position.addScaledVector(wind, dt);
      sp.position.y += dt * 0.6;
      sp.scale.setScalar((1.5 + age * 2.2) * S);
      (sp.material as THREE.SpriteMaterial).opacity = Math.max(0, 0.5 * (1 - age / 9));
      if (age > 9) {
        this.scene.remove(sp);
        (sp.material as THREE.SpriteMaterial).dispose();
        return false;
      }
      return true;
    });
    if (this.smoke.length > 450) {
      for (const sp of this.smoke.splice(0, this.smoke.length - 450)) this.scene.remove(sp);
    }
  }

  // ------------------------------------------------------------ input

  private onKeyDown = (e: KeyboardEvent) => {
    if (isTyping(e)) return;
    const k = e.key.toLowerCase();
    if (k === "v") {
      this.cb.onCycleMode();
      return;
    }
    if (k === "e" && this.mode === "third" && this.movementEnabled && this.nearStation) {
      this.cb.onInteract();
      return;
    }
    if (!this.movementEnabled || this.mode !== "third") return;
    if (["w", "a", "s", "d", "shift", " ", "arrowup", "arrowdown", "arrowleft", "arrowright"].includes(k)) {
      this.keys.add(k);
      if (k === " " || k.startsWith("arrow")) e.preventDefault();
    }
  };

  private onKeyUp = (e: KeyboardEvent) => {
    this.keys.delete(e.key.toLowerCase());
  };

  private onMouseMove = (e: MouseEvent) => {
    const locked = document.pointerLockElement === this.renderer.domElement;
    let dx = 0;
    let dy = 0;
    if (locked) {
      dx = e.movementX;
      dy = e.movementY;
    } else if (this.drag) {
      dx = e.clientX - this.drag.x;
      dy = e.clientY - this.drag.y;
      this.drag = { x: e.clientX, y: e.clientY };
    } else return;
    if (this.mode === "third") {
      this.camYaw -= dx * 0.0035;
      this.camPitch = THREE.MathUtils.clamp(this.camPitch - dy * 0.0028, -1.2, 0.9);
    } else if (this.mode === "rocket") {
      if (this.panning) {
        // Pan in the view plane, proportional to the viewing distance.
        const k = this.rocketCamSm.dist * 0.0016;
        const right = new THREE.Vector3().setFromMatrixColumn(this.camera.matrixWorld, 0);
        const up = new THREE.Vector3().setFromMatrixColumn(this.camera.matrixWorld, 1);
        this.pan.addScaledVector(right, -dx * k).addScaledVector(up, dy * k);
      } else {
        this.rocketCam.yaw -= dx * 0.004;
        this.rocketCam.pitch = THREE.MathUtils.clamp(this.rocketCam.pitch - dy * 0.003, -1.5, 1.5);
      }
    }
  };

  private onMouseDown = (e: MouseEvent) => {
    if (this.mode === "orbit") return;
    if (this.mode === "third" && e.button === 0 && !document.pointerLockElement) {
      // Some browsers/embeds refuse pointer lock; drag-to-look still works then.
      const req = this.renderer.domElement.requestPointerLock?.() as unknown as Promise<void> | undefined;
      req?.catch?.(() => {});
    }
    this.panning = this.mode === "rocket" && (e.button === 2 || e.button === 1 || e.shiftKey);
    this.drag = { x: e.clientX, y: e.clientY };
  };

  private onMouseUp = () => {
    this.drag = null;
    this.panning = false;
  };

  private onContextMenu = (e: MouseEvent) => {
    if (this.mode === "rocket") e.preventDefault();
  };

  private onDoubleClick = () => {
    if (this.mode === "rocket") this.pan.set(0, 0, 0); // recentre on the rocket
  };

  private onWheel = (e: WheelEvent) => {
    if (this.mode === "orbit") return;
    e.preventDefault();
    const f = e.deltaY > 0 ? 1.12 : 1 / 1.12;
    if (this.mode === "third") this.camDist = THREE.MathUtils.clamp(this.camDist * f, 2.2, 25);
    else this.rocketCam.dist = THREE.MathUtils.clamp(this.rocketCam.dist * f, 4, 150_000);
  };

  private onLockChange = () => this.cb.onPointerLock(document.pointerLockElement === this.renderer.domElement);

  private bindInput() {
    const c = this.renderer.domElement;
    window.addEventListener("keydown", this.onKeyDown);
    window.addEventListener("keyup", this.onKeyUp);
    window.addEventListener("mousemove", this.onMouseMove);
    window.addEventListener("mouseup", this.onMouseUp);
    window.addEventListener("blur", () => this.keys.clear());
    c.addEventListener("mousedown", this.onMouseDown);
    c.addEventListener("wheel", this.onWheel, { passive: false });
    c.addEventListener("contextmenu", this.onContextMenu);
    c.addEventListener("dblclick", this.onDoubleClick);
    document.addEventListener("pointerlockchange", this.onLockChange);
  }

  // ------------------------------------------------------------ character

  private groundAt(x: number, z: number) {
    return Math.abs(x) <= PAD_HALF && Math.abs(z) <= PAD_HALF ? PAD_TOP : 0;
  }

  private blocked(x: number, z: number) {
    for (const b of this.colliders) {
      if (x > b.minX - CHAR_RADIUS && x < b.maxX + CHAR_RADIUS && z > b.minZ - CHAR_RADIUS && z < b.maxZ + CHAR_RADIUS) return true;
    }
    return Math.hypot(x, z) > 900; // world edge
  }

  private updateCharacter(dt: number) {
    const k = this.keys;
    let f = 0;
    let r = 0;
    if (this.movementEnabled && this.mode === "third") {
      if (k.has("w") || k.has("arrowup")) f += 1;
      if (k.has("s") || k.has("arrowdown")) f -= 1;
      if (k.has("d") || k.has("arrowright")) r += 1;
      if (k.has("a") || k.has("arrowleft")) r -= 1;
    }
    const pos = this.character.position;
    const ground = this.groundAt(pos.x, pos.z);
    const onGround = pos.y <= ground + 0.001;
    const len = Math.hypot(f, r);
    const speed = k.has("shift") ? SPRINT : WALK;
    if (len > 0) {
      // Camera-relative: forward is where the camera looks (projected on the ground).
      const fwd = new THREE.Vector3(-Math.sin(this.camYaw), 0, -Math.cos(this.camYaw));
      const right = new THREE.Vector3(-fwd.z, 0, fwd.x);
      const move = fwd.multiplyScalar(f / len).add(right.multiplyScalar(r / len)).multiplyScalar(speed * dt);
      const nx = pos.x + move.x;
      const nz = pos.z + move.z;
      if (!this.blocked(nx, nz)) {
        pos.x = nx;
        pos.z = nz;
      } else if (!this.blocked(nx, pos.z)) pos.x = nx;
      else if (!this.blocked(pos.x, nz)) pos.z = nz;
      const target = Math.atan2(-move.x, -move.z);
      let d = target - this.charYaw;
      d = Math.atan2(Math.sin(d), Math.cos(d));
      this.charYaw += d * Math.min(1, dt * 12);
      this.walkPhase += dt * speed * 2.2;
    } else {
      this.walkPhase *= 0.85;
    }
    if (k.has(" ") && onGround && this.movementEnabled) this.charVel.y = JUMP_V;
    this.charVel.y -= G * dt;
    pos.y += this.charVel.y * dt;
    const g2 = this.groundAt(pos.x, pos.z);
    if (pos.y <= g2) {
      pos.y = g2;
      this.charVel.y = 0;
    }
    this.character.rotation.y = this.charYaw;
    const swing = Math.sin(this.walkPhase) * (len > 0 ? 0.6 : 0);
    this.limbs.legL.rotation.x = swing;
    this.limbs.legR.rotation.x = -swing;
    this.limbs.armL.rotation.x = -swing * 0.8;
    this.limbs.armR.rotation.x = swing * 0.8;

    const near = Math.hypot(pos.x - STATION.x, pos.z - STATION.z) < 3.5;
    if (near !== this.nearStation) {
      this.nearStation = near;
      this.cb.onNearStation(near);
    }
  }

  // ------------------------------------------------------------ camera

  private updateCamera(dt: number) {
    if (this.mode === "orbit") {
      this.orbit.update();
      return;
    }
    let target: THREE.Vector3;
    let yaw: number;
    let pitch: number;
    let dist: number;
    if (this.mode === "third") {
      target = this.character.position.clone().add(new THREE.Vector3(0, 1.6, 0));
      yaw = this.camYaw;
      pitch = this.camPitch;
      dist = this.camDist;
    } else {
      // Free 360° orbit around the rocket: damped yaw/pitch/zoom/pan, no positional lag.
      const k = 1 - Math.exp(-dt * 7);
      const sm = this.rocketCamSm;
      sm.yaw += (this.rocketCam.yaw - sm.yaw) * k;
      sm.pitch += (this.rocketCam.pitch - sm.pitch) * k;
      sm.dist = Math.exp(Math.log(sm.dist) + (Math.log(this.rocketCam.dist) - Math.log(sm.dist)) * k);
      this.panSm.lerp(this.pan, k);
      target = this.rocket.position.clone().add(new THREE.Vector3(0, this.rocketHeight * 0.5, 0)).add(this.panSm);
      yaw = sm.yaw;
      pitch = sm.pitch;
      dist = sm.dist;
    }
    const off = new THREE.Vector3(Math.sin(yaw) * Math.cos(pitch), -Math.sin(pitch), Math.cos(yaw) * Math.cos(pitch)).multiplyScalar(dist);
    // Keep the camera in front of walls (third-person) and above the ground.
    if (this.mode === "third") {
      this.raycaster.set(target, off.clone().normalize());
      this.raycaster.far = dist;
      const hit = this.raycaster.intersectObjects(this.solids, true)[0];
      if (hit) off.setLength(Math.max(0.6, hit.distance - 0.3));
    }
    const desired = target.clone().add(off);
    desired.y = Math.max(desired.y, this.groundAt(desired.x, desired.z) + 0.4);
    if (this.mode === "rocket") this.camera.position.copy(desired);
    else this.camera.position.lerp(desired, Math.min(1, dt * 14));
    this.camera.lookAt(target);
  }

  // ------------------------------------------------------------ loop

  private animateEnvironment(dt: number, t: number) {
    const e = this.env;
    // Rain follows the camera and falls with the wind.
    if (this.rain) {
      const p = this.rain.geometry.attributes.position as THREE.BufferAttribute;
      const a = p.array as Float32Array;
      const fall = 9 * dt;
      for (let i = 0; i < a.length; i += 6) {
        a[i + 1] -= fall;
        a[i + 4] -= fall;
        a[i] += e.windEast * dt * 0.3;
        a[i + 3] += e.windEast * dt * 0.3;
        a[i + 2] -= e.windNorth * dt * 0.3;
        a[i + 5] -= e.windNorth * dt * 0.3;
        if (a[i + 1] < 0) {
          const x = (Math.random() - 0.5) * 60;
          const z = (Math.random() - 0.5) * 60;
          a.set([x, 30, z, x + e.windEast * 0.05, 29.5, z - e.windNorth * 0.05], i);
        }
      }
      p.needsUpdate = true;
      this.rain.position.set(this.camera.position.x, Math.max(0, this.camera.position.y - 15), this.camera.position.z);
    }
    // Dust drifts downwind near the ground.
    const dp = this.dust.geometry.attributes.position as THREE.BufferAttribute;
    const da = dp.array as Float32Array;
    for (let i = 0; i < da.length; i += 3) {
      da[i] += e.windEast * dt;
      da[i + 2] -= e.windNorth * dt;
      if (Math.abs(da[i]) > 60) da[i] = -Math.sign(da[i]) * 59;
      if (Math.abs(da[i + 2]) > 60) da[i + 2] = -Math.sign(da[i + 2]) * 59;
    }
    dp.needsUpdate = true;
    // Clouds drift slowly with the wind.
    this.clouds.position.x += e.windEast * dt * 2;
    this.clouds.position.z -= e.windNorth * dt * 2;
    // Flag ripples harder in stronger wind and points downwind.
    const speed = Math.hypot(e.windEast, e.windNorth);
    this.flag.rotation.y = Math.atan2(e.windNorth, e.windEast);
    const fp = this.flag.geometry.attributes.position as THREE.BufferAttribute;
    const base = this.flag.userData.base as Float32Array;
    const amp = 0.05 + Math.min(0.25, speed * 0.03);
    for (let i = 0; i < fp.count; i++) {
      const x = base[i * 3];
      fp.setZ(i, Math.sin(x * 3 - t * (2 + speed)) * amp * (x / 2.4));
      fp.setY(i, base[i * 3 + 1] - (speed < 1 ? x * 0.35 : 0));
    }
    fp.needsUpdate = true;
    const ring = this.scene.getObjectByName("station-ring");
    if (ring) ring.scale.setScalar(1 + Math.sin(t * 3) * 0.05);
    // Keep the shadow camera on the action.
    const focus = this.mode === "rocket" ? this.rocket.position : this.character.position;
    this.sun.target.position.copy(focus);
    this.sun.position.copy(focus).add(this.sky.material.uniforms.sunPosition.value.clone().multiplyScalar(150));
    this.updateAltitudeEffects(t);
  }

  /** Atmospheric exit: thinner air dims the sky, haze and skylight; the globe and stars take over. */
  private updateAltitudeEffects(t: number) {
    const alt = Math.max(0, this.camera.position.y);
    const h = Math.max(0, alt - 200); // the ground-level look is unchanged below 200 m
    const air = Math.exp(-h / 8500); // relative air density (scale height about 8.5 km)
    const sunDir = this.sky.material.uniforms.sunPosition.value as THREE.Vector3;
    this.sky.position.copy(this.camera.position);
    this.sky.material.uniforms.rayleigh.value = this.skyBase.rayleigh * air;
    this.sky.material.uniforms.mieCoefficient.value = this.skyBase.mie * air;
    // The sky shader's own cloud deck is overhead only while the camera is below it.
    const sc = this.sky.material.uniforms.cloudCoverage;
    if (sc) {
      this.skyCloudBase ??= sc.value as number;
      sc.value = this.skyCloudBase * (1 - THREE.MathUtils.smoothstep(h, 1500, 4000));
    }
    this.sky.visible = alt < 80_000;
    // Haze (visibility) lives in the boundary layer: it thins faster than the air itself.
    if (this.scene.fog) (this.scene.fog as THREE.FogExp2).density = this.fogBase * Math.exp(-h / 2000);
    const b = this.lightBase;
    this.sun.intensity = THREE.MathUtils.lerp(3.2 * b.day, b.sun, air);
    this.hemi.intensity = b.hemi * air + 0.03 * (1 - air);
    const nearSite = alt < 30_000;
    for (const o of this.worldObjects) o.visible = nearSite;
    if (this.rain) this.rain.visible = alt < 2500;
    if (nearSite) this.clouds.visible = alt < 2500; // above the local cloud deck the global cloud layer takes over
    this.earth.update(this.camera, alt, sunDir, t, b.day);
    const inSpace = alt > 40_000;
    if (inSpace !== this.envInSpace) {
      this.envInSpace = inSpace;
      const env = inSpace ? this.envMaps.space : this.envMaps.air;
      const swap = (o: THREE.Object3D) =>
        o.traverse((c) => {
          const mesh = c as THREE.Mesh;
          if (!mesh.isMesh) return;
          for (const m of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) if ((m as THREE.MeshStandardMaterial).envMap) (m as THREE.MeshStandardMaterial).envMap = env;
        });
      for (const m of this.envMaterials) m.envMap = env;
      for (const f of this.fairingOut) swap(f.obj);
      if (this.payloadOut) swap(this.payloadOut.obj);
      for (const d of this.detachedGroups) swap(d.group);
    }
  }

  private loop = () => {
    if (this.disposed) return;
    this.raf = requestAnimationFrame(this.loop);
    const dt = Math.min(0.05, this.clock.getDelta());
    const t = this.clock.elapsedTime;
    this.updateCharacter(dt);
    this.updateFlight(dt);
    this.updateSmoke(dt);
    this.animateEnvironment(dt, t);
    this.updateCamera(dt);
    this.renderer.render(this.scene, this.camera);
  };

  private onResize = () => {
    const w = this.container.clientWidth;
    const h = this.container.clientHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
  };

  resize() {
    this.onResize();
  }

  dispose() {
    this.disposed = true;
    cancelAnimationFrame(this.raf);
    window.removeEventListener("keydown", this.onKeyDown);
    window.removeEventListener("keyup", this.onKeyUp);
    window.removeEventListener("mousemove", this.onMouseMove);
    window.removeEventListener("mouseup", this.onMouseUp);
    window.removeEventListener("resize", this.onResize);
    document.removeEventListener("pointerlockchange", this.onLockChange);
    this.renderer.domElement.removeEventListener("contextmenu", this.onContextMenu);
    this.renderer.domElement.removeEventListener("dblclick", this.onDoubleClick);
    this.earth.dispose();
    this.orbit.dispose();
    this.renderer.dispose();
    this.renderer.domElement.remove();
  }
}
