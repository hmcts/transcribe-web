"use client";

import { useEffect, useId, useRef, useState } from "react";

import {
  type ClaimTag,
  dictationGuidance,
  type HelpContext,
  useHelpContext,
} from "@/components/help/help-topics";
import { Button } from "@/components/ui/button";
import { announce } from "@/lib/announce";

// The Quick start card on Help (content-4, DIAAT-567c, S-1.7).
//
// Five steps, each describing a screen, so a step is shown only when that
// screen has shipped for this user (`ctx.screens`, lib/help-screens.ts) and the
// permission and dictation conditions hold (D33, D34, D14). With fewer than
// three steps left the card is not drawn at all. Claims discipline (D39): every
// step is tagged S (it ships with its screen); none is O.
//
// Announcement (the acceptance behaviour): one polite message, "Step n of N:
// title", through the shell's announcer (`announce`, the `#sr-status` region
// mounted in app/layout.tsx). The "Step n of N" counter is deliberately not a
// live region, or the step would be spoken twice.

export const MIN_QUICK_START_STEPS = 3;

export interface QuickStartStep {
  id: string;
  title: string;
  text: string;
  show: (ctx: HelpContext) => boolean;
  claims: readonly { tag: ClaimTag; about: string }[];
}

export const QUICK_START_STEPS: readonly QuickStartStep[] = [
  {
    id: "start",
    title: "Start a new hearing",
    // The button names are the labels Today and Hearings ship: Today has "Dictate a
    // decision" (dictation on); Hearings has "New hearing" when the new hearing page is
    // on, else "Dictate a decision". The copy is true in either case.
    text: "From Today or Hearings, choose “Dictate a decision” or “New hearing”. Pick the template, give the case number and date.",
    show: (ctx) =>
      ctx.screens.hearings &&
      (ctx.can("dictation.use") || ctx.can("recording.own")),
    claims: [
      {
        tag: "S",
        about: "the Today and Hearings buttons, and the new hearing form",
      },
    ],
  },
  {
    id: "details",
    title: "Answer the questions",
    text: "In Details, answer the template’s questions. You can do this before, during or after dictating.",
    show: (ctx) => ctx.screens.details && dictationGuidance(ctx),
    claims: [
      {
        tag: "S",
        about: "the Details tab and its order relative to dictating",
      },
    ],
  },
  {
    id: "dictate",
    title: "Dictate",
    // Agrees with the Dictating topic: Alt + a number is described only with Notes.
    text: "In Notes, press Record and speak. Switch section with Alt + a number. Pause when you stop.",
    show: (ctx) => ctx.screens.notes && dictationGuidance(ctx),
    claims: [{ tag: "S", about: "Record in Notes, Alt + a number, pausing" }],
  },
  {
    id: "check",
    title: "Check the decision",
    text: "In Decision, read the draft. Fix anything the checklist lists.",
    show: (ctx) => ctx.screens.decision && dictationGuidance(ctx),
    claims: [
      { tag: "S", about: "the Decision tab, the draft and its checklist" },
    ],
  },
  {
    id: "download",
    title: "Download",
    // "Ready to issue" is an explicit judge action (D3) and Issued locks nothing in
    // phase 1 (D28), so nothing here says the decision is locked.
    text: "Download the Word document, or mark the decision as ready to issue.",
    show: (ctx) => ctx.screens.decision && dictationGuidance(ctx),
    claims: [
      {
        tag: "S",
        about: "Word download and Ready to issue (D3, D28: no lock claimed)",
      },
    ],
  },
];

/** The steps that apply to this user, in order; empty when fewer than three apply. */
export function visibleSteps(ctx: HelpContext): QuickStartStep[] {
  const steps = QUICK_START_STEPS.filter((step) => step.show(ctx));
  return steps.length >= MIN_QUICK_START_STEPS ? steps : [];
}

type Direction = "previous" | "next";

export function QuickStart() {
  const ctx = useHelpContext();
  const steps = visibleSteps(ctx);
  const headingId = useId();
  const [requested, setStep] = useState(0);
  const previousRef = useRef<HTMLButtonElement>(null);
  const nextRef = useRef<HTMLButtonElement>(null);
  // Which button focus goes to after the step has changed (set by a click).
  const focusAfter = useRef<Direction | null>(null);

  // If the number of steps shrinks (a flag switched off), stay on a step that exists.
  const count = steps.length;
  const index = Math.min(requested, Math.max(count - 1, 0));

  // biome-ignore lint/correctness/useExhaustiveDependencies: runs after each step change only
  useEffect(() => {
    const target = focusAfter.current;
    if (!target) return;
    focusAfter.current = null;
    (target === "previous" ? previousRef : nextRef).current?.focus();
  }, [index]);

  if (count === 0) return null;

  const first = index === 0;
  const last = index === count - 1;
  const step = steps[index];

  function go(direction: Direction) {
    const target = Math.max(
      0,
      Math.min(count - 1, index + (direction === "next" ? 1 : -1))
    );
    if (target === index) return;
    // Focus stays on the button just pressed if it is still enabled, else moves to the
    // other one, so it is never lost to the body when the pressed button disables.
    const stillEnabled = direction === "next" ? target < count - 1 : target > 0;
    focusAfter.current = stillEnabled
      ? direction
      : direction === "next"
        ? "previous"
        : "next";
    setStep(target);
    announce(`Step ${target + 1} of ${count}: ${steps[target].title}`);
  }

  return (
    <section
      aria-labelledby={headingId}
      className="mb-6 rounded-lg border bg-card p-5"
    >
      <div className="flex items-baseline justify-between gap-4">
        <h2 id={headingId} className="text-[17px] font-semibold">
          Quick start
        </h2>
        {/* Not a live region: the step is announced once, through announce(). */}
        <span className="text-sm text-muted-foreground">
          {`Step ${index + 1} of ${count}`}
        </span>
      </div>
      {/* Decoration: the counter and the heading say where the person is. A colour change only. */}
      <ol aria-hidden="true" className="my-3 flex list-none gap-1.5 p-0">
        {steps.map((s, i) => (
          <li
            key={s.id}
            data-filled={i <= index ? "true" : "false"}
            className={
              i <= index
                ? "h-1 flex-1 rounded-sm bg-[color:var(--bn-accent,hsl(var(--primary)))] forced-colors:bg-[Highlight]"
                : "h-1 flex-1 rounded-sm bg-[color:var(--bn-surface-3,hsl(var(--muted)))] forced-colors:bg-[GrayText]"
            }
          />
        ))}
      </ol>
      <h3 className="mb-1 text-base font-semibold">{`${index + 1}. ${step.title}`}</h3>
      <p className="text-sm text-muted-foreground">{step.text}</p>
      <div className="mt-3.5 flex gap-2">
        <Button
          ref={previousRef}
          type="button"
          variant="outline"
          size="sm"
          disabled={first}
          onClick={() => go("previous")}
        >
          Previous
        </Button>
        <Button
          ref={nextRef}
          type="button"
          size="sm"
          disabled={last}
          onClick={() => go("next")}
        >
          Next
        </Button>
      </div>
    </section>
  );
}
