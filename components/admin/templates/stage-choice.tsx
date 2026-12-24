"use client";

import Link from "next/link";
import { useId } from "react";
import { stageChoices } from "@/lib/template-publish";
import {
  publishLegend,
  publishSub,
  versionStageChoices,
} from "@/lib/template-versioning";
import type { TemplateStage } from "@/lib/templates-api";
import { cn } from "@/lib/utils";

/**
 * "Who can choose it?" (DIAAT-563 T-10, S-6.9; prototype `publishStep`, line 3645): three radio
 * cards, Draft, Test and Live, each saying in plain words who gets the template. The radios are
 * native (arrow keys move within the group, Space chooses), and the card is the label, so the
 * whole card is the target. Choosing a card does not save.
 *
 * A radio is named by its title ("Live") and described by the sentence under it, which keeps the
 * name short. The selected card has a filled dot as well as a border and tint, and the focused
 * one a 3 px ring, so neither depends on colour (AC-X3, AC-X11).
 */
export function StageChoice({
  value,
  onChange,
  jurisdictionName,
  peopleHref,
  version,
}: {
  value: TemplateStage;
  onChange: (stage: TemplateStage) => void;
  jurisdictionName: string;
  /** Where the test group is chosen (the Manage area's People page). */
  peopleHref: string;
  /**
   * Under `template_versioning`, for a version in progress (unit 25): its number `n` and the live
   * version `m`. The legend asks who gets version `n`, and each card says what it does to it
   * (the cards' own words, with no link to People).
   */
  version?: { n: number; m: number };
}) {
  const base = useId().replace(/:/g, "");
  const choices = version
    ? versionStageChoices(version.n, version.m)
    : stageChoices(jurisdictionName);
  const sub = version ? publishSub(version.n, version.m) : null;
  const subId = `${base}-sub`;
  return (
    <fieldset
      className="m-0 min-w-0 border-0 p-0"
      data-slot="stage-choice"
      aria-describedby={sub ? subId : undefined}
    >
      <legend className="mb-3 p-0">
        <h2 className="text-lg font-semibold">
          {version ? publishLegend(version.n) : "Who can choose it?"}
        </h2>
      </legend>
      {sub ? (
        <p
          id={subId}
          className="-mt-1.5 mb-3 text-sm text-[color:var(--bn-text-2,hsl(var(--muted-foreground)))]"
        >
          {sub}
        </p>
      ) : null}
      <div className="flex flex-col gap-3">
        {choices.map((choice) => {
          const titleId = `${base}-${choice.stage}-title`;
          const textId = `${base}-${choice.stage}-text`;
          const checked = value === choice.stage;
          return (
            <label
              key={choice.stage}
              data-stage={choice.stage}
              className={cn(
                "flex min-h-11 cursor-pointer items-start justify-between gap-3 rounded-[var(--bn-r-lg,0.75rem)] border p-4",
                "border-[color:var(--bn-border-strong,hsl(var(--border)))] bg-[color:var(--bn-surface,hsl(var(--background)))]",
                "has-[:focus-visible]:outline has-[:focus-visible]:outline-[3px] has-[:focus-visible]:outline-offset-2 has-[:focus-visible]:outline-[color:var(--bn-focus,hsl(var(--ring)))]",
                // Forced colours drop the tint and the accent border, so the card keeps a border
                // in a system colour, and the chosen one a thicker one in Highlight (the padding
                // gives back the width so nothing moves).
                "forced-colors:border-[CanvasText]",
                checked &&
                  "border-[color:var(--bn-accent,hsl(var(--primary)))] bg-[color:var(--bn-accent-soft,hsl(var(--accent)))] forced-colors:border-[3px] forced-colors:border-[Highlight] forced-colors:p-[calc(1rem-2px)]"
              )}
            >
              <input
                type="radio"
                name={`${base}-stage`}
                value={choice.stage}
                checked={checked}
                onChange={() => onChange(choice.stage)}
                aria-labelledby={titleId}
                aria-describedby={textId}
                className="peer sr-only"
              />
              <span className="grow">
                <span id={titleId} className="block font-semibold">
                  {choice.title}
                </span>
                <span
                  id={textId}
                  className="block text-sm text-[color:var(--bn-text-2,hsl(var(--muted-foreground)))]"
                >
                  {choice.text}
                  {choice.stage === "test" && !version ? (
                    <>
                      {" "}
                      <span className="whitespace-nowrap">
                        <Link
                          href={peopleHref}
                          className="inline-flex min-h-6 items-center text-[color:var(--bn-accent-text,hsl(var(--primary)))] underline underline-offset-2"
                        >
                          People
                        </Link>
                        .
                      </span>
                    </>
                  ) : null}
                </span>
              </span>
              <span
                aria-hidden="true"
                className={cn(
                  "mt-0.5 grid size-[18px] shrink-0 place-items-center rounded-full border-2 forced-colors:border-[CanvasText]",
                  checked
                    ? "border-[color:var(--bn-accent,hsl(var(--primary)))]"
                    : "border-[color:var(--bn-border-strong,hsl(var(--border)))]"
                )}
              >
                {checked ? (
                  <span
                    data-slot="stage-dot"
                    className="size-2 rounded-full bg-[color:var(--bn-accent,hsl(var(--primary)))] forced-colors:bg-[CanvasText]"
                  />
                ) : null}
              </span>
            </label>
          );
        })}
      </div>
    </fieldset>
  );
}
