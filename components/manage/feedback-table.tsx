"use client";

import { Loader2, MessageSquareWarning, Play } from "lucide-react";
import { useCallback, useEffect, useRef, useState } from "react";
import { Badge, type BadgeProps } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Segmented } from "@/components/ui/segmented";
import {
  Table,
  TableBody,
  TableCaption,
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
import {
  type FeedbackFilter,
  loadedSummary,
  receivedLabel,
  recordingLabel,
} from "@/lib/manage/feedback-format";
import { cn } from "@/lib/utils";
import { useFeedback } from "@/providers/feedback";

/**
 * Manage > Feedback in the redesign's kit (F-2, DIAAT-461, manageother-27; P:5435-5450): what
 * people have sent from the Feedback button, newest first, for as long as the API keeps it.
 * A "Show" filter with counts, a table of Received, Feedback, Where, Recording and
 * Reference, and a recording that plays in a dialog from the API's own route (which audits
 * each play).
 *
 * TODO(D13): not mounted until `FEEDBACK_RESTYLE_CONFIRMED` (lib/manage/feedback-restyle.ts)
 * is true, which waits for information governance to say who may read recordings.
 *
 * What the prototype shows and this leaves out, because none of it exists (D13, D39): the
 * "Each item is also a Jira ticket" and "alert the team" sentences, the Jira column and the
 * "team alerted" text. Reports are not sent anywhere else. Behaviour is the live panel's:
 * 50 a page with counts, refresh on retry, expiry handling, an unknown kind or impact shown
 * as it came, and focus back to Play.
 *
 * The page's one `h1` is here (the section page leaves it to this component while the
 * restyle is on), `tabIndex={-1}` so a client navigation can focus it.
 */

type Shown = KeptFeedbackPage & { filter: FeedbackFilter };

interface Failure {
  message: string;
  canRetry: boolean;
  attempt: number;
}

const FILTERS: { value: FeedbackFilter; label: string }[] = [
  { value: "all", label: "All" },
  { value: "problem", label: "Problems" },
  { value: "idea", label: "Ideas" },
  { value: "praise", label: "Praise" },
];

type Tone = NonNullable<BadgeProps["variant"]>;

const KINDS: Record<FeedbackKind, { label: string; tone: Tone }> = {
  problem: { label: "Problem", tone: "red" },
  idea: { label: "Idea", tone: "blue" },
  praise: { label: "Praise", tone: "green" },
};

const IMPACTS: Record<Impact, { label: string; tone: Tone }> = {
  stuck: { label: "Stuck", tone: "red" },
  slowed_down: { label: "Slowed down", tone: "outline" },
  minor: { label: "Minor", tone: "outline" },
};

const ERROR_TEXT = "text-destructive dark:text-red-400";

const DISABLED_LOOK =
  "aria-disabled:pointer-events-none aria-disabled:opacity-50";

const SUBTLE = "text-[color:var(--bn-text-2,hsl(var(--muted-foreground)))]";

function kindOf(kind: string): { label: string; tone: Tone } {
  return KINDS[kind as FeedbackKind] ?? { label: kind, tone: "outline" };
}

function impactOf(impact: string): { label: string; tone: Tone } {
  return IMPACTS[impact as Impact] ?? { label: impact, tone: "outline" };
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

/** The same words twice in a row are not announced; a trailing no-break space makes them differ. */
function sayAgain(before: string, message: string): string {
  return before === message ? `${message} ` : message;
}

export function ManageFeedback() {
  const [filter, setFilter] = useState<FeedbackFilter>("all");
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
      // Reports expired under the page asked for: go back to the last one that has any.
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

  function choose(next: FeedbackFilter) {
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
    <div className="space-y-4">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div>
          <h1
            tabIndex={-1}
            className="text-2xl font-semibold tracking-tight focus:outline-none"
          >
            Feedback
          </h1>
          <p className={cn("mt-1.5 max-w-[660px] text-sm", SUBTLE)}>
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
        <Segmented
          aria-label="Show"
          className="max-w-full flex-wrap"
          value={filter}
          onValueChange={choose}
          options={FILTERS.map((each) => ({
            value: each.value,
            label: each.label,
            count: shown.counts[each.value],
          }))}
        />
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
              className={cn(
                "h-6 w-6 animate-spin motion-reduce:animate-none",
                SUBTLE
              )}
              aria-hidden
            />
          </div>
        ) : shown.reports.length === 0 ? (
          <p className={cn("py-4 text-sm", SUBTLE)}>
            There is no feedback to show.
          </p>
        ) : (
          <>
            <div
              className={cn(
                "rounded-lg border border-[color:var(--bn-border,hsl(var(--border)))] bg-[color:var(--bn-surface,hsl(var(--background)))] transition-opacity",
                loading && "opacity-60"
              )}
            >
              <Table>
                <TableCaption className="sr-only">
                  Feedback received
                </TableCaption>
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
                          <p className="whitespace-nowrap">{received}</p>
                          <p className={cn("text-xs", SUBTLE)}>
                            {report.sender.name ?? "Name not known"}
                          </p>
                          {report.sender.email && (
                            <p className={cn("break-all text-xs", SUBTLE)}>
                              {report.sender.email}
                            </p>
                          )}
                        </TableCell>
                        <TableCell>
                          <div className="mb-1 flex flex-wrap gap-1.5">
                            <Badge as="span" variant={kind.tone}>
                              {kind.label}
                            </Badge>
                            {impact && (
                              <Badge
                                as="span"
                                variant={impact.tone}
                                dot={report.impact === "stuck"}
                              >
                                {impact.label}
                              </Badge>
                            )}
                          </div>
                          {report.description ? (
                            <p className="whitespace-pre-wrap wrap-anywhere">
                              {report.description}
                            </p>
                          ) : (
                            <p className={SUBTLE}>No description</p>
                          )}
                        </TableCell>
                        <TableCell>
                          {report.technical?.page ? (
                            pageNameOf(report.technical.page)
                          ) : (
                            <span className={SUBTLE}>Not sent</span>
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
                              <p className={cn("mt-1 text-xs", SUBTLE)}>
                                {recordingLabel(report.recording)}
                              </p>
                            </div>
                          ) : (
                            <span className={SUBTLE}>None</span>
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
                <p className={SUBTLE}>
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
