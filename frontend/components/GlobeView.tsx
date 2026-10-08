"use client";

// CesiumJS renders what the physics core computed; it never computes physics
// itself (CLAUDE.md §5.2). Imagery comes only from NASA GIBS via the backend
// proxy: no Cesium ion, no commercial map keys (CLAUDE.md §5.5).

import * as Cesium from "cesium";
import { useEffect, useRef } from "react";

import type { MissionResult } from "@/lib/types";

const OUTCOME_COLOR: Record<string, Cesium.Color> = {
  success: Cesium.Color.LIME,
  cloud_obscured: Cesium.Color.ORANGE,
  rain_obscured: Cesium.Color.ORANGE,
  target_in_darkness: Cesium.Color.MEDIUMPURPLE,
  power_safe_mode: Cesium.Color.RED,
};

function gibs(layer: string, date: string, maximumLevel: number) {
  return new Cesium.UrlTemplateImageryProvider({
    url: `/api/gibs/tiles/${layer}/${date}/{z}/{y}/{x}`,
    tilingScheme: new Cesium.WebMercatorTilingScheme(),
    maximumLevel,
    credit: new Cesium.Credit("Imagery: NASA GIBS / EOSDIS"),
  });
}

export interface GlobeProps {
  result: MissionResult | null;
  epochIso: string;
  imageryDate: string;
  showPrecipitation: boolean;
  dayNight: boolean;
}

export default function GlobeView({ result, epochIso, imageryDate, showPrecipitation, dayNight }: GlobeProps) {
  const container = useRef<HTMLDivElement>(null);
  const viewerRef = useRef<Cesium.Viewer | null>(null);
  const precipRef = useRef<Cesium.ImageryLayer | null>(null);

  // Create the viewer once.
  useEffect(() => {
    if (!container.current) return;
    const viewer = new Cesium.Viewer(container.current, {
      baseLayer: false,
      baseLayerPicker: false,
      geocoder: false,
      homeButton: false,
      navigationHelpButton: false,
      sceneModePicker: true,
      fullscreenButton: false,
      infoBox: false,
      selectionIndicator: false,
      terrainProvider: new Cesium.EllipsoidTerrainProvider(),
    });
    // Position-based (not rectangle-based) so the view is right even if the
    // canvas has not been laid out yet.
    viewer.camera.setView({ destination: Cesium.Cartesian3.fromDegrees(91.8, 21.5, 6_500_000) });
    viewer.entities.add({
      name: "Sylhet Basin AOI",
      rectangle: {
        coordinates: Cesium.Rectangle.fromDegrees(91.0, 24.0, 92.6, 25.3),
        material: Cesium.Color.YELLOW.withAlpha(0.15),
        outline: true,
        outlineColor: Cesium.Color.YELLOW,
        height: 0,
      },
    });
    viewerRef.current = viewer;
    if (process.env.NODE_ENV === "development") {
      (window as unknown as { __viewer?: Cesium.Viewer }).__viewer = viewer;
    }
    return () => {
      viewer.destroy();
      viewerRef.current = null;
      precipRef.current = null;
    };
  }, []);

  // Base imagery for the scenario date (MODIS true colour shows the monsoon clouds).
  useEffect(() => {
    const viewer = viewerRef.current;
    if (!viewer) return;
    const layers = viewer.imageryLayers;
    const base = layers.length > 0 ? layers.get(0) : null;
    if (base && base !== precipRef.current) layers.remove(base);
    layers.add(new Cesium.ImageryLayer(gibs("MODIS_Terra_CorrectedReflectance_TrueColor", imageryDate, 9)), 0);
  }, [imageryDate]);

  // Day/night terminator from the Sun position at the clock time.
  useEffect(() => {
    if (viewerRef.current) viewerRef.current.scene.globe.enableLighting = dayNight;
  }, [dayNight]);

  // IMERG precipitation overlay.
  useEffect(() => {
    const viewer = viewerRef.current;
    if (!viewer) return;
    if (precipRef.current) {
      viewer.imageryLayers.remove(precipRef.current);
      precipRef.current = null;
    }
    if (showPrecipitation) {
      const layer = new Cesium.ImageryLayer(gibs("IMERG_Precipitation_Rate", imageryDate, 6), { alpha: 0.75 });
      viewer.imageryLayers.add(layer);
      precipRef.current = layer;
    }
  }, [showPrecipitation, imageryDate]);

  // Mission geometry.
  useEffect(() => {
    const viewer = viewerRef.current;
    if (!viewer) return;
    const owned = viewer.entities.values.filter((e) => e.name?.startsWith("mission:"));
    owned.forEach((e) => viewer.entities.remove(e));
    if (!result || result.samples.length < 2) return;

    const start = Cesium.JulianDate.fromIso8601(epochIso);
    const samples = result.samples;
    const stop = Cesium.JulianDate.addSeconds(start, samples[samples.length - 1].t, new Cesium.JulianDate());
    const period = result.summary.period_min * 60;

    const position = new Cesium.SampledPositionProperty();
    position.setInterpolationOptions({
      interpolationAlgorithm: Cesium.LagrangePolynomialApproximation,
      interpolationDegree: 5,
    });
    const ground: Cesium.Cartesian3[] = [];
    for (const s of samples) {
      const when = Cesium.JulianDate.addSeconds(start, s.t, new Cesium.JulianDate());
      position.addSample(when, Cesium.Cartesian3.fromDegrees(s.lon_deg, s.lat_deg, s.alt_km * 1000));
      ground.push(Cesium.Cartesian3.fromDegrees(s.lon_deg, s.lat_deg, 0));
    }

    viewer.entities.add({
      name: "mission:spacecraft",
      availability: new Cesium.TimeIntervalCollection([new Cesium.TimeInterval({ start, stop })]),
      position,
      point: { pixelSize: 9, color: Cesium.Color.WHITE, outlineColor: Cesium.Color.DODGERBLUE, outlineWidth: 2 },
      path: {
        leadTime: period / 2,
        trailTime: period / 2,
        width: 1.5,
        material: Cesium.Color.DODGERBLUE.withAlpha(0.8),
      },
    });
    viewer.entities.add({
      name: "mission:ground-track",
      polyline: { positions: ground, width: 1, material: Cesium.Color.WHITE.withAlpha(0.35), arcType: Cesium.ArcType.NONE },
    });

    // Highlight each pass over the AOI, coloured by imaging outcome.
    result.passes.forEach((p, i) => {
      const seg = samples
        .filter((s) => s.t >= p.t_start - 60 && s.t <= p.t_end + 60)
        .map((s) => Cesium.Cartesian3.fromDegrees(s.lon_deg, s.lat_deg, 0));
      if (seg.length < 2) return;
      viewer.entities.add({
        name: `mission:pass-${i}`,
        polyline: { positions: seg, width: 5, material: OUTCOME_COLOR[p.outcome] ?? Cesium.Color.WHITE },
      });
    });

    const clock = viewer.clock;
    clock.startTime = start.clone();
    clock.stopTime = stop.clone();
    clock.currentTime = start.clone();
    clock.clockRange = Cesium.ClockRange.LOOP_STOP;
    clock.multiplier = 120;
    clock.shouldAnimate = true;
    viewer.timeline?.zoomTo(start, stop);
  }, [result, epochIso]);

  return <div ref={container} className="h-full w-full" />;
}
