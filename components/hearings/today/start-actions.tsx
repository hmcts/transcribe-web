"use client";

import { Mic, Plus, Upload } from "lucide-react";
import Link from "next/link";
import type { ComponentType } from "react";
import { useDictationHref } from "@/hooks/use-hearing-href";
import { useNewHearingOn } from "@/hooks/use-new-hearing-on";
import {
  addRecordingHref,
  HEARING_RECORDINGS_HREF,
  NEW_HEARING_DICTATE_HREF,
  NEW_HEARING_LATER_HREF,
} from "@/lib/hearings/routes";
import { cn } from "@/lib/utils";
import { useAccess } from "@/providers/access";
import { useJurisdiction } from "@/providers/jurisdiction";
import {
  useDictationEnabled,
  useRedesignFlag,
} from "@/providers/runtime-flags";

// DIAAT-552a: the three ways to start (P:2192-2196, .hero-actions P:279-285).
// Real links, not buttons with click handlers. "Dictate a decision" is the one
// primary (AC-X16). What a card offers follows live permissions and settings,
// and a card that is withheld because of a setting says so in a note.

interface StartCardProps {
  id: string;
  href: string;
  title: string;
  description: string;
  icon: ComponentType<{ className?: string; "aria-hidden"?: boolean }>;
  primary?: boolean;
}

function StartCard({
  id,
  href,
  title,
  description,
  icon: Icon,
  primary = false,
}: StartCardProps) {
  return (
    <Link
      href={href}
      // Named by its title and its description: both are visible text, so the name must carry both
      // (WCAG 2.5.3, axe label-content-name-mismatch).
      aria-labelledby={`${id}-title ${id}-description`}
      data-start={id}
      data-primary={primary ? "true" : undefined}
      className={cn(
        "group flex min-h-[44px] flex-col gap-3 rounded-xl border bg-card p-4 text-left text-card-foreground shadow-sm transition-colors hover:bg-accent hover:text-accent-foreground",
        "ring-offset-background focus-visible:outline-none focus-visible:ring-[3px] focus-visible:ring-ring focus-visible:ring-offset-2",
        "motion-reduce:transition-none",
        primary ? "border-primary" : "border-border"
      )}
    >
      {/* As the prototype: the card stays a card (text contrast is the page's);
          the primary is marked by its accent-filled icon tile and border. */}
      <span
        aria-hidden="true"
        className={cn(
          "grid size-10 place-items-center rounded-lg",
          primary
            ? "bg-primary text-primary-foreground"
            : "bg-muted text-foreground"
        )}
      >
        <Icon className="size-5" aria-hidden={true} />
      </span>
      <span className="flex flex-col gap-1">
        <span id={`${id}-title`} className="text-base font-semibold">
          {title}
        </span>
        {/* A space in the text, so the visible words read "title description" as the name does. */}{" "}
        <span
          id={`${id}-description`}
          className="text-sm text-muted-foreground group-hover:text-accent-foreground"
        >
          {description}
        </span>
      </span>
    </Link>
  );
}

export function StartActions() {
  const { can } = useAccess();
  const { hasHearingRecordings, current } = useJurisdiction();
  const dictationEnabled = useDictationEnabled();
  const newHearingOn = useNewHearingOn();
  const addRecordingOn = useRedesignFlag("redesign_add_recording");
  // The workspace's draft with `hearing_workspace` on, else `/record?mode=mic`: no redirect hop.
  const dictationHref = useDictationHref();

  const jurisdictionName = current?.name ?? "this jurisdiction";
  const canDictate = can("dictation.use");
  const canOwnRecordings = can("recording.own");

  const showDictate = dictationEnabled && canDictate;
  const showRecording = canOwnRecordings && hasHearingRecordings;

  // Facts, from live settings, never a guess (A1-552). A person whose role has
  // no such permission gets no note: the permission is not a setting.
  const notes: string[] = [];
  if (canDictate && !dictationEnabled) {
    notes.push("Dictation is switched off at the moment.");
  }
  if (canOwnRecordings && !hasHearingRecordings) {
    notes.push(`Recordings aren't used in ${jurisdictionName}.`);
  }

  return (
    <section aria-labelledby="start-h" className="mb-8">
      <h2 id="start-h" className="sr-only">
        Start something
      </h2>
      <div className="grid grid-cols-1 gap-3.5 md:grid-cols-3">
        {showDictate ? (
          <StartCard
            id="start-dictate"
            href={newHearingOn ? NEW_HEARING_DICTATE_HREF : dictationHref}
            title="Dictate a decision"
            description="Choose a template, speak your notes, and we fill in the decision."
            icon={Mic}
            primary
          />
        ) : null}
        {showRecording ? (
          <StartCard
            id="start-recording"
            href={addRecordingOn ? addRecordingHref() : HEARING_RECORDINGS_HREF}
            title="Add a recording"
            description="Upload audio. Get a searchable transcript with speakers."
            icon={Upload}
          />
        ) : null}
        {newHearingOn ? (
          <StartCard
            id="start-later"
            href={NEW_HEARING_LATER_HREF}
            title="Set up a hearing"
            description="Choose the template and case details first."
            icon={Plus}
          />
        ) : null}
      </div>
      {notes.length > 0 ? (
        <div className="mt-3 space-y-1 text-sm text-muted-foreground">
          {notes.map((note) => (
            <p key={note}>{note}</p>
          ))}
        </div>
      ) : null}
    </section>
  );
}
