"use client";

import { Link2 } from "lucide-react";
import { useId } from "react";
import {
  dayCountLabel,
  type HearingMatch,
  matchDateRange,
} from "@/lib/hearings/match";
import { cn } from "@/lib/utils";
import type { SmartMatch } from "./use-smart-match";

// DIAAT-560c, D5 (P:3095-3096, 3125-3131; `.match` P:426, `.choice` P:427-434):
// "This looks like {reference}". The judge chooses between adding the file as
// the next day of a hearing they already have, and "It's a different hearing".
// Nothing is chosen for them: the prototype preselects the match (P:3096), which
// would merge their work by default; D5 says never auto-merge (SD-hearings-4).
//
// The card comes and goes by itself as the reference settles, so a status
// region that is always in the page says so (WCAG 4.1.3) and focus is never
// moved. It sits after the fields, so it cannot shift what is being typed in.

interface ChoiceProps {
  name: string;
  value: string;
  checked: boolean;
  onSelect: () => void;
  title: string;
  detail: string;
}

function Choice({
  name,
  value,
  checked,
  onSelect,
  title,
  detail,
}: ChoiceProps) {
  return (
    <label
      className={cn(
        "flex w-full cursor-pointer items-start gap-3 rounded-lg border bg-card px-4 py-3.5 text-left",
        "hover:border-foreground/40 has-[:focus-visible]:ring-2 has-[:focus-visible]:ring-ring has-[:focus-visible]:ring-offset-2",
        checked ? "border-primary ring-1 ring-primary" : "border-border"
      )}
    >
      <input
        type="radio"
        name={name}
        value={value}
        checked={checked}
        onChange={onSelect}
        className="sr-only"
      />
      <span className="grow">
        <span className="block font-semibold">{title}</span>
        <span className="block text-sm text-muted-foreground">{detail}</span>
      </span>
      {/* The mark; the real control is the hidden radio. */}
      <span
        aria-hidden="true"
        className={cn(
          "mt-0.5 size-[18px] shrink-0 rounded-full border-[1.5px] border-muted-foreground",
          checked && "border-[5px] border-primary"
        )}
      />
    </label>
  );
}

/** A hearing with no recording yet (made by New hearing, perhaps with a dictation): the recording is its first. */
function hasNoRecording(match: HearingMatch): boolean {
  return match.dayCount === 0;
}

function titleFor(match: HearingMatch): string {
  return hasNoRecording(match)
    ? `Add this recording to ${match.reference}`
    : `Add as day ${match.dayCount + 1} of ${match.reference}`;
}

function detailFor(match: HearingMatch, several: boolean): string {
  if (hasNoRecording(match)) {
    return match.hasDictation
      ? "Has a dictation and no recording yet"
      : "No recording yet";
  }
  if (!several) {
    return `already has ${dayCountLabel(match.dayCount)}`;
  }
  const range = matchDateRange(match);
  return range
    ? `${range} · ${dayCountLabel(match.dayCount)}`
    : dayCountLabel(match.dayCount);
}

export function MatchCard({
  match,
  errorId,
}: {
  match: SmartMatch;
  /** The id of the message that says a choice is owed, when there is one. */
  errorId?: string;
}) {
  const name = `match-${useId().replace(/:/g, "")}`;
  // What may be offered (a second day needs the multi-day flag; a first recording does not) is
  // decided by `useSmartMatch`: if it says nothing is shown, nothing is.

  const { shown, matches, choice } = match;
  const several = matches.length > 1;

  return (
    <>
      <p role="status" className="sr-only">
        {shown
          ? `This looks like ${match.reference}. Choose whether to add this recording to it.`
          : ""}
      </p>
      {shown ? (
        <fieldset
          aria-describedby={errorId}
          className="space-y-3 rounded-lg border border-primary/35 bg-primary/5 p-4"
        >
          <legend className="float-left mb-3 flex w-full items-center gap-2.5 font-semibold">
            <Link2 aria-hidden="true" className="size-[18px] text-primary" />
            This looks like {match.reference}
          </legend>
          <div className="clear-both space-y-3">
            {matches.map((m) => (
              <Choice
                key={m.id}
                name={name}
                value={m.id}
                checked={choice.kind === "add" && choice.hearingId === m.id}
                onSelect={() => match.choose({ kind: "add", hearingId: m.id })}
                title={titleFor(m)}
                detail={detailFor(m, several)}
              />
            ))}
            <Choice
              name={name}
              value="new"
              checked={choice.kind === "different"}
              onSelect={() => match.choose({ kind: "different" })}
              title="It’s a different hearing"
              detail="Create a new hearing for this recording"
            />
          </div>
        </fieldset>
      ) : null}
    </>
  );
}
