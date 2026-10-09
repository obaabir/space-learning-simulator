"use client";

import dynamic from "next/dynamic";

// Three.js and the WASM core need the browser: no server-side rendering.
const RocketGame = dynamic(() => import("./RocketGame"), {
  ssr: false,
  loading: () => <div className="grid h-dvh place-items-center bg-black text-slate-400">Loading launch facility…</div>,
});

export default function RocketGameLoader() {
  return <RocketGame />;
}
