"use client";

import Link from "next/link";
import type React from "react";
import {
  Accordion,
  AccordionContent,
  AccordionItem,
  AccordionTrigger,
} from "@/components/ui/accordion";
import type { Permission } from "@/lib/access/types";
import { type ShippedScreens, useShippedScreens } from "@/lib/help-screens";
import { AUDIO_UPLOAD_TYPES } from "@/lib/recording/upload-contract";
import { formatBytes } from "@/lib/recording/upload-limits";
import { useMaxUploadBytes } from "@/lib/recording/use-max-upload-bytes";
import { useAccess } from "@/providers/access";
import { useJurisdiction } from "@/providers/jurisdiction";
import {
  useDictationEnabled,
  useRecordingLimitSeconds,
} from "@/providers/runtime-flags";

// Help topics (content-3, DIAAT-567c). Claims discipline (D39): every factual
// statement a topic makes carries a tag.
//   L  already in live Help and true of the live code (kept unchanged)
//   V  derived at run time from live config or code (not typed)
//   S  describes a redesigned screen: ships with that screen (`useShippedScreens`)
//   O  needs an owner and is NOT shipped. O never appears in a topic's `claims`
//      (the type does not allow it); the held-back statements are listed in
//      HELD_BACK so they are recorded, and no topic renders them.

export type ClaimTag = "L" | "V" | "S";

export interface HelpContext {
  can: (permission: Permission) => boolean;
  dictationEnabled: boolean;
  /** The jurisdiction's material has loaded; nothing renders from it before. */
  resolved: boolean;
  hasHearingRecordings: boolean;
  screens: ShippedScreens;
}

export interface HelpTopic {
  id: string;
  title: string;
  show: (ctx: HelpContext) => boolean;
  Body: React.ComponentType<{ ctx: HelpContext }>;
  claims: readonly { tag: ClaimTag; about: string }[];
}

/** Statements left out of Help until an owner confirms them (D38, D39). Not rendered. */
export const HELD_BACK = [
  {
    tag: "O",
    topic: "privacy",
    about:
      "that hearings are private to the judge, that audio is deleted after processing and that data stays in Ministry of Justice infrastructure",
    needs:
      "TODO(DPO): information governance to confirm or supply the wording. DIAAT-397 found no purge job on 5 Nov.",
  },
  {
    tag: "O",
    topic: "decisions",
    about: "how long a Word document stays available to download",
    needs: "TODO(product owner): the Decision unit and D10/D38 decide.",
  },
  {
    tag: "O",
    topic: "troubleshooting-transcription",
    about: "that corrections help improve the transcription",
    needs: "TODO(product owner): confirm that corrections are used.",
  },
  {
    tag: "O",
    topic: "contact",
    about: "how quickly the team replies",
    needs: "TODO(service owner): confirm a response time (D39).",
  },
] as const;

/** Dictation guidance: the role dictates AND dictation is switched on (D34). */
export function dictationGuidance(ctx: HelpContext): boolean {
  return ctx.can("dictation.use") && ctx.dictationEnabled;
}

function formatLimit(seconds: number): string {
  if (seconds % 3600 === 0) {
    const hours = seconds / 3600;
    return `${hours} ${hours === 1 ? "hour" : "hours"}`;
  }
  const minutes = Math.round(seconds / 60);
  return `${minutes} ${minutes === 1 ? "minute" : "minutes"}`;
}

function uploadFormats(): string {
  const names = Object.keys(AUDIO_UPLOAD_TYPES).map((extension) =>
    extension.replace(/^\./, "").toUpperCase()
  );
  return names.length > 1
    ? `${names.slice(0, -1).join(", ")} or ${names[names.length - 1]}`
    : names.join("");
}

function HearingDetailsBody() {
  return (
    <p>
      Your jurisdiction’s template decides the questions. Answer them in the
      hearing’s Details tab. Some answers choose standard wording, such as the
      paragraph for the hearing type, which the template prints for you.
    </p>
  );
}

function DictatingBody({ ctx }: { ctx: HelpContext }) {
  if (!ctx.screens.notes) {
    return (
      <p>
        Speech is converted to text in real-time, and you can edit it as you go.
        Your dictation is saved as you dictate and can be restored within 24
        hours if you leave the page. When you have finished, copy your text into
        your own document.
      </p>
    );
  }
  return (
    <>
      <p>
        Speech becomes text as you talk, and you can edit it as you go. Words in
        grey are still being recognised. Your dictation is saved as you go and
        can be restored for 24 hours if you leave the page.
      </p>
      <p className="mt-2">Switch section with Alt + a number.</p>
    </>
  );
}

/**
 * Mounted only while the topic is open and shown (Radix unmounts closed
 * content), so a role without `recording.own` never calls GET /api/upload.
 */
function RecordingsBody({ ctx }: { ctx: HelpContext }) {
  const maxBytes = useMaxUploadBytes();
  const limitSeconds = useRecordingLimitSeconds();
  return (
    <>
      <p>
        Upload {uploadFormats()} files
        {maxBytes === null ? "" : `, up to ${formatBytes(maxBytes)}`}.
        {limitSeconds === null
          ? ""
          : ` A recording can be up to ${formatLimit(limitSeconds)} long.`}
      </p>
      {ctx.screens.transcript && (
        <p className="mt-2">
          Words with a dotted underline are ones we weren’t sure about: select
          one to hear it and pick the right word. Search the transcript to find
          a word and go to it in the audio. You can add more days to the same
          hearing.
        </p>
      )}
    </>
  );
}

function DecisionsBody() {
  return (
    <p>
      The decision is your template filled in from Details, Notes and your
      jurisdiction’s standard wording. Download it as a Word document.
    </p>
  );
}

function PrivacyBody() {
  return (
    <p>
      The privacy notice explains how BenchNotes uses your personal data and
      what your rights are.{" "}
      <Link
        href="/privacy"
        className="text-primary underline underline-offset-2"
      >
        Read the privacy notice
      </Link>
      .
    </p>
  );
}

function MicrophoneBody({ ctx }: { ctx: HelpContext }) {
  if (!ctx.screens.notes) {
    return (
      <p>
        Check browser permissions and system settings, then refresh the page.
      </p>
    );
  }
  return (
    <ul className="list-disc space-y-1 pl-5">
      <li>
        Allow the microphone when your browser asks. If you said no, select the
        padlock in the address bar to change it.
      </li>
      {/* Agrees with lib/speech-alerts.ts (speech-recovering): tests compare them. */}
      <li>
        If you see “Reconnecting — pause before you continue”, pause and wait
        for the message to clear before you carry on.
      </li>
    </ul>
  );
}

function InaccurateBody({ ctx }: { ctx: HelpContext }) {
  if (!ctx.screens.notes) {
    return (
      <p>
        Speak more slowly and clearly. Technical terms may need manual
        correction.
      </p>
    );
  }
  return (
    <ul className="list-disc space-y-1 pl-5">
      <li>Speak at a steady pace, close to the microphone.</li>
      <li>Reduce background noise.</li>
    </ul>
  );
}

/** In page order. The Quick start card (content-4) goes before these; the contact card after. */
export const HELP_TOPICS: readonly HelpTopic[] = [
  {
    id: "hearing-details",
    title: "Hearing details",
    show: (ctx) => dictationGuidance(ctx) && ctx.screens.details,
    Body: HearingDetailsBody,
    claims: [
      {
        tag: "S",
        about:
          "the template decides the questions, answered in the Details tab",
      },
    ],
  },
  {
    id: "dictating",
    title: "Dictating",
    show: dictationGuidance,
    Body: DictatingBody,
    claims: [
      { tag: "L", about: "speech becomes text and can be edited" },
      {
        tag: "L",
        about:
          "a dictation is saved and can be restored for 24 hours (the live draft expiry)",
      },
      {
        tag: "S",
        about:
          "words in grey are still being recognised; Alt + a number switches section (Notes)",
      },
    ],
  },
  {
    id: "recordings",
    title: "Recordings and transcripts",
    show: (ctx) =>
      ctx.resolved && ctx.can("recording.own") && ctx.hasHearingRecordings,
    Body: RecordingsBody,
    claims: [
      { tag: "V", about: "the accepted upload formats (AUDIO_UPLOAD_TYPES)" },
      { tag: "V", about: "the largest upload (GET /api/upload)" },
      { tag: "V", about: "the longest recording (runtime flags)" },
      {
        tag: "S",
        about: "dotted underline, search, more days (the transcript screen)",
      },
    ],
  },
  {
    id: "decisions",
    title: "Decisions and Word documents",
    show: (ctx) => dictationGuidance(ctx) && ctx.screens.decision,
    Body: DecisionsBody,
    claims: [
      {
        tag: "S",
        about:
          "the decision is built from Details, Notes and standard wording, and downloads as Word",
      },
    ],
  },
  {
    id: "privacy",
    title: "Privacy",
    show: () => true,
    Body: PrivacyBody,
    claims: [{ tag: "L", about: "the privacy notice link" }],
  },
  {
    id: "troubleshooting-microphone",
    title: "Troubleshooting: the microphone isn’t working",
    show: dictationGuidance,
    Body: MicrophoneBody,
    claims: [
      {
        tag: "L",
        about: "check browser permissions and system settings, then refresh",
      },
      {
        tag: "S",
        about: "the Reconnecting message (must match lib/speech-alerts.ts)",
      },
    ],
  },
  {
    id: "troubleshooting-transcription",
    title: "Troubleshooting: the transcription is inaccurate",
    show: dictationGuidance,
    Body: InaccurateBody,
    claims: [
      {
        tag: "L",
        about:
          "speak more slowly and clearly; technical terms may need correcting",
      },
      { tag: "S", about: "steady pace, background noise" },
    ],
  },
];

/** The topics that apply to this user, in order. */
export function visibleTopics(ctx: HelpContext): HelpTopic[] {
  return HELP_TOPICS.filter((topic) => topic.show(ctx));
}

/** What Help (the topics and the Quick start) needs to know about the user and the build. */
export function useHelpContext(): HelpContext {
  const { can } = useAccess();
  const dictationEnabled = useDictationEnabled();
  const { resolved, hasHearingRecordings } = useJurisdiction();
  const screens = useShippedScreens();
  return { can, dictationEnabled, resolved, hasHearingRecordings, screens };
}

/** The accordion of topics the user's role, flags and shipped screens support. */
export function HelpTopics() {
  const ctx = useHelpContext();
  const topics = visibleTopics(ctx);

  return (
    <Accordion type="multiple" className="space-y-2.5">
      {topics.map((topic) => (
        <AccordionItem
          key={topic.id}
          value={topic.id}
          className="rounded-lg border bg-card"
        >
          <AccordionTrigger
            headingLevel={2}
            className="rounded-lg px-5 py-4 text-left text-base font-semibold hover:no-underline focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
          >
            {topic.title}
          </AccordionTrigger>
          <AccordionContent className="px-5 pb-5 text-sm leading-7 text-muted-foreground">
            <topic.Body ctx={ctx} />
          </AccordionContent>
        </AccordionItem>
      ))}
    </Accordion>
  );
}
