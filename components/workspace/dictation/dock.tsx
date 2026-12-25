"use client";

import { ArrowRight, Copy } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useRef, useState } from "react";
import { useMicrophoneLevel } from "@/components/audio/animated-microphone";
import { DICTATION_SWITCHED_OFF_ID } from "@/components/flags/dictation-switched-off";
import { Button } from "@/components/ui/button";
import { DOCK_COPY_TEXT_SLOT } from "@/components/workspace/dictation/clear-dictation-dialog";
import { useDictationContext } from "@/components/workspace/dictation/dictation-context";
import { useRecordingLeaveGuard } from "@/components/workspace/dictation/recording-leave-guard";
import type { Dictation } from "@/components/workspace/dictation/use-dictation";
import { useWorkspace } from "@/components/workspace/workspace-context";
import { ROUTES } from "@/lib/routes";
import { useDockHeight } from "@/lib/shell/dock-height";
import cn from "@/lib/utils";
import { useDecisionTab, useDictationEnabled } from "@/providers/runtime-flags";

/** Bars in the level meter (prototype line 2771). */
export const METER_BARS = 14;
/** A bar's height when nothing is being captured, and its tallest, in px. */
const BAR_MIN_PX = 4;
const BAR_MAX_PX = 24;
/** The meter moves on every third animation frame (about 20 bars a second). */
const FRAMES_PER_BAR = 3;
/** The gap kept between the words being dictated and the top of the dock (prototype line 2815). */
export const CARET_GAP_PX = 16;
const DICTATION_OFF_REASON_ID = "dock-dictation-off-reason";

/** Seconds as `mm:ss` (minutes keep counting past 59 rather than wrapping to an hour). */
export function formatElapsed(totalSeconds: number): string {
  const seconds = Math.max(0, Math.floor(totalSeconds));
  const minutes = Math.floor(seconds / 60);
  return `${String(minutes).padStart(2, "0")}:${String(seconds % 60).padStart(2, "0")}`;
}

/**
 * What the dock's one status line says, and whether it is a warning (shown in red with words, so
 * never by colour alone). `speechLabel` is the live label (DIAAT-297): null when not recording.
 * Section is named while words are going (or about to go) into it, not while the session is down.
 */
export function dockStatus({
  isRecordingActive,
  hasStarted,
  speechLabel,
  section,
}: {
  isRecordingActive: boolean;
  hasStarted: boolean;
  speechLabel: string | null;
  /** The section being dictated into; null when the template has one box to dictate into. */
  section: string | null;
}): { text: string; warning: boolean } {
  if (!isRecordingActive) {
    return { text: hasStarted ? "Paused" : "Not recording", warning: false };
  }
  const label = speechLabel ?? "Starting…";
  const warning = /not recording/i.test(label);
  return {
    text: section && !warning ? `${label} · into ${section}` : label,
    warning,
  };
}

/**
 * Time spent recording, in whole seconds: it runs while speech is actually being captured and
 * holds while paused or while the session is down, so it never claims time the session did not
 * record. `reset` starts again (the dictation was cleared).
 */
export function useRecordingClock(running: boolean): {
  seconds: number;
  reset: () => void;
} {
  const [seconds, setSeconds] = useState(0);
  const bankedMs = useRef(0);
  useEffect(() => {
    if (!running) return;
    const startedAt = Date.now();
    const banked = bankedMs.current;
    const update = () => {
      bankedMs.current = banked + (Date.now() - startedAt);
      setSeconds(Math.floor(bankedMs.current / 1000));
    };
    const timer = setInterval(update, 250);
    return () => {
      clearInterval(timer);
      update();
    };
  }, [running]);
  const reset = useCallback(() => {
    bankedMs.current = 0;
    setSeconds(0);
  }, []);
  return { seconds, reset };
}

/** The 14-bar level meter. Decorative (`aria-hidden`); it writes bar heights straight to the DOM. */
function LevelMeter({ capturing }: { capturing: boolean }) {
  const bars = useRef<(HTMLElement | null)[]>([]);
  const history = useRef<number[]>(Array(METER_BARS).fill(0));
  const frames = useRef(0);

  const draw = useCallback(() => {
    history.current.forEach((level, index) => {
      const bar = bars.current[index];
      if (bar) {
        bar.style.height = `${Math.round(BAR_MIN_PX + level * (BAR_MAX_PX - BAR_MIN_PX))}px`;
      }
    });
  }, []);

  // 4 px bars when nothing is captured: the meter never looks as if it records when the session
  // has failed.
  useEffect(() => {
    if (capturing) return;
    history.current = Array(METER_BARS).fill(0);
    frames.current = 0;
    draw();
  }, [capturing, draw]);

  useMicrophoneLevel(capturing, (level) => {
    frames.current += 1;
    if (frames.current % FRAMES_PER_BAR !== 0) return;
    history.current = [...history.current.slice(1), level];
    draw();
  });

  return (
    <div
      aria-hidden="true"
      data-testid="dock-meter"
      className="flex h-6 items-center gap-[2.5px]"
    >
      {Array.from({ length: METER_BARS }, (_, index) => (
        <i
          key={index}
          ref={(element) => {
            bars.current[index] = element;
          }}
          style={{ height: BAR_MIN_PX }}
          className="block w-[3px] rounded-[3px] bg-[var(--bn-rec,#c8271d)] motion-safe:transition-[height] motion-safe:duration-100"
        />
      ))}
    </div>
  );
}

/**
 * Keep the words being dictated above the dock: when the end of the transcript has gone under it,
 * scroll the page just far enough to leave `CARET_GAP_PX` clear (prototype line 2815). The page's
 * `scroll-padding-bottom` (which counts `--dock-h`) does the same for a focused control.
 */
function useKeepTailAboveDock(
  dockRef: React.RefObject<HTMLElement | null>,
  active: boolean,
  wordCount: number
) {
  // biome-ignore lint/correctness/useExhaustiveDependencies: runs when words arrive
  useEffect(() => {
    if (!active) return;
    const dock = dockRef.current;
    const tail = document.querySelector("[data-transcript-tail]");
    if (!dock || !tail) return;
    const room = dock.getBoundingClientRect().top - CARET_GAP_PX;
    const bottom = tail.getBoundingClientRect().bottom;
    if (bottom > room)
      window.scrollBy({ top: bottom - room, behavior: "instant" });
  }, [active, wordCount, dockRef]);
}

/**
 * The one floating dictation dock of the hearing workspace (DIAAT-558, S-3.11), in place of the
 * record page's footer controls. It is drawn for Notes and for Details on `/hearing/current`, so
 * a recording that carries on while the judge is on Details can still be paused and watched.
 *
 * Contents, in order: Record / Pause / Resume, a level meter, the time, one status line (the
 * dock's only live region, so capture and save never announce twice), then "See the decision"
 * or, with no hearing form, Copy text and Clear dictation. Submit is in the header, not here.
 *
 * Fixed at the bottom of the main column. Its height is published as `--dock-h` (see
 * `useDockHeight`), which the footer, the page's `scroll-padding-bottom`, the toasts and the
 * status banners already add, so it never covers text, a focused control or the footer.
 */
export function DictationDock({
  dictation,
  onDecision = false,
}: {
  dictation: Dictation;
  /** The Decision tab is the one on show: no link to it. */
  onDecision?: boolean;
}) {
  const {
    isRecordingActive,
    setIsRecordingActive,
    isCapturingSpeechNow,
    speechStatusLabel,
    saveStatus,
    dictationSections,
    activeSection,
    hasSectionChoice,
    hasHearingForm,
    hasDictation,
    wordCount,
  } = dictation;
  const context = useDictationContext();
  const hearingId = useWorkspace()?.hearingId ?? "current";
  const dictationEnabled = useDictationEnabled();
  const decisionTab = useDecisionTab();

  const dockRef = useRef<HTMLDivElement | null>(null);
  useDockHeight(dockRef);

  const { seconds, reset } = useRecordingClock(isCapturingSpeechNow);

  // Started once: from then on the control says Resume, and the status says Paused.
  const [hasStarted, setHasStarted] = useState(false);
  useEffect(() => {
    if (isRecordingActive) setHasStarted(true);
  }, [isRecordingActive]);
  // The dictation was cleared or discarded: a new one starts at nothing.
  const hadDictation = useRef(false);
  useEffect(() => {
    if (hasDictation) {
      hadDictation.current = true;
      return;
    }
    if (!hadDictation.current || isRecordingActive) return;
    hadDictation.current = false;
    setHasStarted(false);
    reset();
  }, [hasDictation, isRecordingActive, reset]);

  useKeepTailAboveDock(dockRef, isCapturingSpeechNow, wordCount);

  const { dialog } = useRecordingLeaveGuard({
    isRecordingActive,
    pause: useCallback(
      () => setIsRecordingActive(false),
      [setIsRecordingActive]
    ),
  });

  const section = (
    dictationSections.find((s) => s.key === activeSection) ??
    dictationSections[0]
  ).label;
  // With one box there is no choice to name: "dictation", not "dictation into Background".
  const named = hasSectionChoice ? section : null;
  const status = dockStatus({
    isRecordingActive,
    hasStarted,
    speechLabel: speechStatusLabel,
    section: named,
  });

  // Off: Record cannot start one, but a recording already under way can always be paused.
  const switchedOff = !dictationEnabled && !isRecordingActive;
  const toggle = () => {
    if (switchedOff) {
      const banner = document.getElementById(DICTATION_SWITCHED_OFF_ID);
      banner?.scrollIntoView({ block: "nearest" });
      banner?.focus();
      return;
    }
    setIsRecordingActive((active) => !active);
  };

  const recordLabel = isRecordingActive
    ? "Pause"
    : hasStarted
      ? "Resume"
      : "Record";

  return (
    <>
      <div
        ref={dockRef}
        role="region"
        aria-label="Dictation controls"
        data-slot="dictation-dock"
        // Centred on the main column: `--ask-w` is the width Ask takes beside it (0 until Ask ships).
        style={{
          left: "calc((100% - var(--ask-w, 0px)) / 2)",
          maxWidth: "calc(100% - var(--ask-w, 0px) - 32px)",
        }}
        // Up to 760 px the dock spans the width (left and right 16 px, safe-area aware) and its
        // status text wraps, so it is never wider than the screen or a line cut off (AC-X10). The
        // inline `left` and `max-width` above are for the wider layout: `!` beats them here.
        className="fixed bottom-4 z-30 flex min-[761px]:w-max -translate-x-1/2 flex-wrap items-center justify-center gap-x-3.5 gap-y-2 max-[761px]:gap-x-2.5 rounded-[28px] border border-border bg-background px-2.5 py-2 shadow-lg max-[761px]:bottom-[max(1rem,env(safe-area-inset-bottom))] max-[761px]:right-4! max-[761px]:left-4! max-[761px]:max-w-none! max-[761px]:translate-x-0 max-[761px]:justify-start max-[761px]:rounded-2xl"
      >
        <Button
          type="button"
          aria-disabled={switchedOff ? true : undefined}
          aria-describedby={switchedOff ? DICTATION_OFF_REASON_ID : undefined}
          onClick={toggle}
          className={cn(
            "h-11 min-w-11 gap-2.5 rounded-full pr-5 pl-3.5 text-[15px] font-semibold",
            // The Button's default variant sets an accent hover under `.bn`, which the plain
            // `hover:` here would not beat (same specificity, and a different variant, so
            // tailwind-merge keeps both). The `[.bn_&]:hover:` twins replace it: Pause stays
            // foreground-on-background (readable in light and dark), Record stays red.
            isRecordingActive
              ? "bg-foreground text-background hover:bg-foreground/90 [.bn_&]:hover:bg-foreground/90"
              : "bg-[var(--bn-rec,#c8271d)] text-white hover:bg-[var(--bn-rec-hover,#a81f16)] [.bn_&]:hover:bg-[color:var(--bn-rec-hover,#a81f16)]"
          )}
        >
          <span
            aria-hidden="true"
            className={cn(
              "block size-[18px] shrink-0 bg-white motion-safe:transition-[border-radius,transform]",
              isRecordingActive
                ? "scale-75 rounded-[4px] bg-[var(--bn-rec,#c8271d)]"
                : "rounded-full"
            )}
          />
          {/* The visible word first, then where it dictates (a space after the word, not before
              the hidden text, so the name reads "Record dictation into Facts" in every browser). */}
          {`${recordLabel} `}
          <span className="sr-only">
            dictation{named ? ` into ${named}` : ""}
          </span>
        </Button>
        {switchedOff ? (
          <span id={DICTATION_OFF_REASON_ID} className="sr-only">
            Dictation has been switched off
          </span>
        ) : null}

        <LevelMeter capturing={isCapturingSpeechNow} />

        <span
          role="timer"
          aria-label="Recording time"
          className="min-w-[52px] font-mono text-sm tabular-nums"
        >
          {formatElapsed(seconds)}
        </span>

        {/* The dock's one live region (as RecordStatusRow is the record page's): the capture
            state and the save state together, so two regions never interleave. */}
        <span
          role="status"
          aria-live="polite"
          data-testid="dock-status"
          className="flex min-w-0 flex-wrap items-center gap-x-1.5 pr-1.5 text-[13px] max-[761px]:basis-full"
        >
          <span
            data-testid="speech-status-label"
            data-tone={status.warning ? "warning" : "ok"}
            className={cn(
              "font-semibold min-[761px]:whitespace-nowrap",
              status.warning
                ? "text-red-700 dark:text-red-400"
                : "text-foreground"
            )}
          >
            {status.text}
          </span>
          {saveStatus ? (
            <>
              <span aria-hidden="true" className="text-muted-foreground/60">
                &middot;
              </span>
              <span
                data-testid="save-status-label"
                data-tone={saveStatus.tone}
                className={cn(
                  "min-[761px]:whitespace-nowrap",
                  saveStatus.tone === "error"
                    ? "font-semibold text-red-700 dark:text-red-400"
                    : "text-muted-foreground"
                )}
              >
                {saveStatus.label}
              </span>
            </>
          ) : null}
        </span>

        {hasHearingForm ? (
          decisionTab && !onDecision ? (
            <Button asChild variant="ghost" size="sm">
              <Link href={ROUTES.workspace(hearingId, "decision")}>
                See the decision
                <ArrowRight aria-hidden="true" />
              </Link>
            </Button>
          ) : null
        ) : context ? (
          <>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              data-slot={DOCK_COPY_TEXT_SLOT}
              onClick={() => void context.copyText()}
            >
              <Copy aria-hidden="true" />
              Copy text
            </Button>
            {context.hasCopiedText ? (
              <Button
                type="button"
                variant="ghost"
                size="sm"
                onClick={() => void context.clearDictation()}
              >
                Clear dictation
              </Button>
            ) : null}
          </>
        ) : null}
      </div>
      {dialog}
    </>
  );
}
