"use client";

import dynamic from "next/dynamic";

import type { GlobeProps } from "./GlobeView";

// Cesium touches `window` at import time, and must know where its static
// assets live before it loads, so the viewer is client-only.
const GlobeView = dynamic(
  async () => {
    (window as unknown as { CESIUM_BASE_URL: string }).CESIUM_BASE_URL = "/cesium";
    return import("./GlobeView");
  },
  {
    ssr: false,
    loading: () => <div className="grid h-full place-items-center text-slate-400">Loading globe…</div>,
  },
);

export default function Globe(props: GlobeProps) {
  return <GlobeView {...props} />;
}
