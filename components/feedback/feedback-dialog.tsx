"use client";

import {
  ArrowUp,
  Check,
  ChevronLeft,
  ChevronRight,
  Heart,
  Lightbulb,
  MessageSquareWarning,
  TriangleAlert,
} from "lucide-react";
import type React from "react";
import { useEffect, useRef, useState } from "react";
import { describeAssignment } from "@/components/access/choose-context";
import { PageDetails } from "@/components/feedback/page-details";
import { RecordingBar } from "@/components/feedback/recording-bar";
import {
  type AttachedRecording,
  formatDuration,
  NO_MICROPHONE,
  ScreenRecordingPanel,
} from "@/components/feedback/screen-recording-panel";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { Label } from "@/components/ui/label";
import { RadioGroup, RadioGroupItem } from "@/components/ui/radio-group";
import { Textarea } from "@/components/ui/textarea";
import {
  type ActiveRecording,
  canRecordScreen,
  type RecordingProblem,
  RecordingProblemError,
  type ScreenRecording,
  startScreenRecording,
} from "@/lib/feedback/screen-recorder";
import {
  type Accepted,
  characterCount,
  DESCRIPTION_MAX_CHARACTERS,
  type FeedbackKind,
  type FeedbackReport,
  hasReadableText,
  type Impact,
  type SendResult,
  sendFeedback,
  storableText,
} from "@/lib/feedback/send-feedback";
import {
  pageDetailsNow,
  pageNameOf,
  type TechnicalDetails,
} from "@/lib/feedback/technical-details";
import {
  holdJurisdictionSwitch,
  JurisdictionSwitchError,
  onBeforeJurisdictionSwitch,
} from "@/lib/jurisdiction-switch";
import { supportContact } from "@/lib/support-contact";
import { toast } from "@/lib/toast";
import cn from "@/lib/utils";
import { useAccess } from "@/providers/access";

/**
 * Give feedback (DIAAT-461): something's wrong, an idea, or something good,
 * from any page, with the page's details and, for a problem or an idea, a
 * recording of the screen. Its words and layout are the stories' (Bench Notes
 * redesign). Closed unsent, it keeps what was written; while the screen is
 * recorded it is closed, and the bar under the header stands in for it.
 */

export interface FeedbackAbout {
  hearingId: string;
  dayId?: string | null;
  /** How the form names it, as the page does ("PA/05217/2025, Day 2, 3 December 2026"). Never sent. */
  label: string;
}

export const TITLE = "Give feedback";
export const THANKS_TITLE = "Thank you, we've got it";
export const KEPT =
  "Feedback not sent. We've kept what you wrote for when you come back.";
export const SENT_WHILE_CLOSED = "Thank you, we've got your feedback.";
export const NOT_SENT_WHILE_CLOSED =
  'Your feedback could not be sent. Open "Feedback" to try again.';
/**
 * A function, not a constant: the one support contact (D21) is read at run time. A toast
 * cannot hold a link, so a contact that is a web link (Halo) points to the Help page,
 * where the contact card is.
 */
export function switchedOffWhileClosed(): string {
  const contact = supportContact();
  const lead =
    "Your feedback was not sent: feedback cannot be sent from BenchNotes at the moment.";
  return contact.external
    ? `${lead} Use the contact link on the Help page.`
    : `${lead} Email us at ${contact.label}.`;
}
export const LAST_30_SECONDS = "30 seconds of recording left";
export const RECORDING_STARTED =
  "Recording your screen. Select Stop when you have finished.";
const ERROR_TEXT = "text-destructive dark:text-red-400";
// The count shows from three quarters of the limit, as GOV.UK's character count does.
const COUNT_SHOWN_FROM = DESCRIPTION_MAX_CHARACTERS * 0.75;
const DESCRIPTION_FIELD = "feedback-description";
const STARTS_WITH_CHARACTERS = 90;

const KINDS: Record<
  FeedbackKind,
  {
    title: string;
    hint: string;
    label: string;
    help: string;
    missing: string;
    tooLong: string;
    records: boolean;
    icon: typeof Heart;
    tone: string;
  }
> = {
  problem: {
    title: "Something's wrong",
    hint: "An error, something confusing, or something that doesn't work",
    label: "What happened?",
    help: "What were you trying to do, and what happened instead?",
    missing: "Describe what happened, or record your screen",
    tooLong: "What happened must be 1,000 characters or fewer",
    records: true,
    icon: MessageSquareWarning,
    tone: "bg-red-100 text-red-700 dark:bg-red-950/60 dark:text-red-400",
  },
  idea: {
    title: "I have an idea",
    hint: "Something that would make your work easier",
    label: "What's your idea?",
    help: "What would it help you do?",
    missing: "Describe your idea, or record your screen",
    tooLong: "Your idea must be 1,000 characters or fewer",
    records: true,
    icon: Lightbulb,
    tone: "bg-amber-100 text-amber-800 dark:bg-amber-950/60 dark:text-amber-400",
  },
  praise: {
    title: "Something's good",
    hint: "Tell us what works, so we keep it",
    label: "What worked well?",
    help: "Tell us what you liked, so we keep it.",
    missing: "Tell us what worked well",
    tooLong: "What worked well must be 1,000 characters or fewer",
    records: false,
    icon: Heart,
    tone: "bg-green-100 text-green-800 dark:bg-green-950/60 dark:text-green-400",
  },
};
const KIND_ORDER: FeedbackKind[] = ["problem", "idea", "praise"];

const IMPACTS: { value: Impact; label: string }[] = [
  { value: "stuck", label: "No, I'm stuck" },
  { value: "slowed_down", label: "Yes, but it's slowing me down" },
  { value: "minor", label: "Yes, it's minor" },
];

type Step = "choose" | "form" | "sent";
type Failure = Extract<SendResult, { sent: false }>["reason"];

interface Problem {
  field: string;
  message: string;
}

interface LiveRecording {
  seconds: number;
  level: number;
  withVoice: boolean;
}

/** What the thanks say was sent. */
interface SentReport extends Accepted {
  description: string;
  recording: { durationSeconds: number; withVoice: boolean } | null;
  pageName: string | null;
  mayContact: boolean;
}

function plural(count: number, word: string): string {
  return `${count.toLocaleString("en-GB")} ${word}${count === 1 ? "" : "s"}`;
}

export function countMessage(count: number): string {
  const left = DESCRIPTION_MAX_CHARACTERS - count;
  return left >= 0
    ? `You have ${plural(left, "character")} remaining`
    : `You have ${plural(-left, "character")} too many`;
}

/**
 * The one support contact (D21, `supportContact()`): "email us at <address>" for an
 * address, a "contact support" link for a web link such as a Halo route.
 */
function ContactSupportLink({ lowercase = false }: { lowercase?: boolean }) {
  const contact = supportContact();
  return (
    <a
      className="underline"
      href={contact.href}
      target={contact.external ? "_blank" : undefined}
      rel={contact.external ? "noopener noreferrer" : undefined}
    >
      {lowercase ? "contact" : "Contact"} support
      {contact.external ? (
        <span className="sr-only"> (opens in a new tab)</span>
      ) : null}
    </a>
  );
}

function ContactUs({ capital = false }: { capital?: boolean }) {
  const contact = supportContact();
  if (contact.external) return <ContactSupportLink lowercase={!capital} />;
  return (
    <>
      {capital ? "Email" : "email"} us at{" "}
      <a className="underline" href={contact.href}>
        {contact.label}
      </a>
    </>
  );
}

function FailureMessage({ reason }: { reason: Failure }) {
  switch (reason) {
    case "too_many":
      return (
        <>
          You have sent a lot of feedback today. Try again tomorrow, or{" "}
          <ContactUs />.
        </>
      );
    case "too_large":
      return (
        <>
          Your recording is too large to send. Record a shorter one, or remove
          it and send your feedback without it.
        </>
      );
    case "switched_off":
      return (
        <>
          Feedback cannot be sent from BenchNotes at the moment.{" "}
          <ContactUs capital />.
        </>
      );
    case "hearing_not_found":
      return (
        <>
          Your feedback could not be sent with this hearing's details. Untick
          "Send these details" and try again.
        </>
      );
    case "context_changed":
      return (
        <>
          The jurisdiction or role you are working as has changed in another
          tab. Untick "Send these details" and try again, or copy what you wrote
          and reload the page.
        </>
      );
    default:
      return (
        <>
          Your feedback could not be sent. Try again. If it still does not send,{" "}
          <ContactUs />.
        </>
      );
  }
}

function startOf(text: string): string {
  const characters = Array.from(text);
  return characters.length > STARTS_WITH_CHARACTERS
    ? `${characters.slice(0, STARTS_WITH_CHARACTERS).join("").trimEnd()}...`
    : text;
}

function sentLines(sent: SentReport): string[] {
  const { recording } = sent;
  const length = recording
    ? `${formatDuration(recording.durationSeconds)} ${
        recording.withVoice ? "with voice" : "no voice"
      }`
    : "";
  return [
    sent.description && recording
      ? `Your description and recording (${length})`
      : recording
        ? `Your recording (${length})`
        : "Your description",
    sent.pageName ? `Page details: ${sent.pageName}` : "No page details",
    sent.mayContact
      ? "You're happy for us to contact you"
      : "We won't contact you about this",
  ];
}

function Thanks({ sent }: { sent: SentReport }) {
  const reference = sent.ticket ?? `Reference ${sent.id.slice(0, 8)}`;
  return (
    <div className="flex flex-col gap-3 rounded-xl border border-border bg-muted/40 p-4">
      <p className="flex items-center gap-2">
        <MessageSquareWarning
          className="size-4 text-blue-700 dark:text-blue-400"
          aria-hidden="true"
        />
        <span className="font-mono font-semibold">{reference}</span>
      </p>
      {sent.description && (
        <p className="font-semibold">{startOf(sent.description)}</p>
      )}
      <ul className="flex flex-col gap-1 text-sm text-muted-foreground">
        {sentLines(sent).map((line) => (
          <li key={line} className="flex items-center gap-2">
            <Check className="size-4 shrink-0" aria-hidden="true" />
            {line}
          </li>
        ))}
      </ul>
    </div>
  );
}

export function FeedbackDialog({
  open,
  onOpenChange,
  onCloseAutoFocus,
  onHoldingChange,
  about,
  webVersion,
}: {
  open: boolean;
  onOpenChange: (open: boolean) => void;
  onCloseAutoFocus?: (event: Event) => void;
  /** Whether it holds something the sender would lose if it went: a recording, a report being sent, or what they wrote. */
  onHoldingChange?: (holding: boolean) => void;
  about: FeedbackAbout | null;
  webVersion: string | null;
}) {
  const { me, active } = useAccess();
  const [step, setStep] = useState<Step>("choose");
  const [kind, setKind] = useState<FeedbackKind>("problem");
  const [description, setDescription] = useState("");
  const [impact, setImpact] = useState<Impact | "">("");
  const [shareDetails, setShareDetails] = useState(true);
  const [mayContact, setMayContact] = useState(true);
  const [withVoice, setWithVoice] = useState(true);
  const [recording, setRecording] = useState<AttachedRecording | null>(null);
  const [live, setLive] = useState<LiveRecording | null>(null);
  const [recordingProblem, setRecordingProblem] =
    useState<RecordingProblem | null>(null);
  const [startingRecording, setStartingRecording] = useState(false);
  const [technical, setTechnical] = useState<TechnicalDetails | null>(null);
  const [hearing, setHearing] = useState<FeedbackAbout | null>(null);
  const [problems, setProblems] = useState<Problem[]>([]);
  const [failure, setFailure] = useState<Failure | null>(null);
  const [sending, setSending] = useState(false);
  const [sent, setSent] = useState<SentReport | null>(null);
  const [announced, setAnnounced] = useState("");
  const [recordingNews, setRecordingNews] = useState("");
  // What gets focus next: the recording made, or the button to make one.
  const pendingFocus = useRef<"preview" | "record" | null>(null);
  const [focusAsked, setFocusAsked] = useState(0);
  const activeRecording = useRef<ActiveRecording | null>(null);
  const recordingUrl = useRef<string | null>(null);
  // Set while the form closes for a recording: what to announce once it has.
  const startedNews = useRef<string | null>(null);
  const inFlight = useRef(false);
  const isOpen = useRef(open);
  const mounted = useRef(true);
  // A start still waiting on the browser's prompts, called off if the form closes or goes.
  const pendingStart = useRef<AbortController | null>(null);
  const shownStep = useRef<Step | null>(null);
  const announceTimer = useRef<ReturnType<typeof setTimeout> | undefined>(
    undefined
  );
  const titleRef = useRef<HTMLHeadingElement>(null);
  const summaryRef = useRef<HTMLDivElement>(null);
  const stopRef = useRef<HTMLButtonElement>(null);
  const previewRef = useRef<HTMLParagraphElement>(null);
  const recordButtonRef = useRef<HTMLButtonElement>(null);

  const words = KINDS[kind];
  const count = characterCount(description);
  const descriptionProblem = problems.find(
    (p) => p.field === DESCRIPTION_FIELD
  );
  const recordingLive = live !== null;
  const holding =
    startingRecording ||
    recordingLive ||
    sending ||
    recording !== null ||
    hasReadableText(description);

  useEffect(() => {
    onHoldingChange?.(holding);
  }, [holding, onHoldingChange]);

  // Switching jurisdiction or role reloads the tab, which would end the recording unseen.
  useEffect(() => {
    if (!recordingLive) return;
    return onBeforeJurisdictionSwitch(async () => {
      throw new JurisdictionSwitchError("recording");
    });
  }, [recordingLive]);

  function attach(next: AttachedRecording | null) {
    if (recordingUrl.current) URL.revokeObjectURL(recordingUrl.current);
    recordingUrl.current = next?.url ?? null;
    setRecording(next);
  }

  function takePageDetails() {
    setHearing(about);
    setFailure(null);
    setTechnical(pageDetailsNow(webVersion));
  }

  function startAfresh() {
    setStep("choose");
    setKind("problem");
    setDescription("");
    setImpact("");
    setShareDetails(true);
    setMayContact(true);
    attach(null);
    setRecordingProblem(null);
    setFailure(null);
    setSent(null);
    takePageDetails();
  }

  // A report names the page it was started on. Opened again, the form takes
  // the page afresh unless it holds something written or recorded: a recording
  // can end on another page, and the form comes back there.
  // biome-ignore lint/correctness/useExhaustiveDependencies: only on opening and closing
  useEffect(() => {
    isOpen.current = open;
    if (!open) {
      pendingStart.current?.abort();
      // Cleared as it closes, so that the form never opens showing them. It
      // opens again only while feedback is switched on.
      setFailure((shown) => (shown === "switched_off" ? null : shown));
      setProblems([]);
      return;
    }
    // Opened from the header while recording: that ends the recording. The
    // form stays closed until the recording is in (finishRecording opens it):
    // open before, it could be sent without it.
    activeRecording.current?.stop();
    if (step === "sent") startAfresh();
    else if (!holding || technical === null) takePageDetails();
    setAnnounced("");
  }, [open]);

  useEffect(() => {
    mounted.current = true;
    return () => {
      mounted.current = false;
      pendingStart.current?.abort();
      clearTimeout(announceTimer.current);
      activeRecording.current?.discard();
      if (recordingUrl.current) URL.revokeObjectURL(recordingUrl.current);
    };
  }, []);

  useEffect(() => {
    if (problems.length > 0) summaryRef.current?.focus();
  }, [problems]);

  // A new step is a new page: its title is read out, and keyboard users start from it.
  useEffect(() => {
    if (!open) {
      shownStep.current = null;
      return;
    }
    if (shownStep.current !== null && shownStep.current !== step) {
      titleRef.current?.focus();
    }
    shownStep.current = step;
  }, [open, step]);

  function focusPending(): boolean {
    const target =
      pendingFocus.current === "preview"
        ? previewRef.current
        : pendingFocus.current === "record"
          ? recordButtonRef.current
          : null;
    if (!target) return false;
    pendingFocus.current = null;
    target.focus();
    return true;
  }

  function focusSoon(target: "preview" | "record") {
    pendingFocus.current = target;
    setFocusAsked((asked) => asked + 1);
  }

  // With the form open, once the panel has changed. A form opening has no
  // content yet here (its portal mounts a render later): openAutoFocus does it.
  // biome-ignore lint/correctness/useExhaustiveDependencies: run when focus is asked for
  useEffect(() => {
    focusPending();
  }, [focusAsked]);

  function handleOpenChange(next: boolean) {
    if (
      !next &&
      step === "form" &&
      !sending &&
      (hasReadableText(description) || recording !== null)
    ) {
      toast.info(KEPT);
    }
    onOpenChange(next);
  }

  // Announced only now: while the form was open, all outside it was hidden from screen readers.
  function closeAutoFocus(event: Event) {
    const news = startedNews.current;
    if (news !== null) {
      startedNews.current = null;
      event.preventDefault();
      stopRef.current?.focus();
      setRecordingNews(news);
      return;
    }
    onCloseAutoFocus?.(event);
  }

  function openAutoFocus(event: Event) {
    if (focusPending()) event.preventDefault();
  }

  function choose(chosen: FeedbackKind) {
    setKind(chosen);
    setProblems([]);
    setFailure(null);
    setStep("form");
  }

  function back() {
    setProblems([]);
    setFailure(null);
    setStep("choose");
  }

  function changeDescription(value: string) {
    setDescription(value);
    clearTimeout(announceTimer.current);
    const counted = characterCount(value);
    announceTimer.current = setTimeout(
      () =>
        setAnnounced(counted >= COUNT_SHOWN_FROM ? countMessage(counted) : ""),
      1000
    );
  }

  function check(): Problem[] {
    const recorded = words.records && recording !== null;
    if (!hasReadableText(description) && !recorded) {
      return [{ field: DESCRIPTION_FIELD, message: words.missing }];
    }
    if (count > DESCRIPTION_MAX_CHARACTERS) {
      return [{ field: DESCRIPTION_FIELD, message: words.tooLong }];
    }
    return [];
  }

  // A recording that ends before the form has finished closing has no start left to announce.
  function recordingEnded() {
    activeRecording.current = null;
    startedNews.current = null;
    setLive(null);
  }

  function finishRecording(made: ScreenRecording) {
    recordingEnded();
    attach({ ...made, url: URL.createObjectURL(made.blob) });
    setRecordingNews("");
    focusSoon("preview");
    onOpenChange(true);
  }

  function failRecording() {
    recordingEnded();
    setRecordingProblem("failed");
    setRecordingNews("");
    focusSoon("record");
    onOpenChange(true);
  }

  async function record() {
    if (startingRecording || activeRecording.current) return;
    setRecordingProblem(null);
    if (!canRecordScreen()) {
      setRecordingProblem("unsupported");
      return;
    }
    setStartingRecording(true);
    const callOff = new AbortController();
    pendingStart.current = callOff;
    // Nothing may be awaited before this call: the browser's prompt opens only straight after a click.
    try {
      const started = await startScreenRecording(
        withVoice,
        {
          onTick: (seconds) => setLive((now) => now && { ...now, seconds }),
          onLevel: (level) => setLive((now) => now && { ...now, level }),
          onWarning: () => setRecordingNews(LAST_30_SECONDS),
          onEnd: finishRecording,
          onFailure: failRecording,
        },
        callOff.signal
      );
      // The microphone's prompt does not stop the page: the form may have been closed, or switched off, meanwhile.
      if (!isOpen.current || !mounted.current) {
        started.discard();
        return;
      }
      activeRecording.current = started;
      // Record again: the recording made before goes once a new one has begun.
      attach(null);
      setLive({ seconds: 0, level: 0, withVoice: started.withVoice });
      startedNews.current = started.voiceRefused
        ? `${RECORDING_STARTED} ${NO_MICROPHONE}`
        : RECORDING_STARTED;
      onOpenChange(false);
    } catch (error) {
      // Called off by the form closing: nothing went wrong.
      if (callOff.signal.aborted) return;
      setRecordingProblem(
        error instanceof RecordingProblemError ? error.problem : "failed"
      );
    } finally {
      if (pendingStart.current === callOff) pendingStart.current = null;
      setStartingRecording(false);
    }
  }

  function stopRecording() {
    activeRecording.current?.stop();
  }

  function discardRecording() {
    activeRecording.current?.discard();
    recordingEnded();
    setRecordingNews("");
    focusSoon("record");
    onOpenChange(true);
  }

  function removeRecording() {
    attach(null);
    setRecordingProblem(null);
    focusSoon("record");
  }

  async function send(event: React.FormEvent) {
    event.preventDefault();
    if (inFlight.current || startingRecording || technical === null) return;
    const found = check();
    setProblems(found);
    setFailure(null);
    if (found.length > 0) return;
    const attached = words.records ? recording : null;
    const text = storableText(description).trim();
    const report: FeedbackReport = {
      kind,
      description: hasReadableText(text) ? text : "",
      ...(kind === "problem" && impact ? { impact } : {}),
      may_contact: mayContact,
      ...(shareDetails
        ? {
            technical,
            ...(hearing
              ? {
                  hearing: {
                    hearing_id: hearing.hearingId,
                    ...(hearing.dayId ? { day_id: hearing.dayId } : {}),
                  },
                }
              : {}),
          }
        : {}),
      ...(attached
        ? {
            recording: {
              mime_type: attached.mimeType,
              duration_seconds: attached.durationSeconds,
              with_voice: attached.withVoice,
            },
          }
        : {}),
    };
    inFlight.current = true;
    setSending(true);
    let result: SendResult;
    try {
      result = await holdJurisdictionSwitch(
        sendFeedback(report, attached?.blob)
      );
    } finally {
      inFlight.current = false;
      setSending(false);
    }
    // Closed while it was sending: the sender is told here, as the form is not there to say.
    if (result.sent) {
      const { sent: _, ...accepted } = result;
      setSent({
        ...accepted,
        description: report.description,
        recording: attached
          ? {
              durationSeconds: attached.durationSeconds,
              withVoice: attached.withVoice,
            }
          : null,
        pageName: shareDetails ? pageNameOf(technical.page) : null,
        mayContact,
      });
      attach(null);
      setStep("sent");
      if (!isOpen.current) toast.success(SENT_WHILE_CLOSED);
    } else if (isOpen.current) {
      setFailure(result.reason);
    } else if (result.reason === "switched_off") {
      toast.error(switchedOffWhileClosed());
    } else {
      setFailure(result.reason);
      toast.error(NOT_SENT_WHILE_CLOSED);
    }
  }

  function goTo(field: string) {
    return (event: React.MouseEvent) => {
      event.preventDefault();
      document.getElementById(field)?.focus();
    };
  }

  const pageAbout = {
    hearing: hearing?.label ?? null,
    jurisdiction: active ? describeAssignment(active).where : "None",
    signedInAs: me?.user.name ?? "Not known",
  };

  return (
    <>
      <Dialog open={open && !recordingLive} onOpenChange={handleOpenChange}>
        <DialogContent
          {...(step === "choose" ? {} : { "aria-describedby": undefined })}
          onOpenAutoFocus={openAutoFocus}
          onCloseAutoFocus={closeAutoFocus}
          className="max-h-[90dvh] overflow-y-auto rounded-2xl sm:max-w-xl"
        >
          {step === "choose" && (
            <>
              <DialogHeader>
                <DialogTitle
                  ref={titleRef}
                  tabIndex={-1}
                  className="focus:outline-none"
                >
                  {TITLE}
                </DialogTitle>
                <DialogDescription>
                  It goes straight to the BenchNotes team.
                </DialogDescription>
              </DialogHeader>
              <ul className="flex flex-col gap-3">
                {KIND_ORDER.map((option) => {
                  const { icon: Icon, ...shown } = KINDS[option];
                  return (
                    <li key={option}>
                      <button
                        type="button"
                        onClick={() => choose(option)}
                        className="group flex w-full items-center gap-4 rounded-xl border border-border p-4 text-left transition-colors hover:bg-muted focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                      >
                        <span
                          aria-hidden="true"
                          className={cn(
                            "grid size-10 shrink-0 place-items-center rounded-lg",
                            shown.tone
                          )}
                        >
                          <Icon className="size-5" />
                        </span>
                        <span className="flex min-w-0 flex-1 flex-col">
                          <span className="font-semibold">{shown.title}</span>
                          {/* Grey on grey is under 4.5:1, so the hint darkens with the card. */}
                          <span className="text-sm text-muted-foreground group-hover:text-foreground">
                            {shown.hint}
                          </span>
                        </span>
                        <ChevronRight
                          className="size-4 shrink-0 text-muted-foreground group-hover:text-foreground"
                          aria-hidden="true"
                        />
                      </button>
                    </li>
                  );
                })}
              </ul>
              <p className="text-sm">
                Urgent and can't wait? <ContactSupportLink />.
              </p>
            </>
          )}

          {step === "form" && (
            <>
              <DialogHeader className="flex-row items-center gap-1 space-y-0 pr-8">
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  onClick={back}
                  disabled={sending || startingRecording}
                  aria-label="Back"
                  title="Back"
                  className="-ml-2 size-9 shrink-0"
                >
                  <ChevronLeft className="size-5" aria-hidden="true" />
                </Button>
                <DialogTitle
                  ref={titleRef}
                  tabIndex={-1}
                  className="focus:outline-none"
                >
                  {words.title}
                </DialogTitle>
              </DialogHeader>
              <form noValidate onSubmit={send} className="flex flex-col gap-5">
                {problems.length > 0 && (
                  <div
                    ref={summaryRef}
                    tabIndex={-1}
                    role="alert"
                    aria-labelledby="feedback-problems-title"
                    className="rounded-md border-2 border-destructive p-4 focus:outline-none focus-visible:ring-2 focus-visible:ring-ring"
                  >
                    <h3 id="feedback-problems-title" className="font-semibold">
                      There is a problem
                    </h3>
                    <ul className="mt-2 flex list-disc flex-col gap-1 pl-5">
                      {problems.map((problem) => (
                        <li key={problem.field}>
                          <a
                            href={`#${problem.field}`}
                            onClick={goTo(problem.field)}
                            className={`font-medium underline ${ERROR_TEXT}`}
                          >
                            {problem.message}
                          </a>
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {/* While it is sent, what it holds cannot change: the report sent is the one shown. */}
                <fieldset
                  disabled={sending}
                  className="flex min-w-0 flex-col gap-5"
                >
                  <div className="flex flex-col gap-2">
                    <Label
                      htmlFor={DESCRIPTION_FIELD}
                      className="font-semibold"
                    >
                      {words.label}
                    </Label>
                    <p
                      id="feedback-description-hint"
                      className="text-sm text-muted-foreground"
                    >
                      {words.help}
                    </p>
                    {descriptionProblem && (
                      <p
                        id="feedback-description-error"
                        className={`flex items-center gap-1.5 text-sm font-medium ${ERROR_TEXT}`}
                      >
                        <TriangleAlert className="size-4" aria-hidden="true" />
                        {descriptionProblem.message}
                      </p>
                    )}
                    <Textarea
                      id={DESCRIPTION_FIELD}
                      value={description}
                      onChange={(event) =>
                        changeDescription(event.target.value)
                      }
                      rows={4}
                      aria-invalid={descriptionProblem ? true : undefined}
                      aria-describedby={[
                        "feedback-description-hint",
                        descriptionProblem && "feedback-description-error",
                        "feedback-description-limit",
                      ]
                        .filter(Boolean)
                        .join(" ")}
                      className={cn(
                        descriptionProblem && "border-2 border-destructive"
                      )}
                    />
                    <p id="feedback-description-limit" className="sr-only">
                      You can enter up to{" "}
                      {DESCRIPTION_MAX_CHARACTERS.toLocaleString("en-GB")}{" "}
                      characters
                    </p>
                    {count >= COUNT_SHOWN_FROM && (
                      <p
                        aria-hidden="true"
                        className={
                          count > DESCRIPTION_MAX_CHARACTERS
                            ? `text-sm font-medium ${ERROR_TEXT}`
                            : "text-sm text-muted-foreground"
                        }
                      >
                        {countMessage(count)}
                      </p>
                    )}
                    <p className="sr-only" aria-live="polite">
                      {announced}
                    </p>
                  </div>

                  {kind === "problem" && (
                    <fieldset className="flex flex-col gap-3">
                      <legend className="mb-3 font-semibold">
                        Can you carry on with your work?
                      </legend>
                      <RadioGroup
                        value={impact}
                        onValueChange={(value) => setImpact(value as Impact)}
                        className="gap-3"
                      >
                        {IMPACTS.map((option) => (
                          <div
                            key={option.value}
                            className="flex items-center gap-3"
                          >
                            <RadioGroupItem
                              id={`feedback-impact-${option.value}`}
                              value={option.value}
                            />
                            <Label htmlFor={`feedback-impact-${option.value}`}>
                              {option.label}
                            </Label>
                          </div>
                        ))}
                      </RadioGroup>
                    </fieldset>
                  )}

                  {words.records && (
                    <ScreenRecordingPanel
                      withVoice={withVoice}
                      onWithVoiceChange={setWithVoice}
                      recording={recording}
                      problem={recordingProblem}
                      starting={startingRecording}
                      onRecord={() => void record()}
                      onRemove={removeRecording}
                      recordButtonRef={recordButtonRef}
                      previewRef={previewRef}
                    />
                  )}

                  {technical && (
                    <PageDetails
                      technical={technical}
                      about={pageAbout}
                      share={shareDetails}
                      onShareChange={setShareDetails}
                      reveal={
                        failure === "hearing_not_found" ||
                        failure === "context_changed"
                      }
                    />
                  )}

                  <div className="flex items-start gap-3">
                    <Checkbox
                      id="feedback-may-contact"
                      checked={mayContact}
                      onCheckedChange={(on) => setMayContact(on === true)}
                      className="mt-0.5"
                    />
                    <Label
                      htmlFor="feedback-may-contact"
                      className="leading-snug"
                    >
                      You can contact me about this
                    </Label>
                  </div>
                </fieldset>

                {failure && (
                  <p role="alert" className={ERROR_TEXT}>
                    <FailureMessage reason={failure} />
                  </p>
                )}

                <div className="flex flex-wrap justify-end gap-2">
                  <Button
                    type="button"
                    variant="outline"
                    onClick={() => handleOpenChange(false)}
                  >
                    Cancel
                  </Button>
                  {/* Not disabled: a disabled button loses focus, which would leave the dialog. */}
                  <Button
                    type="submit"
                    aria-disabled={sending || startingRecording || undefined}
                    className="aria-disabled:cursor-not-allowed aria-disabled:opacity-50"
                  >
                    <ArrowUp className="size-4" aria-hidden="true" />
                    {sending ? "Sending..." : "Send feedback"}
                  </Button>
                </div>
                <p className="sr-only" role="status">
                  {sending ? "Sending your feedback" : ""}
                </p>
              </form>
            </>
          )}

          {step === "sent" && sent && (
            <>
              <DialogHeader>
                <DialogTitle
                  ref={titleRef}
                  tabIndex={-1}
                  className="focus:outline-none"
                >
                  {THANKS_TITLE}
                </DialogTitle>
              </DialogHeader>
              <Thanks sent={sent} />
              <div className="flex flex-wrap justify-end gap-2">
                <Button type="button" variant="outline" onClick={startAfresh}>
                  Send more feedback
                </Button>
                <Button type="button" onClick={() => onOpenChange(false)}>
                  Done
                </Button>
              </div>
            </>
          )}
        </DialogContent>
      </Dialog>
      {live && (
        <RecordingBar
          seconds={live.seconds}
          level={live.level}
          withVoice={live.withVoice}
          onStop={stopRecording}
          onDiscard={discardRecording}
          stopRef={stopRef}
        />
      )}
      <p className="sr-only" role="status">
        {recordingNews}
      </p>
    </>
  );
}
