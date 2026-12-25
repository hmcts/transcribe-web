"use client";

import { Pause, Play } from "lucide-react";
import AnimatedMicrophone from "@/components/audio/animated-microphone";
import RecordStatusRow from "@/components/audio/recording/record-status-row";
import { Button } from "@/components/ui/button";
import cn from "@/lib/utils";
import type { Dictation } from "./use-dictation";

/**
 * The buttons that choose the section dictated into. Moved unchanged out of the `/record`
 * layout so the hearing workspace draws the same control.
 */
export function SectionTabs({ dictation }: { dictation: Dictation }) {
  const { dictationSections, activeSection, setActiveSection } = dictation;
  return (
    <div
      role="group"
      aria-label="Transcript section"
      className="inline-flex h-10 max-w-full overflow-x-auto rounded-md border border-border bg-muted p-1"
    >
      {dictationSections.map(({ key: section, ...config }) => {
        return (
          <button
            key={section}
            type="button"
            aria-pressed={activeSection === section}
            onClick={() => setActiveSection(section)}
            className={cn(
              "relative z-0 inline-flex h-full min-w-[72px] items-center justify-center gap-1 whitespace-nowrap rounded-sm px-2 text-xs font-medium transition-colors focus-visible:z-10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring focus-visible:ring-offset-0 sm:min-w-[120px] sm:gap-1.5 sm:px-3 sm:text-sm",
              activeSection === section
                ? "bg-background text-neutral-950 shadow-sm dark:bg-neutral-950 dark:text-neutral-50"
                : "text-neutral-800 hover:bg-neutral-200 hover:text-neutral-950 dark:text-neutral-100 dark:hover:bg-neutral-800 dark:hover:text-neutral-50"
            )}
          >
            <span
              className={cn(
                "size-2 rounded-full",
                config.color,
                activeSection === section ? "animate-pulse" : "opacity-60"
              )}
            />
            <span className="truncate font-medium">{config.label}</span>
          </button>
        );
      })}
    </div>
  );
}

/**
 * The record/pause control with the capture and save status beside it. Moved unchanged out of
 * the `/record` layout.
 */
export function RecordingControl({ dictation }: { dictation: Dictation }) {
  const {
    isCapturingSpeechNow,
    isRecordingActive,
    setIsRecordingActive,
    speechStatusLabel,
    saveStatus,
  } = dictation;
  return (
    <div className="flex items-center gap-2 sm:gap-3">
      <div className="flex size-8 shrink-0 items-center justify-center">
        {/* Driven by whether speech is actually being captured, never by
            intent alone â€” the struck-through mic is the honest state while the
            SDK session is down (DIAAT-297). */}
        <AnimatedMicrophone size={28} isActive={isCapturingSpeechNow} />
      </div>
      <Button
        onClick={() => setIsRecordingActive((active) => !active)}
        variant="outline"
        className="w-min border-border hover:bg-accent focus-visible:ring-inset focus-visible:ring-offset-0"
      >
        {isRecordingActive ? (
          <Pause className="size-4" />
        ) : (
          <Play className="size-4" />
        )}
        {isRecordingActive ? "Pause recording" : "Start recording"}
      </Button>
      {/* Capture state and save state are one row and one live region: they
          answer a single question between them, and DIAAT-296 asked for the
          "last saved at" to sit with the DIAAT-297 capture status rather than
          becoming a second widget. */}
      <RecordStatusRow
        speechLabel={speechStatusLabel}
        isCapturing={isCapturingSpeechNow}
        saveStatus={saveStatus}
      />
    </div>
  );
}
