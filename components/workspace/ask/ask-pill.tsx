"use client";

import { ChevronUp, MessageSquare } from "lucide-react";
import { ASK_PILL_ID, focusAskBox } from "@/components/workspace/ask/ask-focus";
import { useAsk } from "@/components/workspace/ask/ask-provider";
import { useReducedMotion } from "@/lib/ask/use-reduced-motion";
import { cn } from "@/lib/utils";

export function questionCountText(n: number): string {
  return `${n} question${n === 1 ? "" : "s"}`;
}

/**
 * The minimised bar (P:5055-5060): one control in the bottom-right corner that brings the
 * conversation back. It shows "New answer" when one arrived while it was minimised, else the
 * number of questions asked.
 *
 * The accessible name starts with the visible text (AC-X6): "Ask about this hearing, new answer.
 * Open". Alt+A is advertised through `aria-keyshortcuts`; the handler itself is `ask-4`'s.
 */
export function AskPill() {
  const { hearingId, minimised, unseen, conversation, open } = useAsk();
  const questionCount = conversation.turns.length;
  const calm = useReducedMotion();
  if (!hearingId || !minimised) return null;

  const extra = unseen
    ? "New answer"
    : questionCount > 0
      ? questionCountText(questionCount)
      : "";
  const label = `Ask about this hearing${extra ? `, ${extra.toLowerCase()}` : ""}. Open`;

  return (
    <button
      type="button"
      id={ASK_PILL_ID}
      className={cn("ask-pill", !calm && "ask-pill-in")}
      aria-expanded="false"
      aria-keyshortcuts="Alt+A"
      aria-label={label}
      onClick={() => {
        open();
        focusAskBox();
      }}
    >
      <MessageSquare aria-hidden="true" className="ask-pill-icon" />
      <span className="ask-pill-text">Ask about this hearing</span>
      {unseen ? (
        <span className="ask-badge">{extra}</span>
      ) : extra ? (
        <span className="ask-pill-count">{extra}</span>
      ) : null}
      <ChevronUp aria-hidden="true" className="ask-pill-chev" />
    </button>
  );
}
