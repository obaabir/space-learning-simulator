"use client";

import Link from "next/link";
import { useState } from "react";

import { CHAPTERS, type Chapter } from "@/lib/story";

import InterceptChapter from "./InterceptChapter";
import SignalChapter from "./SignalChapter";
import ThawChapter from "./ThawChapter";
import ThirstChapter from "./ThirstChapter";

function Interactive({ chapter }: { chapter: Chapter }) {
  switch (chapter.kind) {
    case "thaw":
      return <ThawChapter />;
    case "signal":
      return <SignalChapter />;
    case "thirst":
      return <ThirstChapter />;
    case "intercept":
      return <InterceptChapter />;
    default:
      return null;
  }
}

export default function StoryCampaign() {
  const [index, setIndex] = useState(0);
  const chapter = CHAPTERS[index];

  return (
    <div className="flex min-h-dvh flex-col bg-slate-950 text-slate-100">
      <header className="flex flex-wrap items-center gap-3 border-b border-slate-800 px-4 py-2">
        <div>
          <h1 className="text-sm font-semibold">The Thaw · Story Campaign</h1>
          <p className="text-xs text-slate-400">The story is fiction. The physics is real and tested.</p>
        </div>
        <Link href="/" className="ml-auto rounded-md border border-slate-700 px-3 py-1 text-xs text-slate-300 hover:bg-slate-800">
          Mission designer →
        </Link>
      </header>

      <div className="flex min-h-0 flex-1 flex-col md:flex-row">
        <nav className="shrink-0 border-b border-slate-800 p-3 md:w-60 md:border-b-0 md:border-r">
          <ol className="flex gap-1 overflow-x-auto md:flex-col">
            {CHAPTERS.map((c, i) => (
              <li key={c.id}>
                <button
                  type="button"
                  onClick={() => setIndex(i)}
                  className={`w-full whitespace-nowrap rounded-md px-3 py-2 text-left text-xs ${
                    i === index ? "bg-amber-600 text-white" : "text-slate-300 hover:bg-slate-800"
                  }`}
                >
                  <span className="mr-2 font-mono opacity-70">{c.number}</span>
                  {c.title}
                  {c.kind !== "narrative" && <span className="ml-2 text-[10px] opacity-70">◆ sim</span>}
                </button>
              </li>
            ))}
          </ol>
        </nav>

        <main className="min-w-0 flex-1 space-y-5 overflow-y-auto p-5">
          <article className="max-w-3xl space-y-3">
            <h2 className="text-2xl font-semibold">
              <span className="mr-3 font-mono text-amber-400">{chapter.number}</span>
              {chapter.title}
            </h2>
            {chapter.story.map((p, i) => (
              <p key={i} className="leading-relaxed text-slate-200">
                {p}
              </p>
            ))}
            {chapter.science && (
              <p className="rounded-md border-l-2 border-amber-500 bg-amber-950/20 px-3 py-2 text-sm text-amber-100">
                <span className="mr-2 text-xs font-semibold uppercase tracking-wider text-amber-400">Real science</span>
                {chapter.science}
              </p>
            )}
          </article>

          <Interactive key={chapter.id} chapter={chapter} />

          <div className="flex justify-between pt-2">
            <button
              type="button"
              disabled={index === 0}
              onClick={() => setIndex(index - 1)}
              className="rounded-md border border-slate-700 px-3 py-1.5 text-xs text-slate-300 enabled:hover:bg-slate-800 disabled:opacity-30"
            >
              ← Previous
            </button>
            <button
              type="button"
              disabled={index === CHAPTERS.length - 1}
              onClick={() => setIndex(index + 1)}
              className="rounded-md bg-amber-600 px-3 py-1.5 text-xs text-white enabled:hover:bg-amber-500 disabled:opacity-30"
            >
              Next chapter →
            </button>
          </div>
        </main>
      </div>
    </div>
  );
}
