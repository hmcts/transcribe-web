"use client";

import { useEffect, useId, useMemo, useRef, useState } from "react";
import { AttentionCard } from "@/components/hearings/today/attention-card";
import { CheckTranscriptCard } from "@/components/hearings/today/check-transcript-card";
import { TranscribingCard } from "@/components/hearings/today/transcribing-card";
import {
  attentionItems,
  finishedTranscribing,
  reviewItems,
  transcribingItems,
} from "@/lib/hearings/today-cards";
import type { HearingListItem } from "@/lib/hearings/types";

// DIAAT-552b: the right-hand column of Today (P:2204-2210): a card for each
// recording being transcribed, one "Check the transcript" card for the ones
// with passages to check (hearings-13, D29: only with the summary API, which
// is where the count comes from) and a notice for each that failed. It only reads
// the list: the recordings hook polls every 5 s while one is in flight and
// stops when none is. The completion of a transcribing recording is said once
// through this column's own polite status (the shared announcer of
// shell-8-toasts is not in the branch, BD-hearings-9-3); focus never moves.

/** Said once for each hearing that finishes while the page is open. */
export function useCompletionAnnouncement(
  items: readonly HearingListItem[]
): string {
  const [message, setMessage] = useState("");
  // key -> reference of what was being transcribed at the last look.
  const watching = useRef(new Map<string, string>());
  const announced = useRef(new Set<string>());

  useEffect(() => {
    const finished = finishedTranscribing(watching.current, items).filter(
      (reference) => !announced.current.has(reference)
    );
    for (const reference of finished) announced.current.add(reference);
    if (finished.length > 0) {
      setMessage(
        finished.map((r) => `${r} has finished transcribing.`).join(" ")
      );
    }
    watching.current = new Map(
      transcribingItems(items).map((item) => [item.key, item.reference])
    );
  }, [items]);

  return message;
}

export function TodayCards({
  items,
  hearingHref,
}: {
  /** Every hearing the user has (the cards pick their own). */
  items: readonly HearingListItem[];
  /** Where "See what to do" goes for a hearing. */
  hearingHref: (item: HearingListItem) => string;
}) {
  const transcribing = useMemo(() => transcribingItems(items), [items]);
  const attention = useMemo(() => attentionItems(items), [items]);
  const review = useMemo(() => reviewItems(items), [items]);
  const message = useCompletionAnnouncement(items);
  const headingId = useId();
  return (
    <div className="space-y-4">
      {/* Always on the page, so a change in it is announced. A polite live
          region without role="status": the page has one of those already (its
          loading state), and a second would make that one ambiguous. */}
      <p aria-live="polite" aria-atomic="true" className="sr-only">
        {message}
      </p>
      {transcribing.length > 0 || review.length > 0 || attention.length > 0 ? (
        <section aria-labelledby={headingId} className="space-y-4">
          {/* The cards are h3s: this is the h2 they sit under, so the outline does not
              jump from the page's h2s to an h3 with no parent (WCAG 1.3.1). */}
          <h2 id={headingId} className="sr-only">
            Needs your attention
          </h2>
          {transcribing.map((item) => (
            <TranscribingCard key={item.key} item={item} />
          ))}
          {review.length > 0 ? (
            <CheckTranscriptCard items={review} hearingHref={hearingHref} />
          ) : null}
          {attention.map((item) => (
            <AttentionCard
              key={item.key}
              item={item}
              href={hearingHref(item)}
            />
          ))}
        </section>
      ) : null}
    </div>
  );
}
