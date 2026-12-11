"use client";

import { Check, Loader2, MessageSquareWarning, Play } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import {
  Table,
  TableBody,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { AdminApiError } from "@/lib/admin-api";
import {
  feedbackRecordingUrl,
  fetchFeedback,
  type KeptFeedback,
  type KeptFeedbackPage,
} from "@/lib/admin-feedback-api";
import { errorMessage } from "@/lib/admin-request";
import type { FeedbackKind, Impact } from "@/lib/feedback/send-feedback";
import { pageNameOf } from "@/lib/feedback/technical-details";
import { cn } from "@/lib/utils";
import { useFeedback } from "@/providers/feedback";

/**
 * Admin > Feedback (DIAAT-461; `feedback.read`): what people have sent from
 * the Feedback button, newest first, for as long as the API keeps it. A
 * recording plays in a dialog, from the API's own route, which audits each play.
 */

type Filter = "all" | FeedbackKind;

type Shown = KeptFeedbackPage & { filter: Filter };

interface Failure {
  message: string;
  canRetry: boolean;
  attempt: number;
}

const FILTERS: { value: Filter; label: string }[] = [
  { value: "all", label: "All" },
  { value: "problem", label: "Problems" },
  { value: "idea", label: "Ideas" },
  { value: "praise", label: "Praise" },
];

const PLAIN_TONE = "border border-border";

const KINDS: Record<FeedbackKind, { label: string; tone: string }> = {
  problem: {
    label: "Problem",
    tone: "bg-red-100 text-red-800 dark:bg-red-950/60 dark:text-red-300",
  },
  idea: {
    label: "Idea",
    tone: "bg-blue-100 text-blue-800 dark:bg-blue-950/60 dark:text-blue-300",
  },
  praise: {
    label: "Praise",
    tone: "bg-green-100 text-green-800 dark:bg-green-950/60 dark:text-green-300",
  },
};

const IMPACTS: Record<Impact, { label: string; tone: string }> = {
  stuck: { label: "Stuck", tone: KINDS.problem.tone },
  slowed_down: { label: "Slowed down", tone: PLAIN_TONE },
  minor: { label: "Minor", tone: PLAIN_TONE },
};

const ERROR_TEXT = "text-destructive dark:text-red-400";

const DISABLED_LOOK =
  "aria-disabled:pointer-events-none aria-disabled:opacity-50";

function kindOf(kind: string) {
  return KINDS[kind as FeedbackKind] ?? { label: kind, tone: PLAIN_TONE };
}

function impactOf(impact: string) {
  return IMPACTS[impact as Impact] ?? { label: impact, tone: PLAIN_TONE };
}

function sameDay(a: Date, b: Date): boolean {
  return a.toDateString() === b.toDateString();
}

/** "Just now", "Today, 10:14", "Yesterday, 16:02" or "7 Dec 2026". */
export function receivedLabel(iso: string, now: Date): string {
  const at = new Date(iso);
  if (Number.isNaN(at.getTime())) return iso;
  if (Math.abs(now.getTime() - at.getTime()) < 60_000) return "Just now";
  const time = at.toLocaleTimeString("en-GB", {
    hour: "2-digit",
    minute: "2-digit",
  });
  if (sameDay(at, now)) return `Today, ${time}`;
  const yesterday = new Date(now);
  yesterday.setDate(now.getDate() - 1);
  if (sameDay(at, yesterday)) return `Yesterday, ${time}`;
  return at.toLocaleDateString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
  });
}

/** "0:48 with voice". */
export function recordingLabel(
  recording: NonNullable<KeptFeedback["recording"]>
): string {
  const total = Math.round(recording.duration_seconds);
  const length = `${Math.floor(total / 60)}:${String(total % 60).padStart(2, "0")}`;
  return recording.with_voice ? `${length} with voice` : length;
}

/** What a finished load says to a screen reader: "3 reports." or "51 to 60 of 60 reports." */
export function loadedSummary(page: KeptFeedbackPage, filter: Filter): string {
  const total = page.counts[filter];
  if (page.reports.length === 0) return "No reports to show.";
  if (total <= page.page_size) {
    return total === 1 ? "1 report." : `${total} reports.`;
  }
  const first = (page.page - 1) * page.page_size + 1;
  return `${first} to ${first + page.reports.length - 1} of ${total} reports.`;
}

function failureOf(error: unknown, attempt: number): Failure {
  const status = error instanceof AdminApiError ? error.status : undefined;
  if (status !== undefined && status >= 400 && status < 500) {
    return { message: errorMessage(error), canRetry: false, attempt };
  }
  return {
    message: "The feedback could not be loaded.",
    canRetry: true,
    attempt,
  };
}

function fromWhom(name: string | null): string {
  return name ? ` from ${name}` : "";
}

function sayAgain(before: string, message: string): string {
  return before === message ? `${message} ` : message;
}

function Tag({ tone, children }: { tone: string; children: React.ReactNode }) {
  return (
    <span
      className={cn("rounded-full px-2 py-0.5 text-xs font-semibold", tone)}
    >
      {children}
    </span>
  );
}

export function FeedbackPanel() {
  const [filter, setFilter] = useState<Filter>("all");
  const [page, setPage] = useState(1);
  const [shown, setShown] = useState<Shown | null>(null);
  const [loading, setLoading] = useState(true);
  const [failure, setFailure] = useState<Failure | null>(null);
  const [announcement, setAnnouncement] = useState("");
  const [playing, setPlaying] = useState<KeptFeedback | null>(null);
  const [playerOpen, setPlayerOpen] = useState(false);
  const latestCall = useRef(0);
  const attempts = useRef(0);
  const retrying = useRef(false);
  const results = useRef<HTMLElement>(null);
  const opener = useRef<HTMLElement | null>(null);
  const { enabled: canGiveFeedback, openFeedback } = useFeedback();

  const load = useCallback(async () => {
    const call = ++latestCall.current;
    setLoading(true);
    try {
      const next = await fetchFeedback(filter === "all" ? null : filter, page);
      if (call !== latestCall.current) return;
      const lastPage = Math.max(
        1,
        Math.ceil(next.counts[filter] / next.page_size)
      );
      if (next.reports.length === 0 && page > lastPage) {
        setPage(lastPage);
        return;
      }
      setShown({ ...next, filter });
      setFailure(null);
      setLoading(false);
      setAnnouncement((before) =>
        sayAgain(before, loadedSummary(next, filter))
      );
      if (retrying.current) {
        retrying.current = false;
        results.current?.focus();
      }
    } catch (err) {
      if (call !== latestCall.current) return;
      setFailure(failureOf(err, ++attempts.current));
      setLoading(false);
      retrying.current = false;
    }
  }, [filter, page]);

  useEffect(() => {
    void load();
  }, [load]);

  function choose(next: Filter) {
    setFilter(next);
    setPage(1);
  }

  function retry() {
    if (loading) return;
    retrying.current = true;
    void load();
  }

  function play(report: KeptFeedback, button: HTMLElement) {
    opener.current = button;
    setPlaying(report);
    setPlayerOpen(true);
  }

  const now = new Date();
  const total = shown ? shown.counts[shown.filter] : 0;
  const first = shown ? (shown.page - 1) * shown.page_size + 1 : 0;
  const last = shown ? first + shown.reports.length - 1 : 0;
  // Paged from what is shown: while another kind loads, that is the kind before.
  const sameKind = shown?.filter === filter;
  const atFirst = !sameKind || !shown || shown.page <= 1;
  const atLast = !sameKind || last >= total;

  return (
    <div className="mx-auto max-w-6xl space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h2 className="text-xl font-semibold">Feedback</h2>
          <p className="text-sm text-muted-foreground">
            What people have sent from the Feedback button.
            {shown && ` Each report is kept for ${shown.retention_days} days.`}
          </p>
        </div>
        {canGiveFeedback && (
          <Button
            variant="outline"
            onClick={(event) => openFeedback(event.currentTarget)}
          >
            <MessageSquareWarning className="size-4" aria-hidden="true" />
            Give feedback
          </Button>
        )}
      </div>

      {shown && (
        <div className="flex flex-wrap gap-2">
          {FILTERS.map((each) => (
            <Button
              key={each.value}
              variant={filter === each.value ? "default" : "outline"}
              size="sm"
              aria-pressed={filter === each.value}
              onClick={() => choose(each.value)}
            >
              {filter === each.value && (
                <Check className="size-3" aria-hidden="true" />
              )}
              {each.label}{" "}
              <span className="tabular-nums">{shown.counts[each.value]}</span>
            </Button>
          ))}
        </div>
      )}

      <p role="status" className="sr-only">
        {loading ? "Loading feedback" : announcement}
      </p>

      <section
        ref={results}
        tabIndex={-1}
        aria-label="Feedback reports"
        aria-busy={loading}
        className="space-y-4 outline-none"
      >
        {failure ? (
          <div role="alert" className={cn("py-4", ERROR_TEXT)}>
            <p>
              {failure.message}
              {failure.attempt % 2 === 0 ? " " : ""}
            </p>
            {failure.canRetry && (
              <Button
                variant="outline"
                size="sm"
                className={cn("mt-2", DISABLED_LOOK)}
                aria-disabled={loading || undefined}
                onClick={retry}
              >
                Retry
              </Button>
            )}
          </div>
        ) : shown === null ? (
          <div className="flex justify-center py-8">
            <Loader2
              className="h-6 w-6 animate-spin text-muted-foreground"
              aria-hidden
            />
          </div>
        ) : shown.reports.length === 0 ? (
          <p className="py-4 text-sm text-muted-foreground">
            There is no feedback to show.
          </p>
        ) : (
          <>
            <div
              className={cn(
                "rounded-md border transition-opacity",
                loading && "opacity-60"
              )}
            >
              <Table>
                <TableHeader>
                  <TableRow>
                    <TableHead className="w-44">Received</TableHead>
                    <TableHead>Feedback</TableHead>
                    <TableHead className="w-40">Where</TableHead>
                    <TableHead className="w-40">Recording</TableHead>
                    <TableHead className="w-32">Reference</TableHead>
                  </TableRow>
                </TableHeader>
                <TableBody>
                  {shown.reports.map((report) => {
                    const received = receivedLabel(report.received_at, now);
                    const reference = report.id.slice(0, 8);
                    const kind = kindOf(report.kind);
                    const impact = report.impact
                      ? impactOf(report.impact)
                      : null;
                    return (
                      <TableRow key={report.id} className="align-top">
                        <TableCell>
                          <p>{received}</p>
                          <p className="text-muted-foreground">
                            {report.sender.name ?? "Name not known"}
                          </p>
                          {report.sender.email && (
                            <p className="break-all text-xs text-muted-foreground">
                              {report.sender.email}
                            </p>
                          )}
                        </TableCell>
                        <TableCell>
                          <div className="mb-1 flex flex-wrap gap-1">
                            <Tag tone={kind.tone}>{kind.label}</Tag>
                            {impact && (
                              <Tag tone={impact.tone}>{impact.label}</Tag>
                            )}
                          </div>
                          {report.description ? (
                            <p className="whitespace-pre-wrap wrap-anywhere">
                              {report.description}
                            </p>
                          ) : (
                            <p className="text-muted-foreground">
                              No description
                            </p>
                          )}
                        </TableCell>
                        <TableCell>
                          {report.technical?.page ? (
                            pageNameOf(report.technical.page)
                          ) : (
                            <span className="text-muted-foreground">
                              Not sent
                            </span>
                          )}
                        </TableCell>
                        <TableCell>
                          {report.recording ? (
                            <div>
                              <Button
                                variant="outline"
                                size="sm"
                                onClick={(event) =>
                                  play(report, event.currentTarget)
                                }
                                aria-label={`Play the recording${fromWhom(report.sender.name)}, ${received}, reference ${reference}`}
                              >
                                <Play className="size-3" aria-hidden="true" />
                                Play
                              </Button>
                              <p className="mt-1 text-xs text-muted-foreground">
                                {recordingLabel(report.recording)}
                              </p>
                            </div>
                          ) : (
                            <span className="text-muted-foreground">None</span>
                          )}
                        </TableCell>
                        <TableCell className="font-mono">{reference}</TableCell>
                      </TableRow>
                    );
                  })}
                </TableBody>
              </Table>
            </div>
            {total > shown.page_size && (
              <div className="flex items-center justify-between gap-2 text-sm">
                <p className="text-muted-foreground">
                  {first} to {last} of {total}
                </p>
                <div className="flex gap-2">
                  <Button
                    variant="outline"
                    size="sm"
                    className={DISABLED_LOOK}
                    aria-disabled={atFirst || undefined}
                    onClick={() => {
                      if (!atFirst) setPage(shown.page - 1);
                    }}
                  >
                    Newer
                  </Button>
                  <Button
                    variant="outline"
                    size="sm"
                    className={DISABLED_LOOK}
                    aria-disabled={atLast || undefined}
                    onClick={() => {
                      if (!atLast) setPage(shown.page + 1);
                    }}
                  >
                    Older
                  </Button>
                </div>
              </div>
            )}
          </>
        )}
      </section>

      <Dialog open={playerOpen} onOpenChange={setPlayerOpen}>
        <DialogContent
          className="max-h-[calc(100dvh-2rem)] overflow-y-auto sm:max-w-3xl"
          onCloseAutoFocus={(event) => {
            // Radix gives focus back to a dialog's trigger, and this one has none.
            event.preventDefault();
            const back = opener.current?.isConnected
              ? opener.current
              : results.current;
            back?.focus();
          }}
        >
          <DialogHeader>
            <DialogTitle>Screen recording</DialogTitle>
            {playing?.recording && (
              <DialogDescription>
                {[
                  recordingLabel(playing.recording),
                  playing.sender.name && `from ${playing.sender.name}`,
                  receivedLabel(playing.received_at, now),
                ]
                  .filter(Boolean)
                  .join(", ")}
              </DialogDescription>
            )}
          </DialogHeader>
          {playing && <RecordingPlayer key={playing.id} id={playing.id} />}
        </DialogContent>
      </Dialog>
    </div>
  );
}

function RecordingPlayer({ id }: { id: string }) {
  const [failed, setFailed] = useState(false);
  return (
    <>
      <video
        controls
        autoPlay
        src={feedbackRecordingUrl(id)}
        onError={() => setFailed(true)}
        className="aspect-video w-full rounded-md bg-black"
      />
      {failed && (
        <p role="alert" className={cn("text-sm", ERROR_TEXT)}>
          The recording could not be played.
        </p>
      )}
    </>
  );
}
