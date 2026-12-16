"use client";

import * as Dialog from "@radix-ui/react-dialog";
import { MessageSquareText } from "lucide-react";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { AskConversation } from "@/components/ask/ask-conversation";
import { useMatches } from "@/components/ask/use-matches";
import type { AskSource } from "@/lib/ask/answer";
import { whenSaid } from "@/lib/ask/citations";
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
  /** Shows a cited passage on the page, and plays from it if `play`. */
  onShowPassage: (source: AskSource, play: boolean) => void;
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
    onAnswered: () => {
      if (!openRef.current) setNewAnswer(true);
    },
  });
  const boxRef = useRef<HTMLTextAreaElement>(null);
  const barRef = useRef<HTMLButtonElement>(null);
  const savedScroll = useRef(0);
  const focusNext = useRef<"box" | "bar" | null>(null);
  const focusInColumn = useRef(false);
  const titleId = useId();

  // Crossing the width (a zoom, a resized window) keeps focus that was in Ask:
  // a column that goes leaves it on the bar, and a sheet that goes leaves it on
  // the column, or the bar. A narrower window shows the bar, not the sheet.
  const wasWide = useRef(wide);
  useEffect(() => {
    if (wasWide.current === wide) return;
    wasWide.current = wide;
    if (wide && sheetOpen) {
      setSheetOpen(false);
      focusNext.current = columnOpen ? "box" : "bar";
    } else if (!wide && columnOpen && focusInColumn.current) {
      focusNext.current = "bar";
    }
    focusInColumn.current = false;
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

  const showPassage = (
    turnId: number,
    place: number,
    source: AskSource,
    play: boolean
  ) => {
    setShown({ turnId, place });
    onShowPassage(source, play);
    // On a narrow window the passage would be under the sheet.
    if (!wide) setSheetOpen(false);
    announce(
      `${play ? "Playing" : "Showing"} ${source.speaker} at ${whenSaid(source, severalDays)}`
    );
  };

  const startAgain = () => {
    conversation.clear();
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
      caseReference={caseReference}
      transcriptReady={transcriptReady}
      severalDays={severalDays}
      conversation={conversation}
      draft={draft}
      onDraftChange={setDraft}
      boxRef={boxRef}
      savedScroll={savedScroll}
      shown={shown}
      announce={announce}
      onShowPassage={showPassage}
      onMinimise={minimise}
      onStartAgain={startAgain}
    />
  );

  return (
    <>
      {column && (
        <aside
          aria-labelledby={titleId}
          className="fixed bottom-0 right-0 top-[var(--chrome-top)] z-40 flex flex-col border-l border-border bg-background"
          style={{ width: ASK_COLUMN_WIDTH_PX }}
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
          className="fixed bottom-4 right-4 z-40 flex items-center gap-2 rounded-full border border-border bg-background px-4 py-2 text-sm font-medium shadow-md hover:bg-muted focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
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
