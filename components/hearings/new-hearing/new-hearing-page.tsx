"use client";

import { List, Mic, Upload } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import {
  type ComponentType,
  type FormEvent,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { Button } from "@/components/ui/button";
import { ErrorSummary } from "@/components/ui/error-summary";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Notice } from "@/components/ui/notice";
import { Skeleton } from "@/components/ui/skeleton";
import { useErrorTitle } from "@/hooks/use-error-title";
import {
  availableModes,
  CREATE_FAILED_MESSAGE,
  createHearing,
  effectiveMode,
  type HearingStarter,
  initialTemplateId,
  MODE_LABELS,
  NO_TEMPLATE,
  noModeReason,
  START_MODES,
  type StartMode,
  startOutcome,
  supportsNoTemplate,
} from "@/lib/hearings/hearing-start";
import { useReferenceLabel } from "@/lib/hearings/labels";
import {
  readLastTemplate,
  writeLastTemplate,
} from "@/lib/hearings/last-template";
import { HEARINGS_HREF } from "@/lib/hearings/routes";
import {
  CASE_REFERENCE_MAX_LENGTH,
  checkCaseReference,
} from "@/lib/recording/case-reference";
import { todayInLondon } from "@/lib/recording/hearing-date";
import { TOAST_DURATION_MS, toast } from "@/lib/toast";
import { useAccess } from "@/providers/access";
import { useJurisdiction } from "@/providers/jurisdiction";
import { useDictationEnabled } from "@/providers/runtime-flags";
import { ChoiceCard } from "./choice-card";
import { TemplateChoice } from "./template-choice";
import { useStartTemplates } from "./use-start-templates";

// DIAAT-560a, D30, D41 (P:3025-3067 `views.new`, `handlers.nmode`, `ntpl`, `ncreate`): New hearing at
// /hearings/new, /hearings/new/dictate and /hearings/new/later (the same page; the last two
// preselect the way to start). The template is chosen first because it decides the rest; then how to
// start; then the case reference and date. Creating makes the hearing record FIRST, so it exists
// even if nothing is added later, and only then leads on.
//
// Behind `redesign_new_hearing` (new-hearing-gate.tsx), which stays off in production until D38.

const NARROW = "mx-auto w-full max-w-[720px] px-4 py-8 sm:px-6";
const LEGEND = "p-0 text-[15px] font-semibold";
const HINT_CLASS = "-mt-0.5 mb-1 text-[12.5px] text-muted-foreground";

const REFERENCE_ID = "new-hearing-reference";
const DATE_ID = "new-hearing-date";
const SUBMIT_ID = "new-hearing-submit";
const TEMPLATE_HINT_ID = "new-hearing-template-hint";
const MODE_GROUP = "new-hearing-mode";

const MODE_ICONS: Record<
  StartMode,
  ComponentType<{ className?: string; "aria-hidden"?: boolean }>
> = {
  dictate: Mic,
  upload: Upload,
  later: List,
};

function newKey(): string {
  try {
    return crypto.randomUUID();
  } catch {
    // `randomUUID` needs a secure address (https or localhost); this does not.
    return Array.from(crypto.getRandomValues(new Uint8Array(16)), (byte) =>
      byte.toString(16).padStart(2, "0")
    ).join("");
  }
}

function Breadcrumb() {
  return (
    <nav aria-label="Breadcrumb" className="mb-2">
      <p className="text-sm font-medium">
        <Link
          href={HEARINGS_HREF}
          className="inline-flex min-h-6 items-center text-primary underline underline-offset-2"
        >
          Hearings
        </Link>
      </p>
    </nav>
  );
}

function Heading() {
  return (
    <>
      <h1 className="text-3xl font-bold tracking-tight">New hearing</h1>
      <p className="mb-6 mt-2 text-muted-foreground">
        Choose a template and give two details. You can answer the rest of the
        template&rsquo;s questions while you work.
      </p>
    </>
  );
}

export function NewHearingPage({
  initialMode = "dictate",
  starter = createHearing,
}: {
  /** The way to start that is selected first (`/hearings/new/dictate`, `/hearings/new/later`). */
  initialMode?: StartMode;
  /** The seam to the hearing entity; the real call by default, a test's own otherwise. */
  starter?: HearingStarter;
}) {
  const router = useRouter();
  const { can } = useAccess();
  const { current, hasHearingRecordings, settings } = useJurisdiction();
  const dictationEnabled = useDictationEnabled();
  const referenceLabel = useReferenceLabel();
  const code = current?.code ?? null;
  const jurisdictionName = current?.name ?? "this jurisdiction";

  const templates = useStartTemplates();

  const availability = {
    dictationEnabled,
    canDictate: can("dictation.use"),
    canOwnRecordings: can("recording.own"),
    hasHearingRecordings,
  };
  const modes = availableModes(availability);

  const [wantedMode, setWantedMode] = useState<StartMode>(initialMode);
  const mode = effectiveMode(wantedMode, modes);

  // The remembered template is read after mount (storage is the browser's) and used only once the
  // templates have loaded, so the server's and the first client render agree.
  const [lastUsedId, setLastUsedId] = useState<string | null>(null);
  useEffect(() => {
    setLastUsedId(readLastTemplate(code));
  }, [code]);
  const [chosenTemplate, setChosenTemplate] = useState<string | null>(null);

  const [reference, setReference] = useState("");
  const [hearingDate, setHearingDate] = useState(todayInLondon);
  const [referenceError, setReferenceError] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [creating, setCreating] = useState(false);
  // One key for one set of details, so a retry that sends the same thing cannot make a second hearing
  // (the API hands back the one it made); a change of details is a new hearing, so a new key.
  const keyRef = useRef<{ signature: string; key: string } | null>(null);

  const summary = useMemo(() => {
    if (referenceError) return [{ id: REFERENCE_ID, message: referenceError }];
    if (failed) return [{ id: SUBMIT_ID, message: CREATE_FAILED_MESSAGE }];
    return [];
  }, [referenceError, failed]);
  useErrorTitle(summary.length > 0);

  const cancel = (
    <Button asChild variant="outline">
      <Link href={HEARINGS_HREF}>Cancel</Link>
    </Button>
  );

  if (mode === null) {
    // Nothing to start with: say why, rather than show an empty form (facts, never a guess).
    return (
      <div className={NARROW}>
        <Breadcrumb />
        <Heading />
        <Notice variant="amber" title="You can't start a hearing here.">
          {noModeReason(availability, jurisdictionName)}
        </Notice>
        <div className="mt-4">
          <Button asChild variant="outline">
            <Link href={HEARINGS_HREF}>Back to Hearings</Link>
          </Button>
        </div>
      </div>
    );
  }

  if (templates.status === "loading") {
    return (
      <div className={NARROW}>
        <Breadcrumb />
        <Heading />
        <div role="status">
          <span className="sr-only">Loading templates</span>
          <Skeleton
            aria-hidden="true"
            className="h-40 w-full motion-reduce:animate-none"
          />
        </div>
      </div>
    );
  }

  if (templates.status === "failed") {
    return (
      <div className={NARROW}>
        <Breadcrumb />
        <Heading />
        <Notice
          variant="red"
          title="We couldn't load the templates."
          actions={
            <Button type="button" size="sm" onClick={templates.retry}>
              Try again
            </Button>
          }
        >
          Nothing has been created. Try again, or go back to Hearings.
        </Notice>
        <div className="mt-4">{cancel}</div>
      </div>
    );
  }

  const offered = templates.templates;
  const offerNone = supportsNoTemplate(offered);
  const templateId =
    chosenTemplate !== null &&
    (chosenTemplate === NO_TEMPLATE
      ? offerNone
      : offered.some((t) => t.id === chosenTemplate))
      ? chosenTemplate
      : initialTemplateId(offered, lastUsedId);

  const onReferenceChange = (value: string) => {
    setReference(value);
    if (referenceError) setReferenceError(null);
  };

  const onSubmit = async (event: FormEvent) => {
    event.preventDefault();
    if (creating) return;

    const checked = checkCaseReference(reference);
    if (!checked.ok) {
      setFailed(false);
      setReferenceError(
        checked.error === "Enter a case reference"
          ? `Enter the ${referenceLabel.toLowerCase()}`
          : checked.error
      );
      setAttempt((n) => n + 1);
      return;
    }
    setReferenceError(null);
    setFailed(false);

    const input = {
      templateId: templateId === NO_TEMPLATE ? null : templateId,
      caseReference: checked.caseReference,
      hearingDate: hearingDate === "" ? null : hearingDate,
    };
    const signature = JSON.stringify(input);
    if (keyRef.current?.signature !== signature) {
      keyRef.current = { signature, key: newKey() };
    }

    setCreating(true);
    let hearingId: string;
    try {
      // The hearing first: it exists even if nothing is added to it afterwards (S-2.6).
      ({ hearingId } = await starter({
        ...input,
        idempotencyKey: keyRef.current.key,
      }));
    } catch (error) {
      console.error("Failed to create the hearing", error);
      // The form keeps what was typed and chosen; nothing was saved.
      setFailed(true);
      setAttempt((n) => n + 1);
      setCreating(false);
      return;
    }

    writeLastTemplate(code, input.templateId);
    const outcome = startOutcome(mode, hearingId, checked.caseReference);
    if (outcome.toast) {
      toast.success(outcome.toast, { duration: TOAST_DURATION_MS });
    }
    router.push(outcome.href);
  };

  return (
    <div className={NARROW}>
      <Breadcrumb />
      <Heading />

      <form noValidate onSubmit={onSubmit}>
        <ErrorSummary errors={summary} focusKey={attempt} />

        <div className="flex flex-col gap-7 rounded-xl border border-border bg-card p-6">
          <fieldset
            aria-describedby={TEMPLATE_HINT_ID}
            className="m-0 flex min-w-0 flex-col gap-2.5 border-0 p-0"
          >
            <legend className={LEGEND}>1. Which template?</legend>
            <p id={TEMPLATE_HINT_ID} className={HINT_CLASS}>
              Your administrator manages these in Manage &rarr; Templates.
            </p>
            <TemplateChoice
              templates={offered}
              selectedId={templateId}
              lastUsedId={lastUsedId}
              offerNone={offerNone}
              onSelect={setChosenTemplate}
            />
          </fieldset>

          <fieldset className="m-0 flex min-w-0 flex-col gap-2.5 border-0 p-0">
            <legend className={LEGEND}>2. How do you want to start?</legend>
            <div className="grid gap-3">
              {START_MODES.filter((m) => modes.includes(m)).map((m) => (
                <ChoiceCard
                  key={m}
                  id={`new-hearing-mode-${m}`}
                  name={MODE_GROUP}
                  value={m}
                  checked={mode === m}
                  onSelect={(value) => setWantedMode(value as StartMode)}
                  icon={MODE_ICONS[m]}
                  title={
                    <b className="font-semibold">{MODE_LABELS[m].title}</b>
                  }
                  description={MODE_LABELS[m].description}
                />
              ))}
            </div>
          </fieldset>

          <fieldset className="m-0 flex min-w-0 flex-col gap-3.5 border-0 p-0">
            <legend className={LEGEND}>3. Case details</legend>
            <Field
              id={REFERENCE_ID}
              label={referenceLabel}
              hint={
                settings?.caseReferenceExample
                  ? `For example ${settings.caseReferenceExample}`
                  : "As it appears on the case"
              }
              error={referenceError}
            >
              {(control) => (
                <Input
                  {...control}
                  type="text"
                  value={reference}
                  onChange={(event) => onReferenceChange(event.target.value)}
                  maxLength={CASE_REFERENCE_MAX_LENGTH}
                  autoComplete="off"
                  spellCheck={false}
                  aria-required="true"
                />
              )}
            </Field>
            <Field id={DATE_ID} label="Hearing date" optional>
              {(control) => (
                <div className="max-w-52">
                  <Input
                    {...control}
                    type="date"
                    value={hearingDate}
                    onChange={(event) => setHearingDate(event.target.value)}
                  />
                </div>
              )}
            </Field>
          </fieldset>
        </div>

        <div className="mt-4 flex flex-wrap items-center justify-end gap-3">
          {cancel}
          <Button
            id={SUBMIT_ID}
            type="submit"
            size="lg"
            aria-disabled={creating ? "true" : undefined}
          >
            {mode === "dictate" ? (
              <Mic aria-hidden="true" className="size-4" />
            ) : null}
            {creating ? "Creating…" : MODE_LABELS[mode].submit}
          </Button>
        </div>
        <p role="status" className="sr-only">
          {creating ? "Creating the hearing" : ""}
        </p>
      </form>
    </div>
  );
}
