"use client";

import { Check, FileText, Loader2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type React from "react";
import { useEffect, useRef, useState } from "react";
import { useTemplates } from "@/components/admin/templates/template-provider";
import { UploadRoute } from "@/components/admin/templates/upload-route";
import { Button } from "@/components/ui/button";
import { ErrorSummary } from "@/components/ui/error-summary";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { SOFT_TONE_CLASS } from "@/components/ui/tone";
import { useFieldErrors } from "@/hooks/use-field-errors";
import { useJurisdictionSwitchGuard } from "@/hooks/use-jurisdiction-switch-guard";
import { announce } from "@/lib/announce";
import { draftOf } from "@/lib/template-draft";
import { fieldToSave } from "@/lib/template-editing";
import { templateHref, templatesHref } from "@/lib/template-routes";
import {
  askForFieldsSummaryFocus,
  boxesText,
  chosenAnnouncement,
  FILE_TOO_LARGE,
  FORMAT_HINT,
  type FoundCounts,
  foundCounts,
  isDuplicateName,
  isMissingRoute,
  kindsText,
  looksBlockedByTheWaf,
  NAME_REQUIRED,
  refusalText,
  SEVERAL_FILES,
  sizeText,
  UPLOADED_AS_DRAFT,
} from "@/lib/template-upload";
import {
  type AdminTemplate,
  inspectTemplateFile,
  MAX_TEMPLATE_BYTES,
  saveTemplate,
  type TemplateInspection,
  uploadTemplate,
} from "@/lib/templates-api";
import { toast } from "@/lib/toast";

/**
 * `/admin/templates/new` (DIAAT-563, templates-15, S-6.10; prototype 3713 to 3747): upload a
 * Word template. The page says how to make the Word file first, then asks for it; on choosing
 * one it asks the API what is in it (`inspect`, which creates nothing), says what it found,
 * and asks for the name. Only "Set up the fields" creates the template, as a Draft, and goes
 * to its Fields step.
 *
 * - A file BenchNotes cannot use is an error summary with the API's words; nothing is created
 *   and the form is not shown.
 * - Drag and drop is an extra: "Choose file" is a button that opens the picker (AC-X4).
 * - An older API has no `inspect` route (404 or 405): the file is uploaded as soon as it is
 *   chosen, as the live editor does, and the page goes to Fields (BD-templates-15-2).
 * - The name and service travel in headers. If Front Door's WAF blocks them (a 403 with no
 *   message from the API), the template is made with the automatic name and then renamed with
 *   the save, which goes as `application/octet-stream` (BD-templates-15-3).
 */

const CHOOSE_ID = "template-choose-file";
const SUBMIT_ID = "template-set-up";
const FORMAT_HINT_ID = "tfmt";
const MUTED = "text-[color:var(--bn-text-2,hsl(var(--muted-foreground)))]";
const DOCX_TYPE =
  "application/vnd.openxmlformats-officedocument.wordprocessingml.document";
const NAME_LIMIT = 200;

type Phase =
  | { kind: "empty" }
  | { kind: "checking"; file: File }
  /** An older API: the file goes up as soon as it is chosen. */
  | { kind: "uploading"; file: File }
  | { kind: "ready"; file: File; inspection: TemplateInspection };

type FieldName = "name";

/** The page: its frame (breadcrumb, `h1`, states), around the body. */
export function UploadPage() {
  const [hasError, setHasError] = useState(false);
  return (
    <UploadRoute error={hasError}>
      <UploadBody onError={setHasError} />
    </UploadRoute>
  );
}

function UploadBody({ onError }: { onError: (hasError: boolean) => void }) {
  const router = useRouter();
  const { code, applySaved } = useTemplates();
  const [phase, setPhase] = useState<Phase>({ kind: "empty" });
  /** Why the last file could not be used (the summary on the file), and a failure to create. */
  const [refusal, setRefusal] = useState<string | null>(null);
  const [problem, setProblem] = useState<string | null>(null);
  /** Counts the times a refusal or a failure was shown, so the summary takes focus each time. */
  const [shownCount, setShownCount] = useState(0);
  const [name, setName] = useState("");
  const [service, setService] = useState("");
  const [submitting, setSubmitting] = useState(false);
  const [done, setDone] = useState(false);
  const { errors, idFor, show, clear, summary, attempt } =
    useFieldErrors<FieldName>(["name"]);

  const input = useRef<HTMLInputElement>(null);
  const chooseButton = useRef<HTMLButtonElement>(null);
  /** The check in flight that counts: a newer choice makes an older answer stale. */
  const current = useRef(0);
  const [dragging, setDragging] = useState(false);
  /** Focus the Choose file button once it is drawn again ("Choose a different file"). */
  const [refocusChoose, setRefocusChoose] = useState(0);
  const lastRefocus = useRef(0);
  /** Focus the name once a file has been checked. */
  const [focusName, setFocusName] = useState(0);
  const lastFocusName = useRef(0);

  const busy =
    submitting || phase.kind === "checking" || phase.kind === "uploading";
  useJurisdictionSwitchGuard({ busy, unsaved: false });

  const submitId = SUBMIT_ID;

  // The summary: a file that cannot be used, a failure to create, or what the form found.
  const items = refusal
    ? [{ id: CHOOSE_ID, message: refusal }]
    : problem
      ? [{ id: submitId, message: problem }]
      : summary;
  const shownError = items.length > 0;
  useEffect(() => {
    onError(shownError);
    return () => onError(false);
  }, [shownError, onError]);

  useEffect(() => {
    if (refocusChoose !== lastRefocus.current) {
      lastRefocus.current = refocusChoose;
      chooseButton.current?.focus();
    }
  }, [refocusChoose]);
  useEffect(() => {
    if (focusName !== lastFocusName.current && phase.kind === "ready") {
      lastFocusName.current = focusName;
      document.getElementById(idFor("name"))?.focus();
    }
  }, [focusName, phase, idFor]);

  function reset() {
    current.current += 1;
    setPhase({ kind: "empty" });
    setRefusal(null);
    setProblem(null);
    setName("");
    setService("");
    clear();
  }

  /** The template exists: put it in the list, say so, and go to its Fields step. */
  function finish(added: AdminTemplate, message: string) {
    applySaved(added);
    toast.success(message);
    if (added.problems.length > 0) askForFieldsSummaryFocus(added.id);
    setDone(true);
    router.push(templateHref(added.id));
  }

  function refuse(message: string) {
    current.current += 1;
    setPhase({ kind: "empty" });
    setRefusal(message);
    setShownCount((n) => n + 1);
  }

  async function choose(file: File) {
    if (!code || busy) return;
    const mine = ++current.current;
    setRefusal(null);
    setProblem(null);
    clear();
    if (file.size > MAX_TEMPLATE_BYTES) {
      refuse(FILE_TOO_LARGE);
      return;
    }
    setPhase({ kind: "checking", file });
    try {
      const inspection = await inspectTemplateFile(code, file);
      if (current.current !== mine) return;
      setName(inspection.name_suggestion);
      setService("");
      setPhase({ kind: "ready", file, inspection });
      announce(chosenAnnouncement(foundCounts(inspection)));
      setFocusName((n) => n + 1);
    } catch (error) {
      if (current.current !== mine) return;
      if (!isMissingRoute(error)) {
        refuse(refusalText(error));
        return;
      }
      // An older API: upload now, as the live editor does.
      setPhase({ kind: "uploading", file });
      try {
        const added = await uploadTemplate(code, file);
        if (current.current !== mine) return;
        finish(added, UPLOADED_AS_DRAFT);
      } catch (failure) {
        if (current.current !== mine) return;
        refuse(refusalText(failure));
      }
    }
  }

  function picked(event: React.ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    // So that choosing the same file again is a change.
    event.target.value = "";
    if (file) void choose(file);
  }

  function dropped(event: React.DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setDragging(false);
    if (busy) return;
    const files = Array.from(event.dataTransfer?.files ?? []);
    if (files.length === 0) return;
    if (files.length > 1) {
      refuse(SEVERAL_FILES);
      return;
    }
    void choose(files[0]);
  }

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (phase.kind !== "ready" || submitting || done || !code) return;
    const typed = name.trim();
    setProblem(null);
    if (!typed) {
      show({ name: NAME_REQUIRED });
      return;
    }
    show({});
    const { file } = phase;
    const named = { name: typed, service: service.trim() };
    setSubmitting(true);
    try {
      let added: AdminTemplate;
      try {
        added = await uploadTemplate(code, file, undefined, named);
      } catch (error) {
        if (!looksBlockedByTheWaf(error)) throw error;
        added = await createWithoutHeaders(code, file, named);
      }
      finish(added, UPLOADED_AS_DRAFT);
    } catch (error) {
      if (isDuplicateName(error)) {
        show({ name: (error as Error).message });
      } else {
        setProblem(refusalText(error));
        setShownCount((n) => n + 1);
      }
      setSubmitting(false);
    }
  }

  /** The WAF blocked the name: make it with the automatic name, then rename it. The rename
   * goes as the save does (an octet-stream body). If it fails the template exists, so say so
   * and go on to its Fields step, where the name can be changed. */
  async function createWithoutHeaders(
    templates: string,
    file: File,
    named: { name: string; service: string }
  ): Promise<AdminTemplate> {
    const created = await uploadTemplate(templates, file);
    try {
      const draft = draftOf(created);
      return await saveTemplate(templates, created.id, {
        name: named.name,
        service: named.service || null,
        fields: created.fields.map((field) =>
          fieldToSave(field, draft.optionText, draft.fields)
        ),
        stage: created.stage,
        version: created.version,
      });
    } catch {
      toast.warning(
        `BenchNotes could not set the name you typed, so it is called ${created.name}. Change it on the Fields step.`
      );
      return created;
    }
  }

  const ready = phase.kind === "ready" ? phase : null;
  const counts = ready ? foundCounts(ready.inspection) : null;

  return (
    <div className="max-w-[760px] space-y-4">
      <p className={`max-w-[660px] ${MUTED}`}>
        Make the document in Word first. Put a content control (Developer tab →
        Controls) wherever BenchNotes should fill something in, and give each
        one a tag, such as{" "}
        <span className="font-mono text-[0.92em] text-foreground">
          CaseNumber
        </span>
        .
      </p>

      <ErrorSummary
        errors={items}
        title="There’s a problem"
        focusKey={refusal || problem ? shownCount : attempt}
      />

      <div className="rounded-[var(--bn-r-lg,0.75rem)] border border-[color:var(--bn-border,hsl(var(--border)))] bg-[color:var(--bn-surface,hsl(var(--background)))] p-6">
        {/* One file input for both states; the button below opens it. */}
        <input
          ref={input}
          type="file"
          accept={`.docx,${DOCX_TYPE}`}
          hidden
          data-testid="template-file-input"
          onChange={picked}
        />

        {ready ? (
          <>
            <div className="flex flex-wrap items-center gap-3">
              <FileText
                aria-hidden="true"
                className="size-5 shrink-0 text-[color:var(--bn-accent-text,hsl(var(--primary)))]"
              />
              <div className="min-w-0 flex-1 basis-48">
                <b className="break-words font-semibold">
                  {ready.inspection.file_name}
                </b>
                <div
                  className={`text-[12.5px] text-[color:var(--bn-text-3,hsl(var(--muted-foreground)))]`}
                >
                  {sizeText(ready.inspection.size)} · Word document
                </div>
              </div>
              <Button
                type="button"
                variant="ghost"
                size="sm"
                disabled={submitting}
                onClick={() => {
                  reset();
                  setRefocusChoose((n) => n + 1);
                }}
              >
                Choose a different file
              </Button>
            </div>

            {counts ? <Found counts={counts} /> : null}

            <form
              noValidate
              onSubmit={(event) => void submit(event)}
              className="mt-4"
            >
              <div className="grid gap-4 sm:grid-cols-2">
                <Field
                  id={idFor("name")}
                  label="Name judges choose it by"
                  error={errors.name}
                >
                  {(control) => (
                    <Input
                      {...control}
                      value={name}
                      maxLength={NAME_LIMIT}
                      autoComplete="off"
                      onChange={(event) => {
                        setName(event.target.value);
                        clear("name");
                      }}
                    />
                  )}
                </Field>
                <Field
                  label="Service"
                  optional
                  hint="Shown next to the name if you have several with one name"
                >
                  {(control) => (
                    <Input
                      {...control}
                      value={service}
                      maxLength={NAME_LIMIT}
                      autoComplete="off"
                      onChange={(event) => setService(event.target.value)}
                    />
                  )}
                </Field>
              </div>
              <div className="mt-5 flex flex-wrap items-center justify-end gap-3">
                <Button asChild variant="outline">
                  <Link href={templatesHref()}>Cancel</Link>
                </Button>
                <Button type="submit" id={submitId}>
                  {submitting ? (
                    <Loader2
                      aria-hidden="true"
                      className="animate-spin motion-reduce:animate-none"
                    />
                  ) : null}
                  Set up the fields
                </Button>
              </div>
              {submitting ? (
                <p role="status" className="sr-only">
                  Setting up the fields…
                </p>
              ) : null}
            </form>
          </>
        ) : (
          <div
            data-dragging={dragging || undefined}
            className="rounded-[var(--bn-r,0.5rem)] border-2 border-dashed border-[color:var(--bn-border-strong,hsl(var(--border)))] px-4 py-10 text-center data-[dragging]:border-[color:var(--bn-accent,hsl(var(--primary)))] data-[dragging]:bg-[color:var(--bn-accent-soft,hsl(var(--muted)))]"
            onDragEnter={(event) => {
              event.preventDefault();
              setDragging(true);
            }}
            onDragOver={(event) => {
              event.preventDefault();
              setDragging(true);
            }}
            onDragLeave={() => setDragging(false)}
            onDrop={dropped}
          >
            <FileText
              aria-hidden="true"
              className={`mx-auto mb-2 size-8 ${MUTED}`}
            />
            <h2 className="text-base font-semibold">
              Drop a .docx file here, or choose one
            </h2>
            <p id={FORMAT_HINT_ID} className={`mt-1.5 text-sm ${MUTED}`}>
              {FORMAT_HINT}
            </p>
            <Button
              ref={chooseButton}
              id={CHOOSE_ID}
              type="button"
              className="mt-4"
              aria-describedby={FORMAT_HINT_ID}
              aria-disabled={busy || undefined}
              onClick={() => {
                if (!busy) input.current?.click();
              }}
            >
              Choose file
            </Button>
            {phase.kind === "checking" || phase.kind === "uploading" ? (
              <p role="status" className={`mt-3 text-sm ${MUTED}`}>
                {phase.kind === "checking"
                  ? "Checking your file"
                  : "Uploading your file"}
              </p>
            ) : null}
          </div>
        )}
      </div>
    </div>
  );
}

/** What was found, in a green notice (`role="status"`, so it is announced as it appears). */
function Found({ counts }: { counts: FoundCounts }) {
  return (
    <div
      role="status"
      data-slot="found"
      className={`my-4 flex items-start gap-2.5 rounded-lg px-3.5 py-3 text-[13.5px] leading-normal ${SOFT_TONE_CLASS.green}`}
    >
      <Check aria-hidden="true" className="mt-0.5 size-4 shrink-0" />
      <span>
        <b className="font-semibold">We found {boxesText(counts.total)}:</b>{" "}
        {kindsText(counts)}. We’ve suggested a type for each. You’ll check them
        next.
      </span>
    </div>
  );
}
