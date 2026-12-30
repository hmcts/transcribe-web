"use client";

import { Check, Quote as QuoteIcon } from "lucide-react";
import { useId } from "react";
import { Badge } from "@/components/ui/badge";
import { Button } from "@/components/ui/button";
import {
  useQuotes,
  useQuoteView,
} from "@/components/workspace/decision/use-quotes";
import { QUOTE_ISSUED, quoteTimeLabel } from "@/lib/decision/quotes";
import { isSegmentId } from "@/lib/recording/segment-id";

// DIAAT-545, DIAAT-557 and DIAAT-558 (SD-11; prototype 2519-2522, 2673-2684): the Quote button and
// the "In decision" badge of a transcript passage. The passage row takes them through its `actions`
// and `badges` slots (`TranscriptSegment`); both draw nothing where a quote cannot be made (the
// flag off, no template or no dictated box, no stored-decision hearing, a passage whose id the
// server cannot read), so the passage is exactly what it was.

/** A passage the decision can quote: a job (the day) and the segment the API gave an id to. */
interface Passage {
  jobId: string;
  segmentId: string;
}

/**
 * The Quote button. Its name starts with its visible word (AC-X6): "Quote passage at 13:49 in the
 * decision", or "Quoted passage at ..." once quoted (the visible "Quoted" is what DIAAT-545 and
 * DIAAT-534 ask for, see decisions/decision-19-web-quote-entry-points.md). The name carries the state,
 * so there is no `aria-pressed`: a toggle whose name changes and whose pressed state changes says the
 * state twice, and "Quoted passage, pressed" contradicts "Quote passage". Pressing a quoted passage's
 * button takes the quote out; focus stays on the button. On an issued decision it stays, with
 * `aria-disabled` and a description of why (never a dead control).
 */
export function QuoteButton({
  jobId,
  segmentId,
  time,
  dayLabel,
}: Passage & {
  /** The passage's start, in seconds. */
  time: number;
  /** "Day 2" on a hearing of several days; the day is part of the name. */
  dayLabel?: string;
}) {
  const quotes = useQuotes();
  const onView = useQuoteView() ?? undefined;
  const reasonId = useId();
  const failureId = useId();
  if (!quotes?.offered || !isSegmentId(segmentId)) return null;

  const quoted = quotes.isQuoted(jobId, segmentId);
  const timeLabel = quoteTimeLabel(time, dayLabel);
  const failure = quotes.failureOf(jobId, segmentId);
  const describedBy =
    [quotes.issued ? reasonId : null, failure ? failureId : null]
      .filter(Boolean)
      .join(" ") || undefined;

  return (
    <>
      <Button
        type="button"
        variant="ghost"
        size="sm"
        aria-disabled={quotes.issued ? "true" : undefined}
        aria-describedby={describedBy}
        data-slot="quote-button"
        className="min-h-6 gap-1 px-2"
        onClick={() => {
          void quotes.toggle({
            jobId,
            segmentId,
            timeLabel,
            origin: failureId,
            onView,
          });
        }}
      >
        {quoted ? (
          <Check aria-hidden="true" />
        ) : (
          <QuoteIcon aria-hidden="true" />
        )}
        {/* The space is outside the hidden text: a name is built from trimmed pieces (AC-X6). */}
        {quoted ? "Quoted " : "Quote "}
        <span className="sr-only">passage at {timeLabel} in the decision</span>
      </Button>
      {quotes.issued ? (
        <span id={reasonId} className="sr-only">
          {QUOTE_ISSUED}
        </span>
      ) : null}
      {/* The failure stays until the next press: a persistent status, not a toast (D24). It shows at
          every copy of the passage's button, and is announced only at the one that was pressed. */}
      <span
        id={failureId}
        className={
          failure
            ? "max-w-48 self-center text-xs text-[color:var(--bn-danger,hsl(var(--destructive)))]"
            : "sr-only"
        }
      >
        {failure}
      </span>
      <span role="status" className="sr-only">
        {failure && quotes.failureOriginOf(jobId, segmentId) === failureId
          ? failure
          : ""}
      </span>
    </>
  );
}

/** "In decision" on the header line of a quoted passage (P:2519). Text, with a border; not colour alone. */
export function InDecisionBadge({ jobId, segmentId }: Passage) {
  const quotes = useQuotes();
  if (!quotes?.offered || !quotes.isQuoted(jobId, segmentId)) return null;
  return (
    <Badge
      as="span"
      variant="blue"
      className="h-[18px] py-0 text-[10.5px]"
      data-in-decision=""
    >
      In decision
    </Badge>
  );
}
