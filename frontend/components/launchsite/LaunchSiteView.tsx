"use client";

// CesiumJS scene for the fictional Corvane Gulf Launch Complex. The globe
// uses only open imagery (NASA GIBS Blue Marble, USGS orthoimagery via the
// backend proxy); every model is generated procedurally in the browser.

import * as Cesium from "cesium";
import { type RefObject, useEffect, useRef } from "react";

import { characterGlb, spawnState, step, WALK_SPEED, type WalkInput } from "@/lib/launchsite/character";
import { PLACEMENTS, type ModelKind, type Placement, SITE } from "@/lib/launchsite/company";
import * as models from "@/lib/launchsite/models";

export type SiteMode = "earth" | "site";

export interface LaunchSiteViewProps {
  mode: SiteMode;
  focus: string | null;
  onMarkerClick: () => void;
  onSelect: (id: string) => void;
  /** Third-person walking mode with the crew-member character. */
  walk: boolean;
  walkInput: RefObject<WalkInput>;
}

const MARKER_ID = "texas-marker";
/**
 * CesiumJS treats glTF +Z as "forward" (Model forwardAxis = Z), so at heading
 * 0 a model's +X points north. The walking character is authored facing +X,
 * so it gets this quarter turn to face its direction of travel. Site
 * placements keep their original orientation (glTF +X north, +Z east).
 */
const MODEL_HEADING_OFFSET = Math.PI / 2;
const ORIGIN = Cesium.Cartesian3.fromDegrees(SITE.lon, SITE.lat, 0);
const ENU = Cesium.Transforms.eastNorthUpToFixedFrame(ORIGIN);
// 10:30 local time (CDT) on a clear October morning: Sun in the south-east.
const SCENE_TIME = Cesium.JulianDate.fromIso8601("2026-10-08T15:30:00Z");

function local(east: number, north: number, up = 0) {
  return Cesium.Matrix4.multiplyByPoint(ENU, new Cesium.Cartesian3(east, north, up), new Cesium.Cartesian3());
}

const BUILDERS: Record<ModelKind, () => ArrayBuffer> = {
  halcyon: models.halcyonStack,
  meridian: () => models.meridian(true),
  padA: models.padA,
  padB: models.padB,
  tankFarm: models.tankFarm,
  landingZone: models.landingZone,
  campus: models.campus,
  shipOnStand: models.shipOnStand,
  recoveredBooster: () => models.meridian(true),
};

/** Label height above the model origin [m], just over each object's top. */
const LABEL_HEIGHT: Record<ModelKind, number> = {
  halcyon: 122,
  meridian: 70,
  padA: 28,
  padB: 95,
  tankFarm: 34,
  landingZone: 8,
  campus: 108,
  shipOnStand: 62,
  recoveredBooster: 8,
};

/** Camera framing per object: [height of interest, radius, pitch°]. */
const FRAMING: Record<ModelKind, [number, number, number?]> = {
  // Ground-level view looking up at the stack beside its tower.
  halcyon: [64, 42, 14],
  meridian: [35, 40],
  padA: [70, 110],
  padB: [40, 80],
  tankFarm: [15, 50],
  landingZone: [0, 60],
  campus: [40, 190],
  shipOnStand: [30, 40],
  recoveredBooster: [3, 35],
};

function pinImage(): string {
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="48" height="64" viewBox="0 0 48 64">
    <path d="M24 2C12 2 3 11 3 23c0 16 21 39 21 39s21-23 21-39C45 11 36 2 24 2z" fill="#f59e0b" stroke="#fff" stroke-width="3"/>
    <path d="M24 10l5 14h-3l1 10-3-4-3 4 1-10h-3z" fill="#fff"/></svg>`;
  return `data:image/svg+xml;base64,${btoa(svg)}`;
}

function vapourImage(): HTMLCanvasElement {
  const c = document.createElement("canvas");
  c.width = c.height = 64;
  const g = c.getContext("2d")!;
  const grad = g.createRadialGradient(32, 32, 0, 32, 32, 32);
  grad.addColorStop(0, "rgba(255,255,255,0.9)");
  grad.addColorStop(0.5, "rgba(245,248,252,0.35)");
  grad.addColorStop(1, "rgba(240,245,250,0)");
  g.fillStyle = grad;
  g.fillRect(0, 0, 64, 64);
  return c;
}

/** Cold oxygen boil-off venting from a fuelled vehicle: sinks and drifts downwind. */
function vent(viewer: Cesium.Viewer, p: Placement, height: number, radius: number, image: HTMLCanvasElement) {
  const wind = new Cesium.Cartesian3(2.5, 1.0, -1.2); // ENU m/s: sea breeze, heavy cold gas sinks
  const step = new Cesium.Cartesian3();
  return viewer.scene.primitives.add(
    new Cesium.ParticleSystem({
      image,
      modelMatrix: Cesium.Transforms.eastNorthUpToFixedFrame(local(p.east, p.north, (p.up ?? 0) + height)),
      emitter: new Cesium.CircleEmitter(radius),
      emissionRate: 40,
      startScale: 0.6,
      endScale: 3.5,
      minimumParticleLife: 2.5,
      maximumParticleLife: 5,
      minimumSpeed: 0.4,
      maximumSpeed: 1.5,
      imageSize: new Cesium.Cartesian2(2.5, 2.5),
      startColor: Cesium.Color.WHITE.withAlpha(0.22),
      endColor: Cesium.Color.WHITE.withAlpha(0),
      sizeInMeters: true,
      updateCallback: (particle: Cesium.Particle, dt: number) => {
        Cesium.Cartesian3.multiplyByScalar(wind, dt, step);
        Cesium.Cartesian3.add(particle.velocity, step, particle.velocity);
      },
    }),
  );
}

function road(viewer: Cesium.Viewer, pts: [number, number][], width: number, color: Cesium.Color) {
  viewer.entities.add({
    corridor: {
      positions: pts.map(([e, n]) => local(e, n, 0)),
      width,
      height: 0.15,
      material: color,
      cornerType: Cesium.CornerType.ROUNDED,
    },
    properties: { site: true },
  });
}

export default function LaunchSiteView({ mode, focus, onMarkerClick, onSelect, walk, walkInput }: LaunchSiteViewProps) {
  const container = useRef<HTMLDivElement>(null);
  const viewerRef = useRef<Cesium.Viewer | null>(null);
  const siteEntities = useRef<Cesium.Entity[]>([]);
  const siteParticles = useRef<Cesium.ParticleSystem[]>([]);
  const callbacks = useRef({ onMarkerClick, onSelect });
  useEffect(() => {
    callbacks.current = { onMarkerClick, onSelect };
  }, [onMarkerClick, onSelect]);

  useEffect(() => {
    if (!container.current) return;
    const viewer = new Cesium.Viewer(container.current, {
      baseLayer: false,
      baseLayerPicker: false,
      geocoder: false,
      homeButton: false,
      navigationHelpButton: false,
      sceneModePicker: false,
      fullscreenButton: false,
      infoBox: false,
      selectionIndicator: false,
      timeline: false,
      animation: false,
      shadows: true,
      terrainProvider: new Cesium.EllipsoidTerrainProvider(),
    });
    viewerRef.current = viewer;
    if (process.env.NODE_ENV === "development") (window as unknown as { __siteViewer?: Cesium.Viewer }).__siteViewer = viewer;

    viewer.clock.currentTime = SCENE_TIME.clone();
    viewer.clock.shouldAnimate = true; // keeps the vapour moving; 1 s per s
    viewer.clock.clockRange = Cesium.ClockRange.UNBOUNDED;
    const shadowMap = viewer.scene.shadowMap;
    shadowMap.softShadows = true;
    shadowMap.maximumDistance = 3000;
    shadowMap.size = 4096;
    viewer.scene.globe.depthTestAgainstTerrain = true;
    // Models cast shadows onto each other and onto their own concrete aprons,
    // but the globe must not receive them: on Intel UHD / ANGLE D3D11 the
    // shadow-receiving globe shader fails silently and the Earth disappears.
    viewer.scene.globe.shadows = Cesium.ShadowMode.DISABLED;

    viewer.imageryLayers.add(
      new Cesium.ImageryLayer(
        new Cesium.UrlTemplateImageryProvider({
          url: "/api/gibs/tiles/BlueMarble_ShadedRelief_Bathymetry/2004-08-01/{z}/{y}/{x}",
          tilingScheme: new Cesium.WebMercatorTilingScheme(),
          maximumLevel: 8,
          credit: new Cesium.Credit("NASA Blue Marble / GIBS"),
        }),
      ),
    );
    viewer.imageryLayers.add(
      new Cesium.ImageryLayer(
        new Cesium.UrlTemplateImageryProvider({
          url: "/api/usgs/imagery/{z}/{y}/{x}",
          tilingScheme: new Cesium.WebMercatorTilingScheme(),
          // USGS orthoimagery stops at z16 over rural Kenedy County; Cesium
          // upsamples beyond that.
          maximumLevel: 16,
          rectangle: Cesium.Rectangle.fromDegrees(-98.6, 25.8, -96.6, 27.6),
          credit: new Cesium.Credit("USDA, USGS The National Map: Orthoimagery"),
        }),
      ),
    );

    // Texas marker, visible from space.
    viewer.entities.add({
      id: MARKER_ID,
      position: ORIGIN,
      billboard: {
        image: pinImage(),
        verticalOrigin: Cesium.VerticalOrigin.BOTTOM,
        scale: 0.9,
        disableDepthTestDistance: Number.POSITIVE_INFINITY,
        distanceDisplayCondition: new Cesium.DistanceDisplayCondition(20_000, Number.POSITIVE_INFINITY),
      },
      label: {
        text: `${SITE.name}\nTexas · click to visit`,
        font: "600 14px system-ui, sans-serif",
        fillColor: Cesium.Color.WHITE,
        outlineColor: Cesium.Color.BLACK,
        outlineWidth: 3,
        style: Cesium.LabelStyle.FILL_AND_OUTLINE,
        verticalOrigin: Cesium.VerticalOrigin.TOP,
        pixelOffset: new Cesium.Cartesian2(0, 6),
        disableDepthTestDistance: Number.POSITIVE_INFINITY,
        distanceDisplayCondition: new Cesium.DistanceDisplayCondition(20_000, Number.POSITIVE_INFINITY),
      },
    });

    // Facility: roads, models, labels, vapour. Hidden until the marker is clicked.
    const asphalt = Cesium.Color.fromCssColorString("#3b3c3e");
    const gravel = Cesium.Color.fromCssColorString("#9a948a");
    road(viewer, [[-560, 40], [-200, 40], [100, 40], [150, 260], [230, 260]], 14, asphalt);
    road(viewer, [[150, 260], [150, -320], [240, -320]], 12, asphalt);
    road(viewer, [[150, -320], [150, -560], [60, -700]], 10, gravel);
    road(viewer, [[-720, -75], [-720, -160], [-900, -160]], 10, asphalt);
    const blobUrls: string[] = [];
    const built = new Map<ModelKind, string>();
    const entities: Cesium.Entity[] = viewer.entities.values.filter((e) => e.id !== MARKER_ID);

    for (const p of PLACEMENTS) {
      let url = built.get(p.kind);
      if (!url) {
        url = URL.createObjectURL(new Blob([BUILDERS[p.kind]()], { type: "model/gltf-binary" }));
        built.set(p.kind, url);
        blobUrls.push(url);
      }
      const position = local(p.east, p.north, p.up ?? 0);
      const hpr = new Cesium.HeadingPitchRoll(
        Cesium.Math.toRadians(p.headingDeg ?? 0),
        p.lying ? Cesium.Math.PI_OVER_TWO : 0,
        0,
      );
      entities.push(
        viewer.entities.add({
          id: p.id,
          name: p.label,
          position,
          orientation: Cesium.Transforms.headingPitchRollQuaternion(position, hpr),
          model: {
            uri: url,
            shadows: Cesium.ShadowMode.ENABLED,
            minimumPixelSize: 0,
          },
        }),
      );
      entities.push(
        viewer.entities.add({
          id: `${p.id}-label`,
          position: local(p.east, p.north, (p.up ?? 0) + LABEL_HEIGHT[p.kind]),
          label: {
            text: p.label,
            // Rendered at 2× and scaled down for crisp text.
            font: "600 28px system-ui, sans-serif",
            scale: 0.5,
            fillColor: Cesium.Color.WHITE,
            outlineColor: Cesium.Color.BLACK,
            outlineWidth: 3,
            style: Cesium.LabelStyle.FILL_AND_OUTLINE,
            showBackground: true,
            backgroundColor: Cesium.Color.fromCssColorString("#0f172acc"),
            backgroundPadding: new Cesium.Cartesian2(14, 8),
            // Only label nearby objects so distant labels don't pile up.
            distanceDisplayCondition: new Cesium.DistanceDisplayCondition(0, 900),
            disableDepthTestDistance: Number.POSITIVE_INFINITY,
          },
        }),
      );
    }
    siteEntities.current = entities;
    entities.forEach((e) => (e.show = false));

    const vapour = vapourImage();
    const meridianP = PLACEMENTS.find((p) => p.id === "meridian")!;
    // Halcyon is shown stacked but not yet fuelled (no venting).
    siteParticles.current = [vent(viewer, meridianP, 27, 2.1, vapour)];
    siteParticles.current.forEach((ps) => (ps.show = false));

    const handler = new Cesium.ScreenSpaceEventHandler(viewer.scene.canvas);
    handler.setInputAction((click: { position: Cesium.Cartesian2 }) => {
      const picked = viewer.scene.pick(click.position);
      const id = picked?.id instanceof Cesium.Entity ? picked.id.id : null;
      if (id === MARKER_ID) callbacks.current.onMarkerClick();
      else if (id) {
        const base = id.replace(/-label$/, "");
        if (PLACEMENTS.some((p) => p.id === base)) callbacks.current.onSelect(base);
      }
    }, Cesium.ScreenSpaceEventType.LEFT_CLICK);

    viewer.camera.setView({ destination: Cesium.Cartesian3.fromDegrees(-95, 24, 16_000_000) });

    return () => {
      handler.destroy();
      viewer.destroy();
      blobUrls.forEach((u) => URL.revokeObjectURL(u));
      viewerRef.current = null;
    };
  }, []);

  // Earth view ↔ site view.
  useEffect(() => {
    const viewer = viewerRef.current;
    if (!viewer) return;
    const atSite = mode === "site";
    siteEntities.current.forEach((e) => (e.show = atSite));
    siteParticles.current.forEach((p) => (p.show = atSite));
    if (!atSite) {
      viewer.camera.flyTo({ destination: Cesium.Cartesian3.fromDegrees(-95, 24, 16_000_000), duration: 3 });
    }
  }, [mode]);

  // Fly to the focused object (the Pad A rocket on arrival).
  useEffect(() => {
    const viewer = viewerRef.current;
    if (!viewer || mode !== "site" || walk) return;
    const p = PLACEMENTS.find((x) => x.id === (focus ?? "halcyon"));
    if (!p) return;
    const [h, r, pitch = -12] = FRAMING[p.kind];
    const sphere = new Cesium.BoundingSphere(local(p.east, p.north, (p.up ?? 0) + h), r);
    viewer.camera.flyToBoundingSphere(sphere, {
      // Look north-west so the morning Sun (south-east) lights the scene.
      offset: new Cesium.HeadingPitchRange(Cesium.Math.toRadians(-40), Cesium.Math.toRadians(pitch), r * 5.5),
      duration: focus ? 2.5 : 5,
    });
  }, [mode, focus, walk]);

  // Walking: animated character, third-person follow camera, drag to look,
  // wheel to zoom. Cesium's own camera controls are off meanwhile.
  useEffect(() => {
    const viewer = viewerRef.current;
    if (!viewer || mode !== "site" || !walk) return;
    let disposed = false;
    let model: Cesium.Model | null = null;
    let playing: "idle" | "walk" | "run" | null = null;
    let state = spawnState();
    let camHeading = state.heading + Math.PI / 2; // look the way the character faces
    let camPitch = Cesium.Math.toRadians(-14);
    let range = 7;
    // Drag/wheel set goals; the camera eases toward them every frame.
    let goalHeading = camHeading;
    let goalPitch = camPitch;
    let goalRange = range;

    viewer.camera.cancelFlight();
    const controller = viewer.scene.screenSpaceCameraController;
    controller.enableInputs = false;

    const url = URL.createObjectURL(new Blob([characterGlb()], { type: "model/gltf-binary" }));
    Cesium.Model.fromGltfAsync({ url, shadows: Cesium.ShadowMode.ENABLED }).then((m) => {
      if (disposed) {
        m.destroy();
        return;
      }
      model = viewer.scene.primitives.add(m);
    });

    if (process.env.NODE_ENV === "development") {
      (window as unknown as { __walker?: object }).__walker = { model: () => model, state: () => state };
    }

    const hpr = new Cesium.HeadingPitchRoll();
    let last = performance.now();
    const removeUpdate = viewer.scene.preUpdate.addEventListener(() => {
      const now = performance.now();
      const dt = Math.min(0.1, (now - last) / 1000);
      last = now;
      state = step(state, walkInput.current, camHeading, dt);
      if (model) {
        hpr.heading = state.heading + MODEL_HEADING_OFFSET;
        model.modelMatrix = Cesium.Transforms.headingPitchRollToFixedFrame(local(state.e, state.n, state.h), hpr);
        if (model.ready) {
          const want = state.speed < 0.1 ? "idle" : state.speed > WALK_SPEED * 1.2 ? "run" : "walk";
          if (want !== playing) {
            model.activeAnimations.removeAll();
            model.activeAnimations.add({
              name: want === "idle" ? "idle" : "walk",
              loop: Cesium.ModelAnimationLoop.REPEAT,
              multiplier: want === "run" ? 3.2 : 2,
            });
            playing = want;
          }
        }
      }
      const ease = 1 - Math.exp(-dt * 14);
      camHeading += (goalHeading - camHeading) * ease;
      camPitch += (goalPitch - camPitch) * ease;
      range += (goalRange - range) * ease;
      // Looking up: pull the camera in towards the character so it stays above ground.
      const boom = camPitch > 0 ? Math.min(range, Math.max(0.6, (1.5 - 0.35) / Math.sin(camPitch))) : range;
      viewer.camera.lookAt(
        local(state.e, state.n, state.h + 1.5),
        new Cesium.HeadingPitchRange(camHeading, camPitch, boom),
      );
    });

    const canvas = viewer.canvas;
    let drag: { x: number; y: number } | null = null;
    const onDown = (e: PointerEvent) => {
      drag = { x: e.clientX, y: e.clientY };
      try {
        canvas.setPointerCapture(e.pointerId); // keep rotating if the pointer leaves the canvas
      } catch {
        // pointer already released; window listeners still end the drag
      }
    };
    const onMove = (e: PointerEvent) => {
      if (!drag) return;
      goalHeading += (e.clientX - drag.x) * 0.005;
      goalPitch = Cesium.Math.clamp(goalPitch - (e.clientY - drag.y) * 0.004, -1.35, 1.22);
      drag = { x: e.clientX, y: e.clientY };
    };
    const onUp = () => (drag = null);
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      goalRange = Cesium.Math.clamp(goalRange * (e.deltaY > 0 ? 1.12 : 1 / 1.12), 2, 800);
    };
    canvas.addEventListener("pointerdown", onDown);
    window.addEventListener("pointermove", onMove);
    window.addEventListener("pointerup", onUp);
    window.addEventListener("pointercancel", onUp);
    canvas.addEventListener("wheel", onWheel, { passive: false });

    return () => {
      disposed = true;
      removeUpdate();
      canvas.removeEventListener("pointerdown", onDown);
      window.removeEventListener("pointermove", onMove);
      window.removeEventListener("pointerup", onUp);
      window.removeEventListener("pointercancel", onUp);
      canvas.removeEventListener("wheel", onWheel);
      if (!viewer.isDestroyed()) {
        controller.enableInputs = true;
        viewer.camera.lookAtTransform(Cesium.Matrix4.IDENTITY);
        if (model) viewer.scene.primitives.remove(model);
      }
      URL.revokeObjectURL(url);
    };
  }, [mode, walk, walkInput]);

  return <div ref={container} className="h-full w-full" />;
}
