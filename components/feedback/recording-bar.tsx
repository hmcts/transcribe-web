"use client";

import { Square, Trash2 } from "lucide-react";
import type React from "react";
import { useEffect, useRef } from "react";
import { formatDuration } from "@/components/feedback/screen-recording-panel";
import cn from "@/lib/utils";

/**
 * The bar under the header while the screen is being recorded for a report
 * (DIAAT-461): the time so far, the voice's level, Stop, and a button to throw
 * the recording away. It stays while the user moves around BenchNotes.
 */

const LEVEL_STEPS = [0.2, 0.4, 0.6, 0.8, 1];
// The bar sits 8px under the header: as much again below it.
const GAP_PX = 8;

function overlap(start: number, end: number, from: number, to: number) {
  return Math.max(0, Math.min(end, to) - Math.max(start, from));
}

/** At least half of `shown` is behind `bar`, across and down. */
function mostlyBehind(shown: DOMRect, bar: DOMRect): boolean {
  return (
    shown.width > 0 &&
    shown.height > 0 &&
    overlap(shown.left, shown.right, bar.left, bar.right) * 2 >= shown.width &&
    overlap(shown.top, shown.bottom, bar.top, bar.bottom) * 2 >= shown.height
  );
}

export function RecordingBar({
  seconds,
  level,
  withVoice,
  onStop,
  onDiscard,
  stopRef,
}: {
  seconds: number;
  level: number;
  withVoice: boolean;
  onStop: () => void;
  onDiscard: () => void;
  stopRef: React.Ref<HTMLButtonElement>;
}) {
  const barRef = useRef<HTMLElement>(null);

  // Nothing may be hidden behind the bar (WCAG 2.4.11): the page, and what
  // sticks to the window, start below it (--chrome-top, --pinned-top), and what
  // gets focus while mostly behind it is brought into view.
  useEffect(() => {
    const shown = barRef.current;
    if (!shown) return;
    const page = document.documentElement;
    const clear = () => {
      const below = `${Math.ceil(shown.getBoundingClientRect().bottom) + GAP_PX}px`;
      page.style.setProperty("--chrome-top", below);
      page.style.setProperty("--pinned-top", below);
    };
    clear();
    const resized =
      typeof ResizeObserver === "undefined" ? null : new ResizeObserver(clear);
    resized?.observe(shown);
    const reveal = (event: FocusEvent) => {
      const { target } = event;
      if (!(target instanceof HTMLElement) || shown.contains(target)) return;
      if (
        mostlyBehind(
          target.getBoundingClientRect(),
          shown.getBoundingClientRect()
        )
      ) {
        target.scrollIntoView({ block: "center" });
      }
    };
    document.addEventListener("focusin", reveal);
    return () => {
      resized?.disconnect();
      document.removeEventListener("focusin", reveal);
      page.style.removeProperty("--chrome-top");
      page.style.removeProperty("--pinned-top");
    };
  }, []);

  return (
    <section
      ref={barRef}
      aria-label="Recording your screen"
      className="fixed top-16 left-1/2 z-50 flex max-w-[calc(100vw-1rem)] -translate-x-1/2 flex-wrap items-center justify-center gap-x-3 gap-y-1 rounded-full bg-neutral-900 px-4 py-2 text-sm text-white shadow-lg"
    >
      <span
        aria-hidden="true"
        className="size-2.5 rounded-full bg-red-500 motion-safe:animate-pulse"
      />
      <span className="font-semibold">
        Recording{" "}
        <span className="font-mono font-normal tabular-nums">
          {formatDuration(seconds)}
        </span>
      </span>
      {withVoice && (
        <span aria-hidden="true" className="flex h-4 items-end gap-0.5">
          {LEVEL_STEPS.map((step) => (
            <span
              key={step}
              className={cn(
                "w-1 rounded-sm",
                level >= step - 0.2 ? "bg-green-400" : "bg-neutral-600"
              )}
              style={{ height: `${step * 100}%` }}
            />
          ))}
        </span>
      )}
      <span className="text-neutral-300">
        {withVoice ? "Voice on" : "No voice"}
      </span>
      <button
        ref={stopRef}
        type="button"
        onClick={onStop}
        aria-label="Stop recording"
        className="inline-flex h-8 items-center gap-1.5 rounded-full bg-white px-3 font-semibold text-neutral-900 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white focus-visible:ring-offset-2 focus-visible:ring-offset-neutral-900"
      >
        <Square className="size-3 fill-current" aria-hidden="true" />
        Stop
      </button>
      <button
        type="button"
        onClick={onDiscard}
        aria-label="Discard the recording"
        title="Discard the recording"
        className="inline-flex size-8 items-center justify-center rounded-full text-neutral-300 hover:bg-white/10 hover:text-white focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-white"
      >
        <Trash2 className="size-4" aria-hidden="true" />
      </button>
    </section>
  );
}
