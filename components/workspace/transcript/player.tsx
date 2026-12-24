"use client";

import { Pause, Play, SkipBack, SkipForward } from "lucide-react";
import { useId } from "react";
import { Button } from "@/components/ui/button";
import { formatClock, seekTargetForKey } from "@/lib/recording/player-time";

interface PlayerBarProps {
  duration: number;
  position: number;
  playing: boolean;
  onTogglePlay: () => void;
  onSeek: (time: number) => void;
  onSpeedChange: (speed: number) => void;
  /** Whether the word spoken now is highlighted as the audio plays (DIAAT-246). */
  syncHighlight: boolean;
  onToggleSyncHighlight: () => void;
}

const SPEEDS = [0.5, 1, 1.5, 2];

/**
 * The sticky player of the Transcript tab (DIAAT-557): Play or Pause, back and forward 10
 * seconds, a position slider, the time, the speed and the highlight choice. There is no
 * waveform (SD-9): the track is a plain progress bar, drawn from the position and nothing else.
 *
 * The skip buttons show "Back 10 seconds" and "Forward 10 seconds" and are named by that text, so
 * a voice user who says what they see reaches them (WCAG 2.5.3); the live player's longer names
 * ("Skip back 10 seconds") are gone, with no `aria-label` to drift from the text. The slider is new: the live bar had a bare `div` that took a click and nothing else.
 * Nothing needs a drag (AC-X4): a click on the track, the arrow keys and the skip buttons all
 * move the position.
 */
export function PlayerBar({
  duration,
  position,
  playing,
  onTogglePlay,
  onSeek,
  onSpeedChange,
  syncHighlight,
  onToggleSyncHighlight,
}: PlayerBarProps) {
  const speedId = useId();
  const highlightId = useId();
  const length = Math.max(0, duration);
  const now = Math.min(length, Math.max(0, position));
  const fraction = length > 0 ? now / length : 0;

  return (
    <div
      role="region"
      aria-label="Recording player"
      // Up to 760 px the controls wrap: the buttons, then the slider on a row of its own, then the
      // time, speed and highlight choice (there is no waveform to make room for, SD-9).
      className="bg-background border-b border-border px-4 py-3 flex flex-wrap items-center gap-x-3 gap-y-2"
    >
      <Button
        size="icon"
        className="size-10 rounded-full bg-primary"
        onClick={onTogglePlay}
        aria-label={playing ? "Pause" : "Play"}
      >
        {playing ? (
          <Pause className="size-4 fill-white text-white" />
        ) : (
          <Play className="size-4 fill-white text-white" />
        )}
      </Button>

      <Button
        variant="ghost"
        size="sm"
        className="h-8 gap-1 px-2 text-xs font-medium"
        onClick={() => onSeek(Math.max(0, position - 10))}
      >
        <SkipBack className="size-4" aria-hidden="true" />
        <span>Back 10 seconds</span>
      </Button>

      <Button
        variant="ghost"
        size="sm"
        className="h-8 gap-1 px-2 text-xs font-medium"
        onClick={() => onSeek(Math.min(length, position + 10))}
      >
        <span>Forward 10 seconds</span>
        <SkipForward className="size-4" aria-hidden="true" />
      </Button>

      {/* The slider: a click seeks to the place clicked, the keys move by 10 or 60 seconds, Home
          and End go to the ends. The spoken value is "12:40 of 2:41:00", not a bare number of
          seconds. Without a modifier key only, so Alt+Left (browser back) is left alone. */}
      <div
        role="slider"
        tabIndex={0}
        aria-label="Position in recording"
        aria-valuemin={0}
        aria-valuemax={Math.round(length)}
        aria-valuenow={Math.round(now)}
        aria-valuetext={`${formatClock(now)} of ${formatClock(length)}`}
        data-slot="player-slider"
        className="relative flex h-6 min-w-40 flex-1 cursor-pointer max-[761px]:basis-full items-center rounded focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 ring-offset-background"
        onClick={(event) => {
          const rect = event.currentTarget.getBoundingClientRect();
          if (rect.width <= 0) return;
          const share = (event.clientX - rect.left) / rect.width;
          onSeek(Math.max(0, Math.min(length, share * length)));
        }}
        onKeyDown={(event) => {
          if (event.altKey || event.ctrlKey || event.metaKey) return;
          const target = seekTargetForKey(event.key, now, length);
          if (target === null) return;
          event.preventDefault();
          onSeek(target);
        }}
      >
        <div className="h-2 w-full overflow-hidden rounded-full bg-muted ring-1 ring-border forced-colors:border forced-colors:border-[CanvasText] forced-colors:bg-[Canvas]">
          <div
            className="h-full bg-primary forced-colors:bg-[Highlight]"
            style={{ width: `${fraction * 100}%` }}
          />
        </div>
        <div
          aria-hidden="true"
          className="pointer-events-none absolute top-1/2 size-4 -translate-x-1/2 -translate-y-1/2 rounded-full border-2 border-background bg-primary shadow forced-colors:border-[CanvasText] forced-colors:bg-[Highlight]"
          style={{ left: `${fraction * 100}%` }}
        />
      </div>

      <span
        aria-hidden="true"
        className="text-sm font-mono tabular-nums text-muted-foreground"
      >
        {formatClock(now)} / {formatClock(length)}
      </span>

      <div className="flex items-center gap-2">
        <label htmlFor={speedId} className="sr-only">
          Playback speed
        </label>
        <select
          id={speedId}
          className="h-8 rounded border bg-background px-1 text-sm"
          defaultValue="1"
          onChange={(event) => onSpeedChange(Number(event.target.value))}
        >
          {SPEEDS.map((speed) => (
            <option key={speed} value={String(speed)}>
              {speed}×
            </option>
          ))}
        </select>
      </div>

      {/* A checkbox, as the prototype has it (the live one is a pressed button, DIAAT-246): the
          preference is the same, `batch:syncHighlight`, kept by the audio hook. The label is the
          click target, at least 24 px high. */}
      <label
        htmlFor={highlightId}
        className="inline-flex min-h-6 cursor-pointer items-center gap-2 text-xs"
      >
        <input
          id={highlightId}
          type="checkbox"
          // 24 px: a checkbox of 16 px is under the target size (WCAG 2.5.8).
          className="size-6 accent-primary"
          checked={syncHighlight}
          onChange={onToggleSyncHighlight}
        />
        Highlight words with audio
      </label>
    </div>
  );
}

/** What replaces the player for a day whose audio could not be loaded (live words). */
export function PlayerUnavailable({ text }: { text: string }) {
  return (
    <div className="bg-background border-b border-border px-4 py-3 text-sm text-muted-foreground">
      {text}
    </div>
  );
}
