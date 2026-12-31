"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef } from "react";
import { AskConversation } from "@/components/ask/ask-conversation";
import {
  ASK_BOX_ID,
  focusAskBox,
  focusAskPill,
} from "@/components/workspace/ask/ask-focus";
import { useAsk } from "@/components/workspace/ask/ask-provider";
import { dialogIsOpen } from "@/components/workspace/ask/use-ask-shortcut";
import { useDecisionState } from "@/components/workspace/decision/use-decision-state";
import { QuoteViewProvider } from "@/components/workspace/decision/use-quotes";
import { usePlayMoment } from "@/components/workspace/transcript/play-moment";
import { useWorkspace } from "@/components/workspace/workspace-context";
import { announce } from "@/lib/announce";
import type { AskSource } from "@/lib/ask/answer";
import { goesTo } from "@/lib/ask/navigation";
import { replyTo } from "@/lib/ask/passages";
import { type ShownPassage, useAskPassages } from "@/lib/ask/use-ask-passages";
import { useReducedMotion } from "@/lib/ask/use-reduced-motion";
import { hasTranscript } from "@/lib/recording/hearing-days";
import { toast } from "@/lib/toast";
import { cn } from "@/lib/utils";
import { tabHref, type WorkspaceTab } from "@/lib/workspace/tabs";
import { useTranscripts } from "@/providers/transcripts";

export const PAUSE_DICTATION_FIRST =
  "Your notes are being dictated. Pause that first, then dictate your question.";
export const DECISION_NOT_SAVED =
  "Your latest changes to the decision haven't been saved yet, so the transcript wasn't opened. Check the notice on the decision, then try again.";

/**
 * The classes the panel's outer element carries: `ask`, plus the rise-in animation unless the
 * person asked for reduced motion.
 */
export function useAskPanelClass(extra?: string): string {
  const calm = useReducedMotion();
  return cn("ask", !calm && "ask-in", extra);
}

/**
 * Ask in the redesigned workspace, on the page as long as the hearing is (so an answer that comes
 * while the panel is minimised is dealt with): the same conversation as the old hearing page's
 * panel, with its passages shown in the Transcript tab, whichever tab the judge is on.
 *
 * The landmark, the heading's id and the bar are `ask-slot.tsx`'s.
 */
export function AskPanelContents({ tab }: { tab: WorkspaceTab }) {
  const ask = useAsk();
  const { conversation, minimised, narrow } = ask;
  const router = useRouter();
  const workspace = useWorkspace();
  const moments = usePlayMoment();
  const saveDecision = useDecisionState()?.flushWaiting;
  const dictatingNotes = useTranscripts().isRecording;
  const boxRef = useRef<HTMLTextAreaElement>(null);
  const savedScroll = useRef(0);
  const turnsSeen = useRef(0);
  const dictating = useRef(false);

  const hearing = workspace?.hearing ?? null;
  const hearingId = workspace?.hearingId ?? "";
  const days = hearing?.days ?? [];
  const severalDays = days.length > 1;

  // The Transcript tab takes the request once it is there, and does the rest itself.
  const showOnTranscript = (source: AskSource, play: boolean): ShownPassage => {
    if (!moments || !days.some((day) => day.id === source.dayId)) return null;
    const go = () => {
      moments.request({ passage: source, play });
      if (tab !== "transcript") router.push(tabHref(hearingId, "transcript"));
    };
    if (tab === "decision" && saveDecision) {
      // Words typed there are saved before the tab is left; if they cannot be, the page stays.
      void saveDecision().then((saved) => {
        if (saved) go();
        else toast.error(DECISION_NOT_SAVED);
      });
    } else {
      go();
    }
    return play ? "playing" : "showing";
  };

  const findReply = (source: AskSource): AskSource | "loading" | null => {
    const day = days.find((d) => d.id === source.dayId);
    if (!day) return null;
    if (hasTranscript(day)) return replyTo(day, source);
    // Being opened now, or still to be: the passage was gone to, so its day is on its way.
    return workspace?.state?.failedDayIds.has(day.id) ? null : "loading";
  };

  const { goTo, followUp, showPassage } = useAskPassages({
    conversation,
    severalDays,
    announce,
    shown: ask.shown,
    setShown: ask.setShown,
    onShowPassage: showOnTranscript,
    findReply,
    // On a narrow window the passage would be under the sheet.
    onShown: () => {
      if (!narrow || minimised) return;
      ask.close(true);
      focusAskPill();
    },
  });

  // "View" in a quote's toast went to the Decision tab: read when it is pressed (the window may have
  // narrowed since the quote), a sheet that would cover the tab closes and focus goes to the bar.
  const sheetNow = useRef({ narrow, minimised, close: ask.close });
  sheetNow.current = { narrow, minimised, close: ask.close };
  const leaveForTheDecision = useCallback(() => {
    const now = sheetNow.current;
    if (!now.narrow || now.minimised) return;
    now.close(true);
    focusAskPill();
  }, []);

  // Another tab or hearing opened while an answer was being written is the judge turning to
  // something else.
  const { judgeMoves, page } = ask;
  const placeNow = `${hearingId}/${tab}`;
  const lastPlace = useRef(placeNow);
  useEffect(() => {
    if (lastPlace.current === placeNow) return;
    lastPlace.current = placeNow;
    judgeMoves.current += 1;
  }, [placeNow, judgeMoves]);

  // Null: not asked since this page opened, so the judge has been elsewhere since.
  const movesWhenAsked = useRef<number | null>(null);
  const current = {
    recordingHearingId: hearing?.id ?? hearingId,
    onAsked: () => {
      movesWhenAsked.current = judgeMoves.current;
    },
    onAnswered: (turn: (typeof conversation.turns)[number]) => {
      const go = goesTo(turn.question);
      const first = turn.sources[0];
      // Not once the judge has turned to something else.
      const waiting =
        ask.draft.trim() === "" &&
        !dictating.current &&
        !dialogIsOpen() &&
        judgeMoves.current === movesWhenAsked.current;
      return go && first && waiting
        ? goTo(turn.id, 0, first, go === "play")
        : undefined;
    },
  };
  const latest = useRef(current);
  latest.current = current;
  useEffect(() => {
    const mine = {
      get recordingHearingId() {
        return latest.current.recordingHearingId;
      },
      onAsked: () => latest.current.onAsked(),
      onAnswered: (turn: (typeof conversation.turns)[number]) =>
        latest.current.onAnswered(turn),
    };
    page.current = mine;
    return () => {
      if (page.current === mine) page.current = null;
    };
  }, [page]);

  if (minimised) return null;
  return (
    // "View" in a quote's toast goes to the Decision tab: on a narrow screen the sheet would cover it.
    <QuoteViewProvider value={leaveForTheDecision}>
      <AskConversation
        heading={
          <h2 id="ask-h" className="text-base font-semibold">
            Ask about this hearing
          </h2>
        }
        hearingId={hearing?.id ?? hearingId}
        caseReference={workspace?.caseReference ?? ""}
        transcriptReady={days.some((day) => day.status === "COMPLETED")}
        severalDays={severalDays}
        conversation={conversation}
        reports={ask.reports}
        draft={ask.draft}
        onDraftChange={ask.setDraft}
        boxRef={boxRef}
        boxId={ASK_BOX_ID}
        microphoneInUse={dictatingNotes ? PAUSE_DICTATION_FIRST : null}
        savedScroll={savedScroll}
        turnsSeen={turnsSeen}
        open
        dictating={dictating}
        shown={ask.shown}
        announce={announce}
        onShowPassage={showPassage}
        onFollowUp={followUp}
        onMinimise={() => {
          ask.close();
          // The panel leaves the page: focus goes to the bar that takes its place.
          focusAskPill();
        }}
        onStartAgain={() => {
          ask.newConversation();
          savedScroll.current = 0;
          // This button leaves the page with the conversation: focus goes to the box.
          focusAskBox();
        }}
      />
    </QuoteViewProvider>
  );
}
