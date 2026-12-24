"use client";

import { Check } from "lucide-react";
import Link from "next/link";
import { type RefObject, useEffect, useRef, useState } from "react";
import { DiscardVersionAction } from "@/components/admin/templates/discard-version-dialog";
import { MoveBackDialog } from "@/components/admin/templates/move-back-dialog";
import { StageChoice } from "@/components/admin/templates/stage-choice";
import { versionNumberOf } from "@/components/admin/templates/template-frame";
import { useTemplates } from "@/components/admin/templates/template-provider";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { ErrorSummary } from "@/components/ui/error-summary";
import { Field, FieldError, fieldErrorId } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { useFieldErrors } from "@/hooks/use-field-errors";
import { useTemplateTitle } from "@/hooks/use-template-title";
import { useVersionState } from "@/hooks/use-template-versioning";
import { sectionById } from "@/lib/manage/sections";
import {
  NO_SIGN_OFF,
  type SignOffDraft,
  signedOffText,
  signOffToSend,
} from "@/lib/sign-off";
import { fieldToSave, message } from "@/lib/template-editing";
import {
  isMoveBack,
  needsSignOff,
  problemMessages,
  SIGN_OFF_NAME_MISSING,
  SIGN_OFF_TICK_MISSING,
  savedToast,
} from "@/lib/template-publish";
import { templateHref } from "@/lib/template-routes";
import {
  VERSION_SIGN_OFF_TEXT,
  versionPublishedToast,
  versionPublishTitle,
  versionSavedToast,
} from "@/lib/template-versioning";
import {
  type AdminTemplate,
  saveTemplate,
  TemplateRefusedError,
  type TemplateStage,
} from "@/lib/templates-api";
import { toast } from "@/lib/toast";
import { cn } from "@/lib/utils";

type SignOffField = "signOffName" | "signOffConfirmed";
const ORDER: readonly SignOffField[] = ["signOffName", "signOffConfirmed"];

/** What stopped a Save, to show in the summary at the top of the card. */
interface Stopped {
  /** `blocked`: the template has problems and the chosen stage is not Draft (nothing was sent).
   * `refused`: the API refused the save and listed what is missing. */
  kind: "blocked" | "refused";
  messages: string[];
  /** Counts attempts, so the summary takes focus again on a second Save. */
  attempt: number;
}

/**
 * The Publish step (DIAAT-563 T-10, S-6.9, DIAAT-347 and 336 parity; prototype `publishStep`,
 * lines 3645 to 3711): who can choose the template (Draft, Test, Live), the service lead's
 * sign-off when it goes Live, sharing, and the template's name and service (SD-22: the prototype
 * lists them here but draws no control; the live editor has both). One Save sends the whole
 * working copy through `saveTemplate`, so unsaved edits made on the Fields step are saved with
 * it, as in the live editor.
 *
 * With a version in progress (unit 25, `template_versioning`, prototype lines 3667 to 3695) the
 * same page is about that version: who gets version {n} (Draft, Test or Live; Live needs the
 * sign-off and is blocked by problems like Test), saved by `revision_stage` with the template's
 * own stage left alone (the API refuses to move it meanwhile), and a **Discard version {n}…**
 * button at the left of the footer, apart from Save (AC-X13).
 */
export function PublishStep() {
  const { current, working } = useTemplates();
  if (!current || !working) return null;
  // Keyed by template: a sign-off typed for one is never carried to another.
  return <PublishForm key={current.id} template={current} />;
}

/** The page's `h1` takes focus after a save (a change that does not change the pathname). */
function focusHeading() {
  document
    .querySelector<HTMLElement>('[data-slot="template-frame"] h1')
    ?.focus();
}

function PublishForm({ template }: { template: AdminTemplate }) {
  const {
    code,
    jurisdictionName,
    working,
    setWorking,
    applySaved,
    setRefused,
    setBusy,
  } = useTemplates();
  const draft = working as NonNullable<typeof working>;
  const [signOff, setSignOff] = useState<SignOffDraft>(NO_SIGN_OFF);
  const [stopped, setStopped] = useState<Stopped | null>(null);
  const [confirmMoveBack, setConfirmMoveBack] = useState(false);
  // A version in progress: its stage is chosen here; the template's own stays as it is.
  const versionState = useVersionState(template);
  const inProgress = versionState?.kind === "in-progress" ? versionState : null;
  const [revStage, setRevStage] = useState<TemplateStage>(
    inProgress?.stage ?? "draft"
  );
  // The API moved the version (a new file took it back to Draft): the cards follow it.
  const [seenStage, setSeenStage] = useState(inProgress?.stage ?? null);
  if (seenStage !== (inProgress?.stage ?? null)) {
    setSeenStage(inProgress?.stage ?? null);
    if (inProgress) setRevStage(inProgress.stage);
  }
  const saving = useRef(false);
  const saveButton = useRef<HTMLButtonElement | null>(null);
  // Where focus goes once the move-back question has closed: Save after Cancel or Escape (the
  // dialog has no trigger to return it to), the heading after a save made from it. Focus
  // cannot move while the dialog is open: it holds focus.
  const afterClose = useRef<"save" | "heading" | "summary" | null>(null);
  const summaryRef = useRef<HTMLDivElement | null>(null);
  const { errors, idFor, show, clear, summary, attempt, focusFirstInvalid } =
    useFieldErrors<SignOffField>(ORDER);

  const stage = inProgress ? revStage : draft.stage;
  const askSignOff = inProgress
    ? revStage === "live"
    : needsSignOff(template, stage);
  // Absent from an API from before DIAAT-336: no sharing is offered, and none is sent.
  const canShare = template.shared_as_base !== undefined;
  const version = versionNumberOf(template);
  const problems = problemMessages(template);
  const showStopped =
    stopped !== null && (stopped.kind === "refused" || stage !== "draft");
  const hasErrors = showStopped || summary.length > 0;
  useTemplateTitle(
    `${hasErrors ? "Error: " : ""}${
      inProgress
        ? versionPublishTitle(template.name, inProgress.n)
        : `${template.name} – Publish`
    }`
  );

  const jurisdiction = jurisdictionName ?? "this jurisdiction’s";
  const peopleHref = sectionById("people")?.href ?? "/manage/people";

  function setStage(next: TemplateStage) {
    if (inProgress) setRevStage(next);
    else setWorking((d) => ({ ...d, stage: next }));
    clear();
    // A summary from an earlier Save is about that attempt. Taking it away here also means it
    // is never mounted by arrowing through the cards, so it cannot take focus off the radios.
    setStopped(null);
  }

  useEffect(() => {
    if (confirmMoveBack || afterClose.current === null) return;
    const target = afterClose.current;
    afterClose.current = null;
    if (target === "heading") focusHeading();
    else if (target === "summary") summaryRef.current?.focus();
    else saveButton.current?.focus();
  }, [confirmMoveBack]);

  async function run(fromDialog = false) {
    if (saving.current || code === null) return;
    saving.current = true;
    setBusy(true);
    try {
      const saved = await saveTemplate(code, template.id, {
        name: draft.name,
        service: draft.service.trim() || null,
        // The template's own stage; a version in progress is moved by `revision_stage`.
        stage: draft.stage,
        ...(inProgress && { revision_stage: revStage }),
        sign_off: askSignOff ? signOffToSend(signOff) : undefined,
        ...(canShare && { shared_as_base: draft.shared }),
        version: template.version,
        fields: draft.fields.map((f) =>
          fieldToSave(f, draft.optionText, draft.fields)
        ),
      });
      setRefused(null);
      setStopped(null);
      setSignOff(NO_SIGN_OFF);
      applySaved(saved);
      toast.success(
        inProgress
          ? versionPublishedToast(revStage, inProgress, saved)
          : ((versionState ? versionSavedToast(template, saved) : null) ??
              savedToast(stage))
      );
      if (fromDialog) afterClose.current = "heading";
      else focusHeading();
    } catch (err) {
      if (err instanceof TemplateRefusedError && err.problems.length > 0) {
        setRefused(err.problems);
        setStopped((before) => ({
          kind: "refused",
          messages: err.problems,
          attempt: (before?.attempt ?? 0) + 1,
        }));
        // The dialog holds focus while it is open and closes after this; the summary takes
        // focus once it has, so the person lands on what went wrong, not on Save.
        if (fromDialog) afterClose.current = "summary";
      } else {
        toast.error(message(err));
      }
    } finally {
      saving.current = false;
      setBusy(false);
    }
  }

  function save() {
    // Problems block Test and Live; a Draft may still be saved with them.
    if (problems.length > 0 && stage !== "draft") {
      clear();
      setStopped((before) => ({
        kind: "blocked",
        messages: problems,
        attempt: (before?.attempt ?? 0) + 1,
      }));
      return;
    }
    setStopped(null);
    if (askSignOff && signOffToSend(signOff) === null) {
      show({
        ...(signOff.serviceLead.trim() === ""
          ? { signOffName: SIGN_OFF_NAME_MISSING }
          : {}),
        ...(signOff.confirmed
          ? {}
          : { signOffConfirmed: SIGN_OFF_TICK_MISSING }),
      });
      focusFirstInvalid();
      return;
    }
    clear();
    if (!inProgress && isMoveBack(template.stage, stage)) {
      setConfirmMoveBack(true);
      return;
    }
    void run();
  }

  return (
    <form
      noValidate
      data-slot="publish-step"
      onSubmit={(event) => {
        event.preventDefault();
        save();
      }}
      className="max-w-[760px] space-y-6 rounded-[var(--bn-r-lg,0.75rem)] border border-[color:var(--bn-border,hsl(var(--border)))] bg-[color:var(--bn-surface,hsl(var(--background)))] p-6"
    >
      {showStopped && stopped ? (
        <StoppedSummary
          template={template}
          stopped={stopped}
          summaryRef={summaryRef}
          subject={inProgress ? `version ${inProgress.n}` : "this template"}
        />
      ) : null}
      <ErrorSummary errors={summary} focusKey={attempt} />

      <div className="grid gap-4 sm:grid-cols-2">
        <Field label="Name judges choose it by">
          {(control) => (
            <Input
              {...control}
              value={draft.name}
              maxLength={200}
              autoComplete="off"
              onChange={(event) => {
                const name = event.target.value;
                setWorking((d) => ({ ...d, name }));
              }}
            />
          )}
        </Field>
        <Field label="Service (where it applies)" optional>
          {(control) => (
            <Input
              {...control}
              value={draft.service}
              maxLength={200}
              autoComplete="off"
              onChange={(event) => {
                const service = event.target.value;
                setWorking((d) => ({ ...d, service }));
              }}
            />
          )}
        </Field>
      </div>

      <StageChoice
        value={stage}
        onChange={setStage}
        jurisdictionName={jurisdiction}
        peopleHref={peopleHref}
        version={inProgress ? { n: inProgress.n, m: inProgress.m } : undefined}
      />

      {askSignOff ? (
        <fieldset className="mx-0 min-w-0 border-0 p-0">
          <legend className="mb-1.5 p-0">
            <h2 className="text-base font-semibold">Sign-off</h2>
          </legend>
          <p className="mb-3 text-sm text-[color:var(--bn-text-2,hsl(var(--muted-foreground)))]">
            {inProgress
              ? VERSION_SIGN_OFF_TEXT
              : "A template can only go live once the service lead has signed off this version."}
          </p>
          <div className="flex max-w-[420px] flex-col gap-3">
            <Field
              id={idFor("signOffName")}
              label="Service lead who signed it off"
              error={errors.signOffName}
            >
              {(control) => (
                <Input
                  {...control}
                  value={signOff.serviceLead}
                  maxLength={200}
                  autoComplete="name"
                  onChange={(event) => {
                    const serviceLead = event.target.value;
                    setSignOff((s) => ({ ...s, serviceLead }));
                    clear("signOffName");
                  }}
                />
              )}
            </Field>
            <div className="flex flex-col gap-1.5">
              <div className="flex items-start gap-2.5">
                <Checkbox
                  id={idFor("signOffConfirmed")}
                  checked={signOff.confirmed}
                  className="size-6"
                  aria-invalid={errors.signOffConfirmed ? true : undefined}
                  aria-describedby={
                    errors.signOffConfirmed
                      ? fieldErrorId(idFor("signOffConfirmed"))
                      : undefined
                  }
                  onCheckedChange={(value) => {
                    setSignOff((s) => ({ ...s, confirmed: value === true }));
                    clear("signOffConfirmed");
                  }}
                />
                <Label
                  htmlFor={idFor("signOffConfirmed")}
                  className="font-normal leading-6"
                >
                  {`I confirm the service lead has signed off ${
                    version === null ? "this version" : `version ${version}`
                  }`}
                </Label>
              </div>
              {errors.signOffConfirmed ? (
                <FieldError id={fieldErrorId(idFor("signOffConfirmed"))}>
                  {errors.signOffConfirmed}
                </FieldError>
              ) : null}
            </div>
          </div>
        </fieldset>
      ) : template.sign_off && !inProgress ? (
        <p className="flex items-center gap-1.5 text-sm text-[color:var(--bn-text-2,hsl(var(--muted-foreground)))]">
          <Check
            aria-hidden="true"
            className="size-3.5 shrink-0 text-[color:var(--bn-success,currentColor)]"
          />
          {signedOffText(template.sign_off)}.
        </p>
      ) : null}

      {canShare ? (
        <fieldset className="mx-0 min-w-0 border-0 p-0">
          <legend className="mb-1.5 p-0">
            <h2 className="text-base font-semibold">Sharing</h2>
          </legend>
          <div className="flex items-start gap-2.5">
            <Checkbox
              id="template-share"
              checked={draft.shared}
              className="size-6"
              aria-describedby="template-share-hint"
              onCheckedChange={(value) => {
                const shared = value === true;
                setWorking((d) => ({ ...d, shared }));
              }}
            />
            <div>
              <Label htmlFor="template-share" className="font-normal leading-6">
                Let administrators in other jurisdictions start from a copy of
                this template
              </Label>
              <p
                id="template-share-hint"
                className="text-[12.5px] text-[color:var(--bn-text-3,hsl(var(--muted-foreground)))]"
              >
                Changes saved here later do not change their copies.
              </p>
            </div>
          </div>
        </fieldset>
      ) : null}

      <div
        className={cn(
          "flex flex-wrap items-center gap-3",
          inProgress ? "justify-between" : "justify-end"
        )}
      >
        {inProgress ? (
          <DiscardVersionAction
            template={template}
            state={inProgress}
            placement="footer"
          />
        ) : null}
        <Button ref={saveButton} type="submit">
          Save
        </Button>
      </div>

      {!inProgress && isMoveBack(template.stage, stage) && stage !== "live" ? (
        <MoveBackDialog
          open={confirmMoveBack}
          onOpenChange={(open) => {
            if (!open && afterClose.current === null) {
              afterClose.current = "save";
            }
            setConfirmMoveBack(open);
          }}
          name={template.name}
          to={stage}
          onConfirm={() => run(true)}
        />
      ) : null}
    </form>
  );
}

/**
 * The summary at the top of the card when Save did not go ahead (prototype lines 3654 and
 * 3700): `role="alert"`, `tabindex="-1"`, a 3 px danger border, the API's own messages and a
 * link to the Fields step. It takes focus when it appears and on each new attempt.
 */
function StoppedSummary({
  template,
  stopped,
  summaryRef,
  subject,
}: {
  template: AdminTemplate;
  stopped: Stopped;
  summaryRef: RefObject<HTMLDivElement | null>;
  /** What cannot be tested or go live yet: `this template`, or `version {n}`. */
  subject: string;
}) {
  // Focus when it appears and on each new attempt. It only mounts as the result of a Save:
  // `setStage` takes it away, so choosing a card never remounts it onto the radios.
  // biome-ignore lint/correctness/useExhaustiveDependencies: the attempt is the trigger
  useEffect(() => {
    summaryRef.current?.focus();
  }, [stopped.attempt]);
  return (
    <div
      ref={summaryRef}
      role="alert"
      tabIndex={-1}
      data-slot="error-summary"
      className="rounded-[var(--bn-r,0.5rem)] border-[3px] border-[color:var(--bn-danger,hsl(var(--destructive)))] bg-[color:var(--bn-surface,hsl(var(--background)))] px-4 py-3.5 text-foreground"
    >
      <h2 className="mb-1.5 text-[15px] font-semibold">There’s a problem</h2>
      <p className="mb-1.5 text-[13px]">
        {stopped.kind === "blocked"
          ? "Fix these on the "
          : "This template cannot be saved yet. Fix these on the "}
        <Link
          href={templateHref(template.id, "fields")}
          className="inline-flex min-h-6 items-center font-semibold text-[color:var(--bn-danger,hsl(var(--destructive)))] underline underline-offset-2"
        >
          Fields
        </Link>
        {stopped.kind === "blocked"
          ? ` step before ${subject} can be tested or go live:`
          : " step:"}
      </p>
      <ul className="m-0 list-disc pl-[18px] text-[13px]">
        {stopped.messages.map((text) => (
          <li key={text}>{text}</li>
        ))}
      </ul>
    </div>
  );
}
