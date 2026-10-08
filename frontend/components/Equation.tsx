"use client";

import katex from "katex";
import { useMemo } from "react";

/** Renders a LaTeX equation emitted by the physics core. */
export default function Equation({ tex, block = false }: { tex: string; block?: boolean }) {
  const html = useMemo(
    () => katex.renderToString(tex, { displayMode: block, throwOnError: false, strict: "ignore" }),
    [tex, block],
  );
  return <span className={block ? "block overflow-x-auto py-1" : ""} dangerouslySetInnerHTML={{ __html: html }} />;
}
