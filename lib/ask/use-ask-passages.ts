"use client";

import { useRef } from "react";
import type { AskSource } from "@/lib/ask/answer";
import { whenSaid } from "@/lib/ask/citations";
import { type FollowedUp, followUpOf } from "@/lib/ask/follow-ups";
import type { useAskConversation } from "@/lib/ask/use-ask-conversation";

/** null: the passage's day isn't in the hearing now. */
export type ShownPassage = "playing" | "showing" | null;

/** The source last gone to: which answer's, and its place in that answer's list. */
export interface ShownSource {
  turnId: number;
  place: number;
}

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

interface Options {
  conversation: ReturnType<typeof useAskConversation>;
  severalDays: boolean;
  announce: (text: string) => void;
  shown: ShownSource | null;
  setShown: (shown: ShownSource) => void;
  onShowPassage: (source: AskSource, play: boolean) => ShownPassage;
  findReply: (source: AskSource) => AskSource | "loading" | null;
  /** A passage has been gone to: a sheet over the page makes way for it. */
  onShown: () => void;
}

/** Going to the passages an answer names, and the follow-ups the panel answers itself (DIAAT-535). */
export function useAskPassages({
  conversation,
  severalDays,
  announce,
  shown,
  setShown,
  onShowPassage,
  findReply,
  onShown,
}: Options) {
  // "Again" goes the same way.
  const wentPlaying = useRef(true);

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
    onShown();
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
  ) => announce(goTo(turnId, place, source, play));

  return { goTo, followUp, showPassage };
}
