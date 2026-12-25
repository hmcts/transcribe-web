"use client";

import type React from "react";
import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  type AnswerReports,
  useAnswerReports,
} from "@/components/ask/answer-actions";
import { announce } from "@/lib/announce";
import type { AskPassage } from "@/lib/ask/passages";
import { type Turn, useAskConversation } from "@/lib/ask/use-ask-conversation";
import type { ShownSource } from "@/lib/ask/use-ask-passages";
import { useNarrow } from "@/lib/ask/use-narrow";

/**
 * The state of Ask about this hearing in the redesigned workspace (DIAAT-532): each hearing's
 * conversation, what is typed, the bar or the panel, and the passage last gone to. The answering is
 * the same as on the old hearing page (`lib/ask`, `components/ask`); no UI lives here.
 *
 * It sits above the hearing routes, so a conversation survives moving between a hearing's tabs and
 * back to a hearing seen earlier in this visit. Everything is in browser memory: nothing is written
 * to localStorage, sessionStorage, IndexedDB or the server (D38), and a reload clears it.
 * `hearingId` is the hearing in view, or null on a page that is not a hearing's or with Ask off.
 */

export const ASK_COPY = {
  newConversation: "New conversation",
  minimised: "Ask minimised. Your conversation is kept.",
} as const;

interface HearingState {
  /** What is in the box. */
  draft: string;
  /** An answer arrived while the panel was minimised, or while another hearing was in view. */
  unseen: boolean;
  /** The source last gone to. */
  shown: ShownSource | null;
  /** Its passage, marked "From Ask" in the transcript. */
  passage: AskPassage | null;
}

const EMPTY: HearingState = {
  draft: "",
  unseen: false,
  shown: null,
  passage: null,
};

/** What the hearing's page tells the state while it is open. */
export interface AskPage {
  /** The recording's hearing, which the API is asked about: a hearing's page can have an id of its own. */
  recordingHearingId: string;
  onAsked: () => void;
  /** An answer has come: go to its passage if the question asked for that. What it returns is said. */
  onAnswered: (turn: Turn) => string | undefined;
}

export interface AskValue extends HearingState {
  /** The hearing in view, or null. */
  hearingId: string | null;
  conversation: ReturnType<typeof useAskConversation>;
  reports: AnswerReports;
  /** 1100 px and below: the panel is a bar that opens as a sheet. */
  narrow: boolean;
  /** The bar rather than the panel: wide and narrow are remembered separately (P:4895). */
  minimised: boolean;
  /** Wide and not minimised: the column beside the hearing. */
  docked: boolean;
  setDraft: (text: string) => void;
  setShown: (shown: ShownSource) => void;
  setPassage: (passage: AskPassage) => void;
  /** How often the judge has gone somewhere in the transcript themself: an answer doesn't move them after. */
  judgeMoves: React.MutableRefObject<number>;
  /** The open hearing's page. Null while none is open. */
  page: React.MutableRefObject<AskPage | null>;
  newConversation: () => void;
  /** Open the panel or sheet, and clear "New answer". */
  open: () => void;
  /** Minimise. Announces that the conversation is kept unless `quiet`. */
  close: (quiet?: boolean) => void;
}

/** Where Ask is on the page: all the workspace around it needs. */
export type AskPlace = Pick<
  AskValue,
  "hearingId" | "narrow" | "minimised" | "docked"
>;

/** What the Transcript tab shares with Ask. */
export type AskInTranscript = Pick<
  AskValue,
  "passage" | "setPassage" | "judgeMoves"
>;

const AskContext = createContext<AskValue | null>(null);
// Apart from the rest, which changes with every key typed and every piece of an answer: the page
// around Ask, and a long transcript above all, must not be drawn again for those.
const AskPlaceContext = createContext<AskPlace | null>(null);
const AskInTranscriptContext = createContext<AskInTranscript | null>(null);

export function useAsk(): AskValue {
  const value = useContext(AskContext);
  if (!value) throw new Error("useAsk must be used inside an AskProvider");
  return value;
}

/** Null outside a provider: the workspace around Ask exists without it. */
export function useAskPlace(): AskPlace | null {
  return useContext(AskPlaceContext);
}

/** Null outside a provider. */
export function useAskInTranscript(): AskInTranscript | null {
  return useContext(AskInTranscriptContext);
}

export function AskProvider({
  hearingId,
  children,
}: {
  hearingId: string | null;
  children: React.ReactNode;
}) {
  const narrow = useNarrow();
  const [miniWide, setMiniWide] = useState(false);
  const [miniNarrow, setMiniNarrow] = useState(true);
  const minimised = narrow ? miniNarrow : miniWide;
  const [byHearing, setByHearing] = useState<Record<string, HearingState>>({});
  const judgeMoves = useRef(0);
  const page = useRef<AskPage | null>(null);

  // What an answer needs when it comes, without going stale.
  const latest = useRef({ minimised, hearingId });
  latest.current = { minimised, hearingId };

  const patch = useCallback(
    (id: string | null, change: Partial<HearingState>) => {
      if (!id) return;
      setByHearing((all) => ({
        ...all,
        [id]: { ...(all[id] ?? EMPTY), ...change },
      }));
    },
    []
  );

  const conversation = useAskConversation(hearingId ?? "", {
    announce,
    askedOf: () => page.current?.recordingHearingId ?? hearingId ?? "",
    onAsked: () => page.current?.onAsked(),
    onAnswered: (turn, askedIn) => {
      const inView = latest.current.hearingId === askedIn;
      // Unseen when the bar is showing, or when the hearing is no longer the one in view.
      if (!inView || latest.current.minimised) {
        patch(askedIn, { unseen: true });
        return undefined;
      }
      return page.current?.onAnswered(turn);
    },
  });
  const reports = useAnswerReports(announce);
  const state = (hearingId && byHearing[hearingId]) || EMPTY;

  const setDraft = useCallback(
    (draft: string) => patch(hearingId, { draft }),
    [hearingId, patch]
  );
  const setShown = useCallback(
    (shown: ShownSource) => patch(hearingId, { shown }),
    [hearingId, patch]
  );
  const setPassage = useCallback(
    (passage: AskPassage) => patch(hearingId, { passage }),
    [hearingId, patch]
  );

  const clear = conversation.clear;
  const newConversation = useCallback(() => {
    if (!hearingId) return;
    clear();
    patch(hearingId, { unseen: false, shown: null, passage: null });
    announce(ASK_COPY.newConversation);
  }, [hearingId, clear, patch]);

  const open = useCallback(() => {
    if (narrow) setMiniNarrow(false);
    else setMiniWide(false);
    patch(hearingId, { unseen: false });
  }, [narrow, hearingId, patch]);

  const close = useCallback(
    (quiet?: boolean) => {
      if (narrow) setMiniNarrow(true);
      else setMiniWide(true);
      if (!quiet) announce(ASK_COPY.minimised);
    },
    [narrow]
  );

  const value = useMemo<AskValue>(
    () => ({
      ...state,
      hearingId,
      conversation,
      reports,
      narrow,
      minimised,
      docked: !narrow && !miniWide,
      setDraft,
      setShown,
      setPassage,
      judgeMoves,
      page,
      newConversation,
      open,
      close,
    }),
    [
      state,
      hearingId,
      conversation,
      reports,
      narrow,
      minimised,
      miniWide,
      setDraft,
      setShown,
      setPassage,
      newConversation,
      open,
      close,
    ]
  );

  const docked = !narrow && !miniWide;
  const place = useMemo<AskPlace>(
    () => ({ hearingId, narrow, minimised, docked }),
    [hearingId, narrow, minimised, docked]
  );
  const { passage } = state;
  const inTranscript = useMemo<AskInTranscript>(
    () => ({ passage, setPassage, judgeMoves }),
    [passage, setPassage]
  );

  return (
    <AskPlaceContext.Provider value={place}>
      <AskInTranscriptContext.Provider value={inTranscript}>
        <AskContext.Provider value={value}>{children}</AskContext.Provider>
      </AskInTranscriptContext.Provider>
    </AskPlaceContext.Provider>
  );
}
