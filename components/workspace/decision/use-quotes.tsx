"use client";

import { useRouter } from "next/navigation";
import {
  createContext,
  type ReactNode,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
} from "react";
import { useDecisionState } from "@/components/workspace/decision/use-decision-state";
import { addQuote, removeQuote } from "@/lib/decision/api";
import { DecisionError } from "@/lib/decision/errors";
import {
  findQuote,
  isQuoted,
  passageKey,
  QUOTE_ADD_FAILED,
  QUOTE_ADD_UNSAVED,
  QUOTE_ISSUED,
  QUOTE_NO_TARGET,
  QUOTE_REMOVE_FAILED,
  QUOTE_REMOVE_UNSAVED,
  type QuoteSection,
  quotedMessage,
  quoteTarget,
  unquotedMessage,
} from "@/lib/decision/quotes";
import type {
  DecisionDocument,
  DecisionSource,
  Quote,
} from "@/lib/decision/types";
import { useDecision } from "@/lib/decision/use-decision";
import { toast } from "@/lib/toast";
import { tabHref } from "@/lib/workspace/tabs";

// DIAAT-545, DIAAT-557, DIAAT-558 (SD-11): the hearing's quotes for the Transcript tab. The tab's
// Quote buttons and "In decision" badges read the decision document (`GET /api/decisions/{h}`)
// through this provider, which sits around the workspace (the tabs and Ask: a source in Ask can be
// quoted too) and the Transcript tab; an inner one for the same hearing uses the outer one.
//
// The workspace holds one copy of the decision (`DecisionStateProvider`): the header's badge and Mark
// as ready / Mark as issued read it. A quote bumps the server's version and takes a ready decision back
// to draft, so this provider reads and applies through that copy; a second one would leave the header
// on Ready with the old version (Mark as issued then fails with 409). Only where there is no
// workspace-level provider (it is not mounted, or is for another hearing) does it load its own.
//
// A press asks the API (ids only: the server reads the segment, DA-15) and takes the document it
// answers with, so the badges always show what is stored. Nothing here logs or tracks judge text
// (DIAAT-298); a failure never changes what the page holds (AC-X15).

/** What one passage asks for when its button is pressed. */
export interface QuoteRequest {
  jobId: string;
  segmentId: string;
  /** How the time is said in toasts: "13:49", or "day 2, 13:49" (`quoteTimeLabel`). */
  timeLabel: string;
  /** The button pressed: only it announces a failure (the same passage can show in several places). */
  origin?: string;
  /** Run after the toast's View has gone to the Decision tab (Ask on a narrow screen gets out of the way). */
  onView?: () => void;
}

export interface QuotesValue {
  /** The decision is loaded, has a box to quote into, and the passage may offer the button. */
  offered: boolean;
  /** Issued: the buttons stay, disabled, with the reason (DA-13). */
  issued: boolean;
  /** The box a new quote goes under. */
  target: QuoteSection | null;
  quotes: readonly Quote[];
  isQuoted: (jobId: string, segmentId: string) => boolean;
  /** Quote the passage, or take its quote out. Resolves when the call has finished (it never rejects). */
  toggle: (request: QuoteRequest) => Promise<void>;
  /** The failure of the last press on this passage, in words; null when none. */
  failureOf: (jobId: string, segmentId: string) => string | null;
  /** The button whose press failed (it alone announces it); null when none or not said. */
  failureOriginOf: (jobId: string, segmentId: string) => string | null;
  /** A call for this passage is out. */
  pendingOf: (jobId: string, segmentId: string) => boolean;
}

const NO_QUOTES: readonly Quote[] = [];

/** No hold: the operation runs at once. */
const run = <T,>(operation: () => Promise<T>): Promise<T> => operation();

const QuotesContext = createContext<QuotesValue | null>(null);

/** The quotes of the hearing the Transcript tab is open on; `null` where none can be made. */
export function useQuotes(): QuotesValue | null {
  return useContext(QuotesContext);
}

function failureWords(error: unknown, adding: boolean): string {
  if (error instanceof DecisionError) {
    if (error.code === "decision_issued") return QUOTE_ISSUED;
    if (error.code === "no_quote_target") return QUOTE_NO_TARGET;
  }
  return adding ? QUOTE_ADD_FAILED : QUOTE_REMOVE_FAILED;
}

/**
 * Loads the hearing's decision and offers its quotes. Mount it only where Quote can be offered: a
 * hearing entity with a template, `decision_tab` on, for a role that has the Decision tab (the
 * caller decides; `TabBody`). A read that fails, or a 404 that says the decision is not available,
 * offers nothing and says nothing: the Transcript tab works as it always has.
 */
export function QuotesProvider({
  hearingId,
  enabled = true,
  children,
}: {
  hearingId: string;
  /**
   * Off: no quotes are offered and nothing is read, but the provider stays where it is in the tree,
   * so turning it on (a template is pinned while the judge records) never remounts what it holds.
   */
  enabled?: boolean;
  children: ReactNode;
}) {
  // One provider per hearing: the workspace's (around the tabs and Ask) is used by the Transcript
  // tab's too, so a press in one place is pending, and failed, in the other (DIAAT-545). The tree
  // is the same either way: an inner one for the same hearing hands on the outer one's quotes.
  const outer = useContext(QuotesHearing);
  const own = enabled && outer !== hearingId;
  return (
    <QuotesHearing.Provider value={enabled ? hearingId : outer}>
      <OwnQuotesProvider hearingId={hearingId} enabled={own} off={!enabled}>
        {children}
      </OwnQuotesProvider>
    </QuotesHearing.Provider>
  );
}

/** The hearing an enclosing `QuotesProvider` is for. */
const QuotesHearing = createContext<string | null>(null);

function OwnQuotesProvider({
  hearingId,
  enabled,
  off,
  children,
}: {
  hearingId: string;
  /** This provider offers its own quotes (else it hands on the enclosing one's). */
  enabled: boolean;
  /** Quotes are off here: nothing is offered, whatever encloses it. */
  off: boolean;
  children: ReactNode;
}) {
  const inherited = useContext(QuotesContext);
  const router = useRouter();
  const shared = useDecisionState();
  const sharedLoad =
    enabled && shared?.hearingId === hearingId ? shared.load : null;
  const source = useMemo<DecisionSource | null>(
    () => (enabled && !sharedLoad ? { kind: "hearing", hearingId } : null),
    [enabled, sharedLoad, hearingId]
  );
  // `null` asks for nothing: with the workspace's copy there is no second read.
  const ownLoad = useDecision(source);
  const load = sharedLoad ?? ownLoad;
  // The workspace's save of what is typed in the Decision tab (a no-op when the tab is not open).
  const flushWaiting = sharedLoad ? shared?.flushWaiting : undefined;
  // The Decision tab's saves are held while the quote is out: a save sent meanwhile could answer after
  // it and be measured against the text before the quote (DIAAT-545). At once with no tab open.
  const holdSaves = sharedLoad ? shared?.holdSaves : undefined;
  const latestDocument = sharedLoad ? sharedLoad.latest : undefined;
  const { apply, refresh } = load;
  const document: DecisionDocument | null = load.document;
  const [failures, setFailures] = useState<
    Record<string, { words: string; origin: string | null }>
  >({});
  const [pending, setPending] = useState<ReadonlySet<string>>(() => new Set());
  const pendingRef = useRef<Set<string>>(new Set());
  const documentRef = useRef(document);
  documentRef.current = document;

  const target = useMemo(
    () => (document ? quoteTarget(document) : null),
    [document]
  );
  const issued = document?.state === "issued";
  const quotes = document?.quotes ?? NO_QUOTES;
  const offered = document !== null && target !== null;

  // A failure is announced once, here (the button pressed may be gone by then: Ask minimised, the tab
  // left); each copy of the passage's button shows it.
  const [announced, setAnnounced] = useState("");
  const setFailure = useCallback(
    (key: string, words: string | null, origin: string | null = null) => {
      if (words !== null) setAnnounced(words);
      setFailures((all) => {
        if (words === null) {
          if (!(key in all)) return all;
          const { [key]: _gone, ...rest } = all;
          return rest;
        }
        return { ...all, [key]: { words, origin } };
      });
    },
    []
  );

  const toggle = useCallback(
    async ({ jobId, segmentId, timeLabel, origin, onView }: QuoteRequest) => {
      const from = origin ?? null;
      const key = passageKey(jobId, segmentId);
      const current = documentRef.current;
      // One call per passage at a time; an issued decision takes no change (the button says why).
      if (pendingRef.current.has(key)) return;
      if (!current || current.state === "issued") return;
      pendingRef.current.add(key);
      setPending(new Set(pendingRef.current));
      setFailure(key, null);
      try {
        // What the judge has typed in the Decision tab is saved first (it can be open beside Ask):
        // the server puts the quote into the text as it then is, and a save still waiting would
        // otherwise write over it. With no Decision tab on the page there is nothing to save.
        // The press asked for one thing (add, or take out), chosen now: what happens meanwhile never
        // turns it round.
        const adding = !findQuote(current.quotes, jobId, segmentId);
        if (flushWaiting && !(await flushWaiting())) {
          setFailure(
            key,
            adding ? QUOTE_ADD_UNSAVED : QUOTE_REMOVE_UNSAVED,
            from
          );
          return;
        }
        const now = latestDocument?.() ?? documentRef.current ?? current;
        if (now.state === "issued") {
          setFailure(key, QUOTE_ISSUED, from);
          return;
        }
        const existing = findQuote(now.quotes, jobId, segmentId);
        // Already as asked (the save, or another place, did it meanwhile): nothing to send.
        if (adding === Boolean(existing)) return;
        if (existing) {
          const next = await (holdSaves ?? run)(() =>
            removeQuote(hearingId, existing.id)
          );
          apply(next);
          toast(unquotedMessage(timeLabel));
        } else {
          const next = await (holdSaves ?? run)(() =>
            addQuote(hearingId, {
              job_id: jobId,
              segment_id: segmentId,
            })
          );
          apply(next);
          const made = findQuote(next.quotes, jobId, segmentId);
          const section =
            (made ? next.blocks[made.section_tag]?.label : undefined) ??
            quoteTarget(next)?.label ??
            "";
          toast.success(
            quotedMessage(section, timeLabel, made?.unconfirmed_words === true),
            {
              action: {
                label: "View",
                onClick: () => {
                  router.push(tabHref(hearingId, "decision"));
                  onView?.();
                },
              },
            }
          );
        }
      } catch (caught) {
        setFailure(
          key,
          failureWords(caught, !findQuote(current.quotes, jobId, segmentId)),
          from
        );
        // A refusal that says the decision is not as the page held it carries it as it is now.
        if (caught instanceof DecisionError && caught.document) {
          apply(caught.document);
        } else if (
          caught instanceof DecisionError &&
          caught.code === "no_quote_target"
        ) {
          void refresh();
        }
      } finally {
        pendingRef.current.delete(key);
        setPending(new Set(pendingRef.current));
      }
    },
    [
      hearingId,
      apply,
      refresh,
      router,
      setFailure,
      flushWaiting,
      holdSaves,
      latestDocument,
    ]
  );

  const value = useMemo<QuotesValue>(
    () => ({
      offered,
      issued,
      target,
      quotes,
      isQuoted: (jobId, segmentId) => isQuoted(quotes, jobId, segmentId),
      toggle,
      failureOf: (jobId, segmentId) =>
        failures[passageKey(jobId, segmentId)]?.words ?? null,
      failureOriginOf: (jobId, segmentId) =>
        failures[passageKey(jobId, segmentId)]?.origin ?? null,
      pendingOf: (jobId, segmentId) =>
        pending.has(passageKey(jobId, segmentId)),
    }),
    [offered, issued, target, quotes, toggle, failures, pending]
  );

  return (
    <QuotesContext.Provider value={off ? null : enabled ? value : inherited}>
      {children}
      <span role="status" className="sr-only" data-slot="quote-announcer">
        {enabled ? announced : ""}
      </span>
    </QuotesContext.Provider>
  );
}

/**
 * What "View" in a quote's toast does after it has gone to the Decision tab, where the button sits:
 * the Ask sheet on a narrow screen gets out of the way (DIAAT-545).
 */
const QuoteViewContext = createContext<(() => void) | null>(null);

export const QuoteViewProvider = QuoteViewContext.Provider;

export function useQuoteView(): (() => void) | null {
  return useContext(QuoteViewContext);
}
