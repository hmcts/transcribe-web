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
  text: string;
  sources: AskSource[];
  problem?: string;
  tag?: AskTag;
}

interface Options {
  /** Only what happens in the hearing in view is said. */
  announce: (text: string) => void;
  /** The recording's hearing to ask about, when it isn't the one the conversation is kept by. */
  askedOf?: () => string;
  onAsked?: () => void;
  /** What it returns is said after the answer. */
  onAnswered?: (turn: Turn, hearingId: string) => string | undefined;
}

const NONE: Turn[] = [];
const WRITING: readonly TurnState[] = ["searching", "answering"];

export function sourcesBelow(count: number): string {
  if (count === 0) return "";
  return count === 1 ? "1 source below." : `${count} sources below.`;
}

/** The conversation of the hearing in view. Another hearing's is kept until the page goes. */
export function useAskConversation(hearingId: string, options: Options) {
  const [all, setAll] = useState<Record<string, Turn[]>>({});
  const turns = all[hearingId] ?? NONE;
  const running = useRef(
    new Map<string, { id: number; controller: AbortController }>()
  );
  const inView = useRef(hearingId);
  inView.current = hearingId;
  const lastId = useRef(0);
  const told = useRef(options);
  told.current = options;

  useEffect(() => {
    const questions = running.current;
    return () => {
      for (const { controller } of questions.values()) controller.abort();
      questions.clear();
    };
  }, []);

  const setTurns = useCallback(
    (next: (turns: Turn[]) => Turn[]) =>
      setAll((now) => ({ ...now, [hearingId]: next(now[hearingId] ?? NONE) })),
    [hearingId]
  );
  const change = useCallback(
    (id: number, next: (turn: Turn) => Turn) =>
      setTurns((kept) =>
        kept.map((turn) => (turn.id === id ? next(turn) : turn))
      ),
    [setTurns]
  );

  const ask = useCallback(
    async (question: string) => {
      if (running.current.has(hearingId)) return;
      const id = ++lastId.current;
      const controller = new AbortController();
      running.current.set(hearingId, { id, controller });
      const say = (text: string) => {
        if (inView.current === hearingId) told.current.announce(text);
      };
      told.current.onAsked?.();
      setTurns((kept) => [
        ...kept,
        { id, question, state: "searching", text: "", sources: [] },
      ]);
      say("Searching");
      let text = "";
      let sources: AskSource[] = [];
      let tag: AskTag | undefined;
      const fail = (problem: string) => {
        change(id, (turn) => ({ ...turn, state: "failed", problem }));
        say(problem);
      };
      try {
        for await (const event of askAbout(
          told.current.askedOf?.() ?? hearingId,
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
            const after = told.current.onAnswered?.(done, hearingId);
            const words = wordsOf(blocksOf(text), sources);
            say(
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
        if (running.current.get(hearingId)?.id === id) {
          running.current.delete(hearingId);
        }
      }
    },
    [hearingId, change, setTurns]
  );

  const stop = useCallback(() => {
    const now = running.current.get(hearingId);
    if (!now) return;
    running.current.delete(hearingId);
    now.controller.abort();
    change(now.id, (turn) => ({ ...turn, state: "stopped" }));
    told.current.announce("Stopped");
  }, [hearingId, change]);

  const answerHere = useCallback(
    (
      question: string,
      answer: (id: number) => { text: string; sources: AskSource[] }
    ) => {
      if (running.current.has(hearingId)) return;
      const id = ++lastId.current;
      const { text, sources } = answer(id);
      setTurns((kept) => [
        ...kept,
        { id, question, state: "done", text, sources },
      ]);
    },
    [hearingId, setTurns]
  );

  const clear = useCallback(() => {
    running.current.get(hearingId)?.controller.abort();
    running.current.delete(hearingId);
    setTurns(() => NONE);
  }, [hearingId, setTurns]);

  const answering = turns.some((turn) => WRITING.includes(turn.state));
  return { turns, answering, ask, answerHere, stop, clear };
}
