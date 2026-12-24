"use client";

import { formatDistanceToNow } from "date-fns";
import { History } from "lucide-react";
import Link from "next/link";
import { type ReactNode, useEffect, useState } from "react";
import { accessibleNameOf } from "@/lib/hearings/names";
import { DICTATION_HREF } from "@/lib/hearings/routes";
import type { HearingListItem } from "@/lib/hearings/types";
import { getLiveDraft } from "@/lib/live-draft-api";
import { hasRestorableWork } from "@/lib/record-draft";
import { useAccess } from "@/providers/access";
import { useDictationEnabled } from "@/providers/runtime-flags";

// DIAAT-552a: "Pick up where you left off" (P:2185, .resume P:291-293). In
// Phase 1 it is the dictation draft the Record page keeps (the live-draft
// routes). With the summary API (hearings-13, D29) and a decision in draft it
// is that decision instead: "{reference} - decision draft, {n} things to
// finish - saved {when}", with Continue to the Decision tab; it replaces the
// dictation-draft variant while a decision draft exists.
// The card only links to the Record page, where the existing Restore/Discard
// banner offers the choice; it never restores or discards, so it cannot
// contradict that banner. A failed or slow lookup shows nothing (no error
// card) and never holds the page up.
//
// The link deliberately stays on `DICTATION_HREF` (`/record?mode=mic`) and not on the workspace's
// draft (`useDictationHref`), even with `hearing_workspace` on. The card is drawn only for a draft
// with restorable work, which is exactly what `/record` offers for restore; the old page holds
// such a page (it never redirects one that holds a draft offer, DictationWorkspace
// `holdsWork`), so there is no extra hop, and the Restore/Discard choice this card promises is
// the one the visitor lands on. Going straight to `/hearing/current` changes which restore UI
// they see: that is the owner's call (see decisions/gate-b10-href-helpers.md).

/** "5 minutes ago", for the draft's save time; "" when the time is not a date. */
export function savedAgo(savedAt: string): string {
  const moment = new Date(savedAt);
  if (Number.isNaN(moment.getTime())) return "";
  return formatDistanceToNow(moment, {
    addSuffix: true,
    includeSeconds: false,
  }).replace(/^less than a minute ago$/, "just now");
}

/** "{n} thing(s) to finish", or nothing to say while the API gives no count (never an invented one). */
export function thingsToFinish(missing: number | null | undefined): string {
  if (typeof missing !== "number") return "";
  if (missing <= 0) return ", nothing left to finish";
  return `, ${missing} ${missing === 1 ? "thing" : "things"} to finish`;
}

function ResumeShell({
  title,
  detail,
  children,
}: {
  title: string;
  detail: string;
  children: ReactNode;
}) {
  return (
    <section
      aria-labelledby="resume-h"
      className="mb-6 flex flex-wrap items-center gap-3.5 rounded-xl border border-primary/25 bg-primary/10 px-4 py-3.5"
    >
      <span
        aria-hidden="true"
        className="grid size-9 shrink-0 place-items-center rounded-lg bg-card text-primary"
      >
        <History className="size-[18px]" aria-hidden={true} />
      </span>
      <div className="min-w-0 flex-1">
        <h2 id="resume-h" className="text-[15px] font-semibold">
          {title}
        </h2>
        {/* text-foreground, not muted: muted grey on the tinted card is 4.05:1 in light mode (needs 4.5:1), see tests/a11y/resume-card-contrast.test.ts */}
        <p className="break-words text-sm text-foreground">{detail}</p>
      </div>
      {children}
    </section>
  );
}

const CONTINUE_CLASS =
  "inline-flex h-10 items-center justify-center rounded-md border border-input bg-background px-4 text-sm font-medium ring-offset-background hover:bg-accent hover:text-accent-foreground focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring focus-visible:ring-offset-2";

export function ResumeCard({
  decisionDraft = null,
  decisionHref,
}: {
  /** The hearing whose decision is in draft (`decisionDraftItem`); null in Phase 1. */
  decisionDraft?: HearingListItem | null;
  /** Where Continue goes for that hearing: its Decision tab. */
  decisionHref?: (item: HearingListItem) => string;
}) {
  if (decisionDraft && decisionHref) {
    return (
      <DecisionDraftResume
        item={decisionDraft}
        href={decisionHref(decisionDraft)}
      />
    );
  }
  return <DictationDraftResume />;
}

function DecisionDraftResume({
  item,
  href,
}: {
  item: HearingListItem;
  href: string;
}) {
  const ago = item.updatedAt ? savedAgo(item.updatedAt) : "";
  // The party only as the API gave it (D12): the UI never decides who may see it.
  const who = item.party ? `${item.reference} · ${item.party}` : item.reference;
  return (
    <ResumeShell
      title="Pick up where you left off"
      detail={`${who} — decision draft${thingsToFinish(item.decision.missing)}${ago ? ` · saved ${ago}` : ""}`}
    >
      <Link href={href} className={CONTINUE_CLASS}>
        Continue{" "}
        <span className="sr-only">decision for {accessibleNameOf(item)}</span>
      </Link>
    </ResumeShell>
  );
}

function DictationDraftResume() {
  const { can } = useAccess();
  const dictationEnabled = useDictationEnabled();
  const allowed = dictationEnabled && can("dictation.use");
  const [savedAt, setSavedAt] = useState<string | null>(null);

  useEffect(() => {
    // With dictation off the live-draft routes are refused (D34): do not ask.
    if (!allowed) {
      setSavedAt(null);
      return;
    }
    let cancelled = false;
    getLiveDraft()
      .then((draft) => {
        if (cancelled) return;
        setSavedAt(
          draft && hasRestorableWork(draft.transcript, draft.form_data)
            ? draft.saved_at
            : null
        );
      })
      .catch(() => {
        if (!cancelled) setSavedAt(null);
      });
    return () => {
      cancelled = true;
    };
  }, [allowed]);

  if (!allowed || savedAt === null) return null;

  const ago = savedAgo(savedAt);
  return (
    <ResumeShell
      title="Pick up where you left off"
      detail={ago ? `Dictation draft · saved ${ago}` : "Dictation draft"}
    >
      <Link href={DICTATION_HREF} className={CONTINUE_CLASS}>
        Continue <span className="sr-only">dictation draft</span>
      </Link>
    </ResumeShell>
  );
}
