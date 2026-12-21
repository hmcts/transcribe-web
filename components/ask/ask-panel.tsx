"use client";

import * as Dialog from "@radix-ui/react-dialog";
import { MessageSquareText } from "lucide-react";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { useAnswerReports } from "@/components/ask/answer-actions";
import { AskConversation } from "@/components/ask/ask-conversation";
import { useMatches } from "@/components/ask/use-matches";
import type { AskSource } from "@/lib/ask/answer";
import { whenSaid } from "@/lib/ask/citations";
import { type FollowedUp, followUpOf } from "@/lib/ask/follow-ups";
import { goesTo } from "@/lib/ask/navigation";
import { useAskConversation } from "@/lib/ask/use-ask-conversation";

/**
 * As wide as the window must be for Ask to sit beside today's hearing page as
 * a column; narrower, it's a sheet over the page. Today's page keeps its own
 * side column, so this is wider than the 1,100 px of the redesign (DIAAT-532),
 * which drops it.
 */
export const ASK_COLUMN_MIN_WIDTH_PX = 1280;
export const ASK_COLUMN_WIDTH_PX = 380;

const MINIMISED = "Ask minimised. Your conversation is kept.";
// Alt+A is left to any other dialog that's open, the Feedback form's included.
const ANOTHER_DIALOG =
  '[role="dialog"]:not([data-ask]), [role="alertdialog"], dialog[open]';
const SAID_AGAIN = String.fromCodePoint(0xa0);
const TITLE = "Ask about this hearing";
const TITLE_CLASS = "text-base font-semibold";

export interface AskPanelProps {
  hearingId: string;
  caseReference: string;
  /** Whether any day of the hearing has its transcript. */
  transcriptReady: boolean;
  /** Whether the hearing has more than one day, so a time needs its day. */
  severalDays: boolean;
  onShowPassage: (source: AskSource, play: boolean) => ShownPassage;
  /** The answer to a passage: what the next speaker said after it, if the page has it, or "loading" while its day is. */
  findReply: (source: AskSource) => AskSource | "loading" | null;
  onStartAgain: () => void;
}

/** Whether a passage was shown, and played: null if its day isn't in the hearing now. */
export type ShownPassage = "playing" | "showing" | null;

const NOT_SHOWN =
  "That passage isn't in this hearing now, so it can't be shown.";
const NOTHING_ASKED = "There's no answer to go to yet. Ask a question first.";
const NOT_FINISHED =
  "The last answer didn't finish, so there's no source to go to.";
const NO_SOURCE = "The last answer has no source to go to.";
const NOTHING_SHOWN = "Go to a passage first, then ask for the answer to it.";
const NO_REPLY = "The answer to that passage can't be found.";
const STILL_LOADING =
  "That day's transcript is still loading. Try again in a moment.";

/** The height of the cookie banner while it's shown, fixed over the bottom of the window. */
function useCookieBannerHeight(): number {
  const [height, setHeight] = useState(0);
  useEffect(() => {
    const banner = document.querySelector(".cookie-banner");
    if (!banner || typeof ResizeObserver === "undefined") return;
    const measure = () =>
      setHeight(Math.ceil(banner.getBoundingClientRect().height));
    measure();
    const resized = new ResizeObserver(measure);
    resized.observe(banner);
    return () => resized.disconnect();
  }, []);
  return height;
}

/**
 * Ask about this hearing (DIAAT-532): a column beside the hearing on a wide
 * window, which can be minimised to a bar in the corner; on a narrower one
 * (or zoomed in), the bar, which opens a sheet over the page. Alt+A opens it.
 * The conversation is kept however it's shown.
 */
export function AskPanel({
  hearingId,
  caseReference,
  transcriptReady,
  severalDays,
  onShowPassage,
  findReply,
  onStartAgain,
}: AskPanelProps) {
  const [mounted, setMounted] = useState(false);
  useEffect(() => setMounted(true), []);
  const wide = useMatches(`(min-width: ${ASK_COLUMN_MIN_WIDTH_PX}px)`);
  const [columnOpen, setColumnOpen] = useState(true);
  const [sheetOpen, setSheetOpen] = useState(false);
  const open = wide ? columnOpen : sheetOpen;
  const openRef = useRef(open);
  openRef.current = open;
  const [newAnswer, setNewAnswer] = useState(false);
  const [draft, setDraft] = useState("");
  const draftRef = useRef(draft);
  draftRef.current = draft;
  const dictatingRef = useRef(false);
  const wentDuringTurn = useRef(0);
  const [shown, setShown] = useState<{ turnId: number; place: number } | null>(
    null
  );
  const [said, setSaid] = useState({ text: "", again: false });
  const announce = useCallback(
    (text: string) => setSaid((last) => ({ text, again: !last.again })),
    []
  );
  const conversation = useAskConversation(hearingId, {
    announce,
    onAnswered: (turn) => {
      if (!openRef.current) setNewAnswer(true);
      const go = goesTo(turn.question);
      const first = turn.sources[0];
      // Not once the judge has turned to something else: Ask minimised, another
      // question begun (typed or dictated), another dialog open over the page
      // (Report a problem's included), or a passage gone to while this one was
      // answered.
      const waiting =
        openRef.current &&
        draftRef.current.trim() === "" &&
        !dictatingRef.current &&
        !document.querySelector(ANOTHER_DIALOG) &&
        wentDuringTurn.current < turn.id;
      return go && first && waiting
        ? goTo(turn.id, 0, first, go === "play")
        : undefined;
    },
  });
  const reports = useAnswerReports(announce);
  const boxRef = useRef<HTMLTextAreaElement>(null);
  const barRef = useRef<HTMLButtonElement>(null);
  const savedScroll = useRef(0);
  const turnsSeen = useRef(0);
  // How the passage last gone to went: "again" goes the same way.
  const wentPlaying = useRef(true);
  const focusNext = useRef<"box" | "bar" | null>(null);
  const focusInColumn = useRef(false);
  const focusOnBar = useRef(false);
  const bannerHeight = useCookieBannerHeight();
  const titleId = useId();

  // Crossing the width (a zoom, a resized window) keeps focus that was in Ask:
  // a column that goes leaves it on the bar, a sheet that goes leaves it on the
  // column or the bar, and a bar that goes leaves it on the column. A narrower
  // window shows the bar, not the sheet.
  const wasWide = useRef(wide);
  useEffect(() => {
    if (wasWide.current === wide) return;
    wasWide.current = wide;
    if (wide && sheetOpen) {
      setSheetOpen(false);
      focusNext.current = columnOpen ? "box" : "bar";
    } else if (wide && columnOpen && focusOnBar.current) {
      focusNext.current = "box";
    } else if (!wide && columnOpen && focusInColumn.current) {
      focusNext.current = "bar";
    }
    focusInColumn.current = false;
    focusOnBar.current = false;
  }, [wide, sheetOpen, columnOpen]);

  useEffect(() => {
    const target =
      focusNext.current === "box"
        ? boxRef.current
        : focusNext.current === "bar"
          ? barRef.current
          : null;
    if (target) {
      focusNext.current = null;
      target.focus();
    }
  });

  const column = mounted && wide && columnOpen;
  useEffect(() => {
    if (!column) return;
    const page = document.documentElement;
    page.style.setProperty("--ask-width", `${ASK_COLUMN_WIDTH_PX}px`);
    return () => {
      page.style.removeProperty("--ask-width");
    };
  }, [column]);

  const restore = useCallback(() => {
    setNewAnswer(false);
    if (wide) {
      setColumnOpen(true);
      focusNext.current = "box";
    } else {
      setSheetOpen(true);
    }
  }, [wide]);

  const minimise = useCallback(() => {
    if (wide) {
      setColumnOpen(false);
      focusInColumn.current = false;
      focusNext.current = "bar";
    } else {
      setSheetOpen(false);
    }
    announce(MINIMISED);
  }, [wide, announce]);

  useEffect(() => {
    if (!mounted) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (
        event.code !== "KeyA" ||
        !event.altKey ||
        event.ctrlKey ||
        event.metaKey ||
        event.shiftKey ||
        event.repeat ||
        document.querySelector(ANOTHER_DIALOG)
      ) {
        return;
      }
      event.preventDefault();
      if (wide && columnOpen) boxRef.current?.focus();
      else if (!wide && sheetOpen) minimise();
      else restore();
    };
    document.addEventListener("keydown", onKeyDown);
    return () => document.removeEventListener("keydown", onKeyDown);
  }, [mounted, wide, columnOpen, sheetOpen, minimise, restore]);

  const showOnPage = (
    turnId: number,
    place: number,
    source: AskSource,
    play: boolean
  ): ShownPassage => {
    const result = onShowPassage(source, play);
    if (result === null) return null;
    wentPlaying.current = play;
    setShown({ turnId, place });
    // On a narrow window the passage would be under the sheet.
    if (!wide) setSheetOpen(false);
    return result;
  };

  const goTo = (
    turnId: number,
    place: number,
    source: AskSource,
    play: boolean
  ): string => {
    const result = showOnPage(turnId, place, source, play);
    if (result === null) return NOT_SHOWN;
    return `${result === "playing" ? "Playing" : "Showing"} ${source.speaker} at ${whenSaid(source, severalDays)}`;
  };

  // "Play that" and the like (DIAAT-535, 4.5.2), answered here: a line that says
  // where the page went, with the passage as its one source.
  const followUp = (question: string): FollowedUp => {
    const kind = followUpOf(question);
    if (!kind) return null;
    const point = shown
      ? conversation.turns.find((turn) => turn.id === shown.turnId)?.sources[
          shown.place
        ]
      : undefined;
    let source: AskSource;
    let play = kind !== "show";
    if (kind === "reply") {
      if (!point) return { problem: NOTHING_SHOWN };
      const reply = findReply(point);
      if (reply === "loading") return { problem: STILL_LOADING };
      if (!reply) return { problem: NO_REPLY };
      source = reply;
    } else if (kind === "again" && point) {
      source = point;
      play = wentPlaying.current;
    } else {
      const last = conversation.turns.at(-1);
      if (!last) return { problem: NOTHING_ASKED };
      if (last.state !== "done") return { problem: NOT_FINISHED };
      const first = last.sources[0];
      if (!first) return { problem: NO_SOURCE };
      source = first;
    }
    const passage: AskSource = { ...source, n: 1 };
    conversation.answerHere(question, (turnId) => {
      const result = showOnPage(turnId, 0, passage, play);
      if (result === null) {
        announce(NOT_SHOWN);
        return { text: NOT_SHOWN, sources: [] };
      }
      const said = `${result === "playing" ? "Playing" : "Here is"} ${passage.speaker} at ${whenSaid(passage, severalDays)}`;
      announce(`${said}.`);
      return { text: `${said} [1].`, sources: [passage] };
    });
    return { problem: null };
  };

  const showPassage = (
    turnId: number,
    place: number,
    source: AskSource,
    play: boolean
  ) => {
    wentDuringTurn.current = conversation.turns.at(-1)?.id ?? 0;
    announce(goTo(turnId, place, source, play));
  };

  const startAgain = () => {
    conversation.clear();
    onStartAgain();
    setShown(null);
    setNewAnswer(false);
    savedScroll.current = 0;
    boxRef.current?.focus();
    announce("New conversation");
  };

  if (!mounted) return null;

  const asked = conversation.turns.length;
  const barNote = newAnswer
    ? "New answer"
    : asked > 0
      ? `${asked} ${asked === 1 ? "question" : "questions"}`
      : null;
  const conversationView = (inSheet: boolean) => (
    <AskConversation
      heading={
        inSheet ? (
          <Dialog.Title className={TITLE_CLASS}>{TITLE}</Dialog.Title>
        ) : (
          <h2 id={titleId} className={TITLE_CLASS}>
            {TITLE}
          </h2>
        )
      }
      hearingId={hearingId}
      caseReference={caseReference}
      transcriptReady={transcriptReady}
      severalDays={severalDays}
      conversation={conversation}
      reports={reports}
      draft={draft}
      onDraftChange={setDraft}
      boxRef={boxRef}
      savedScroll={savedScroll}
      turnsSeen={turnsSeen}
      open={inSheet ? sheetOpen : columnOpen}
      dictating={dictatingRef}
      shown={shown}
      announce={announce}
      onShowPassage={showPassage}
      onFollowUp={followUp}
      onMinimise={minimise}
      onStartAgain={startAgain}
    />
  );

  return (
    <>
      {column && (
        <aside
          aria-labelledby={titleId}
          className="fixed right-0 top-[var(--chrome-top)] z-40 flex flex-col border-l border-border bg-background"
          style={{ width: ASK_COLUMN_WIDTH_PX, bottom: bannerHeight }}
          onFocus={() => {
            focusInColumn.current = true;
          }}
          onBlur={(event) => {
            if (!event.currentTarget.contains(event.relatedTarget)) {
              focusInColumn.current = false;
            }
          }}
        >
          {conversationView(false)}
        </aside>
      )}
      {!open && (
        <button
          ref={barRef}
          type="button"
          aria-keyshortcuts="Alt+A"
          onClick={restore}
          onFocus={() => {
            focusOnBar.current = true;
          }}
          onBlur={() => {
            focusOnBar.current = false;
          }}
          style={{ bottom: `calc(${bannerHeight}px + 1rem)` }}
          className="fixed right-4 z-40 flex items-center gap-2 rounded-full border border-border bg-background px-4 py-2 text-sm font-medium shadow-md hover:bg-muted focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
        >
          <MessageSquareText aria-hidden="true" className="size-4" />
          {TITLE}
          {barNote && (
            <span className="font-normal text-muted-foreground">{barNote}</span>
          )}
        </button>
      )}
      {!wide && (
        <Dialog.Root
          open={sheetOpen}
          onOpenChange={(next) => (next ? restore() : minimise())}
        >
          <Dialog.Portal>
            <Dialog.Overlay className="fixed inset-0 z-50 bg-black/40" />
            <Dialog.Content
              data-ask=""
              aria-describedby={undefined}
              onOpenAutoFocus={(event) => {
                event.preventDefault();
                boxRef.current?.focus();
              }}
              onCloseAutoFocus={(event) => {
                event.preventDefault();
                barRef.current?.focus();
              }}
              className="fixed inset-y-0 right-0 z-50 flex w-full flex-col border-l border-border bg-background shadow-lg"
              style={{ maxWidth: ASK_COLUMN_WIDTH_PX }}
            >
              {conversationView(true)}
            </Dialog.Content>
          </Dialog.Portal>
        </Dialog.Root>
      )}
      {/* Kept readable by a screen reader while the sheet hides the page: Radix leaves live regions be. */}
      <div className="sr-only" aria-live="polite" aria-atomic="true">
        {said.again ? `${said.text}${SAID_AGAIN}` : said.text}
      </div>
    </>
  );
}
