"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  AskRefusal,
  type AskSource,
  type AskTag,
  askAbout,
  COULD_NOT_FINISH,
} from "@/lib/ask/answer";
import { blocksOf, wordsOf } from "@/lib/ask/citations";

export type TurnState =
  | "searching"
  | "answering"
  | "done"
  | "stopped"
  | "failed";

export interface Turn {
  id: number;
  question: string;
  state: TurnState;
  /** As much of the answer as has come. */
  text: string;
  /** The passages a complete answer cites, in the order it first cites them. */
  sources: AskSource[];
  /** Why there's no answer, when it failed. */
  problem?: string;
  tag?: AskTag;
}

interface Options {
  announce: (text: string) => void;
  /** Called with an answer when it's complete: what it returns is said after the answer. */
  onAnswered?: (turn: Turn) => string | undefined;
}

const WRITING: readonly TurnState[] = ["searching", "answering"];

export function sourcesBelow(count: number): string {
  if (count === 0) return "";
  return count === 1 ? "1 source below." : `${count} sources below.`;
}

/**
 * A conversation about one hearing (DIAAT-531): it lasts as long as the page,
 * and leaving the page stops an answer still being written. One question is
 * answered at a time.
 */
export function useAskConversation(hearingId: string, options: Options) {
  const [turns, setTurns] = useState<Turn[]>([]);
  const running = useRef<{ id: number; controller: AbortController } | null>(
    null
  );
  const lastId = useRef(0);
  const told = useRef(options);
  told.current = options;

  useEffect(() => () => running.current?.controller.abort(), []);

  const change = useCallback(
    (id: number, next: (turn: Turn) => Turn) =>
      setTurns((all) =>
        all.map((turn) => (turn.id === id ? next(turn) : turn))
      ),
    []
  );

  const ask = useCallback(
    async (question: string) => {
      if (running.current) return;
      const id = ++lastId.current;
      const controller = new AbortController();
      running.current = { id, controller };
      setTurns((all) => [
        ...all,
        { id, question, state: "searching", text: "", sources: [] },
      ]);
      told.current.announce("Searching");
      let text = "";
      let sources: AskSource[] = [];
      let tag: AskTag | undefined;
      const fail = (problem: string) => {
        change(id, (turn) => ({ ...turn, state: "failed", problem }));
        told.current.announce(problem);
      };
      try {
        for await (const event of askAbout(
          hearingId,
          question,
          controller.signal
        )) {
          if (controller.signal.aborted) return;
          if (event.type === "text") {
            text += event.text;
            const sofar = text;
            change(id, (turn) => ({
              ...turn,
              state: "answering",
              text: sofar,
            }));
          } else if (event.type === "tag") {
            tag = event.tag;
            const given = tag;
            change(id, (turn) => ({ ...turn, tag: given }));
          } else if (event.type === "replace") {
            text = event.text;
            const instead = text;
            change(id, (turn) => ({
              ...turn,
              state: "answering",
              text: instead,
            }));
          } else if (event.type === "sources") {
            sources = event.sources;
          } else if (event.type === "done") {
            const done: Turn = { id, question, state: "done", text, sources };
            if (tag) done.tag = tag;
            change(id, () => done);
            const after = told.current.onAnswered?.(done);
            const words = wordsOf(blocksOf(text), sources);
            told.current.announce(
              [words, sourcesBelow(sources.length), after]
                .filter(Boolean)
                .join(" ")
            );
          } else {
            fail(event.message);
          }
        }
      } catch (err) {
        if (!controller.signal.aborted) {
          fail(err instanceof AskRefusal ? err.message : COULD_NOT_FINISH);
        }
      } finally {
        if (running.current?.id === id) running.current = null;
      }
    },
    [hearingId, change]
  );

  const stop = useCallback(() => {
    const now = running.current;
    if (!now) return;
    running.current = null;
    now.controller.abort();
    change(now.id, (turn) => ({ ...turn, state: "stopped" }));
    told.current.announce("Stopped");
  }, [change]);

  /** A follow-up answered here and at once, without asking the API (DIAAT-535). */
  const answerHere = useCallback(
    (
      question: string,
      answer: (id: number) => { text: string; sources: AskSource[] }
    ) => {
      if (running.current) return;
      const id = ++lastId.current;
      const { text, sources } = answer(id);
      setTurns((all) => [
        ...all,
        { id, question, state: "done", text, sources },
      ]);
    },
    []
  );

  const clear = useCallback(() => {
    running.current?.controller.abort();
    running.current = null;
    setTurns([]);
  }, []);

  const answering = turns.some((turn) => WRITING.includes(turn.state));
  return { turns, answering, ask, answerHere, stop, clear };
}
