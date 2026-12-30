"use client";

import { Pause, Play, RotateCcw, Square } from "lucide-react";
import { useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { TRANSLATION_COPY } from "@/lib/translation/copy";
import type { Indicator } from "@/lib/translation/state";
import { cn } from "@/lib/utils";

export function formatElapsed(ms: number): string {
  const total = Math.max(0, Math.floor(ms / 1000));
  const hours = Math.floor(total / 3600);
  const minutes = Math.floor((total % 3600) / 60);
  const seconds = String(total % 60).padStart(2, "0");
  return hours > 0
    ? `${hours}:${String(minutes).padStart(2, "0")}:${seconds}`
    : `${minutes}:${seconds}`;
}

function useElapsed(startedAt: number | null, endedAt: number | null): number {
  const [now, setNow] = useState(() => Date.now());
  useEffect(() => {
    if (startedAt === null || endedAt !== null) return;
    setNow(Date.now());
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, [startedAt, endedAt]);
  if (startedAt === null) return 0;
  return (endedAt ?? now) - startedAt;
}

const INDICATOR_LABEL: Record<Indicator, string> = {
  starting: "Starting",
  live: "Live",
  paused: "Paused",
  reconnecting: "Reconnecting",
  no_audio: "No audio",
  ended: "Ended",
};

const DOT_CLASS: Record<Indicator, string> = {
  starting: "bg-muted-foreground",
  live: "bg-[color:var(--bn-danger-solid,#dc2626)] motion-safe:animate-pulse",
  paused: "bg-muted-foreground",
  reconnecting: "bg-[color:var(--bn-warning,#b45309)]",
  no_audio: "bg-[color:var(--bn-warning,#b45309)]",
  ended: "bg-muted-foreground",
};

export interface LiveHeaderProps {
  languageName: string;
  indicator: Indicator;
  startedAt: number | null;
  endedAt: number | null;
  paused: boolean;
  onPause: () => void;
  onResume: () => void;
  onEnd: () => void;
  onStartAgain: () => void;
}

export function LiveHeader({
  languageName,
  indicator,
  startedAt,
  endedAt,
  paused,
  onPause,
  onResume,
  onEnd,
  onStartAgain,
}: LiveHeaderProps) {
  const elapsed = useElapsed(startedAt, endedAt);
  const [confirmOpen, setConfirmOpen] = useState(false);
  const ended = indicator === "ended";

  return (
    <header className="flex flex-wrap items-center justify-between gap-3 border-b border-border px-4 py-3 sm:px-6">
      <div className="min-w-0">
        <h1
          id="translation-title"
          className="text-xl font-semibold text-foreground"
        >
          {TRANSLATION_COPY.title}
        </h1>
        <p className="text-sm text-muted-foreground">
          {languageName} · interpreter present
        </p>
      </div>
      <div className="flex flex-wrap items-center gap-2">
        <p
          className="me-1 inline-flex items-center gap-2 text-sm font-medium text-foreground"
          data-indicator={indicator}
        >
          <span
            aria-hidden="true"
            className={cn("size-2.5 rounded-full", DOT_CLASS[indicator])}
          />
          <span>{INDICATOR_LABEL[indicator]}</span>
          <span className="tabular-nums text-muted-foreground">
            <span className="sr-only">Elapsed time </span>
            <time dateTime={`PT${Math.floor(elapsed / 1000)}S`}>
              {formatElapsed(elapsed)}
            </time>
          </span>
        </p>
        {ended ? (
          <Button type="button" onClick={onStartAgain}>
            <RotateCcw aria-hidden="true" />
            Start again
          </Button>
        ) : (
          <>
            {paused ? (
              <Button type="button" variant="outline" onClick={onResume}>
                <Play aria-hidden="true" />
                Resume
              </Button>
            ) : (
              <Button
                type="button"
                variant="outline"
                onClick={onPause}
                disabled={indicator === "starting"}
              >
                <Pause aria-hidden="true" />
                Pause
              </Button>
            )}
            <Button
              type="button"
              variant="danger"
              onClick={() => setConfirmOpen(true)}
            >
              <Square aria-hidden="true" />
              End
            </Button>
            <ConfirmDialog
              open={confirmOpen}
              onOpenChange={setConfirmOpen}
              title={TRANSLATION_COPY.endTitle}
              description={TRANSLATION_COPY.endDescription}
              confirmLabel={TRANSLATION_COPY.endConfirm}
              cancelLabel="Cancel"
              destructive
              onConfirm={onEnd}
            />
          </>
        )}
      </div>
    </header>
  );
}
