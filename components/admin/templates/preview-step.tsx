"use client";

import { Download, Loader2, Wand2 } from "lucide-react";
import Link from "next/link";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { DocumentPreview } from "@/components/admin/templates/document-preview";
import { useTemplates } from "@/components/admin/templates/template-provider";
import { useStepError } from "@/components/admin/templates/template-step-page";
import { TemplateForm } from "@/components/audio/dictation/template-form";
import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import { focusField } from "@/hooks/use-field-errors";
import { useVersionState } from "@/hooks/use-template-versioning";
import {
  clearedDetails,
  DOCUMENT_DEBOUNCE_MS,
  detailsFittingForm,
  type Failure,
  failureOf,
  MISSING_SHOWN,
  previewFileName,
  saveFile,
} from "@/lib/template-preview";
import { templateHref } from "@/lib/template-routes";
import { previewHeading } from "@/lib/template-versioning";
import {
  type AdminTemplate,
  type AvailableTemplate,
  fetchTemplateForm,
  missingValues,
  type PreviewBlocks,
  previewBlocks,
  previewTemplate,
  sampleValues,
  type TemplateValues,
  valuesToSend,
} from "@/lib/templates-api";
import { toast } from "@/lib/toast";

/**
 * The Preview step (DIAAT-563 T-9, S-6.8, DIAAT-346, D10): fill in the judges' form on the left,
 * as a judge would, and the document they would get is drawn on the right, updating as the form
 * changes. The Word file the page offers to download is the document; the one on screen is an
 * approximation (D10), and the page says so.
 *
 * It is made from the **saved** template. A template with problems, or with unsaved edits, is
 * told so in a notice, not by a disabled button (AC-X7, SD-14): the buttons stay, and press-
 * ing one says why with a toast and moves focus to the notice.
 *
 * Kept from the live preview (`TemplatePreview`, parity P-11): the sample details are kept across
 * saves and fit to the saved fields, a cleared answer stays cleared, a form that answers after the
 * editor reopened is ignored, and a failure is in plain words with the API's `problems`.
 */

const LINK_BOXES = "Link every box to a field before previewing";
const SAVE_FIRST = "Save your changes first";

export function PreviewStep() {
  const { code, current, unsaved, samplesOf, setSamplesOf } = useTemplates();
  if (!(code && current)) return null;
  return (
    <PreviewBody
      // Another template: a new form, new details, nothing of the last one's carries over.
      key={current.id}
      code={code}
      template={current}
      unsaved={unsaved}
      values={samplesOf(current.id)}
      onValuesChange={(next) => setSamplesOf(current.id, next)}
    />
  );
}

function stageNote(stage: AdminTemplate["stage"]): string {
  if (stage === "draft") return "Judges cannot choose this template yet.";
  if (stage === "test")
    return "Only its test group and administrators can choose this template.";
  return "";
}

function PreviewBody({
  code,
  template,
  unsaved,
  values,
  onValuesChange,
}: {
  code: string;
  /** The saved template: what the preview is made from. */
  template: AdminTemplate;
  /** Edits not saved yet: the preview would not show them. */
  unsaved: boolean;
  /** The sample details, kept by the provider across saves of this template. */
  values: TemplateValues;
  onValuesChange: (values: TemplateValues) => void;
}) {
  const fieldPrefix = `${useId().replace(/:/g, "")}-field-`;
  // Under `template_versioning` (unit 25): which version this preview is of.
  const versionState = useVersionState(template);
  const incomplete = template.problems.length > 0;
  const canMake = !(incomplete || unsaved);
  const key = `${template.id}:${template.version}`;

  const [form, setForm] = useState<AvailableTemplate | null>(null);
  const [formLoading, setFormLoading] = useState(true);
  const [formFailure, setFormFailure] = useState<Failure | null>(null);
  const [formAttempt, setFormAttempt] = useState(0);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [summary, setSummary] = useState<{
    items: { id: string; label: string }[];
    more: number;
  } | null>(null);
  const [summaryAttempt, setSummaryAttempt] = useState(0);
  const [making, setMaking] = useState(false);
  const [downloadFailure, setDownloadFailure] = useState<Failure | null>(null);

  const [doc, setDoc] = useState<PreviewBlocks | null>(null);
  const [docLoading, setDocLoading] = useState(false);
  const [docFailure, setDocFailure] = useState<Failure | null>(null);
  const [docUnavailable, setDocUnavailable] = useState(false);

  // What a request that was made earlier reads when it answers.
  const live = useRef({ key, form, values, canMake, code, id: template.id });
  live.current = { key, form, values, canMake, code, id: template.id };
  const versionRef = useRef(template.version);
  versionRef.current = template.version;

  const noticeRef = useRef<HTMLDivElement>(null);
  const summaryRef = useRef<HTMLDivElement>(null);
  const alive = useRef(true);
  useEffect(() => {
    alive.current = true;
    return () => {
      alive.current = false;
    };
  }, []);

  // The judges' form for the saved template. Opened on arriving, and again when the saved copy
  // changes (a save): the details kept from before are fit to it, and a form that answers after
  // the editor reopened, or after another request was made, is ignored.
  // biome-ignore lint/correctness/useExhaustiveDependencies: version and formAttempt are the triggers
  useEffect(() => {
    let current = true;
    setFormLoading(true);
    void (async () => {
      try {
        const loaded = await fetchTemplateForm(code, template.id);
        if (!current) return;
        setForm(loaded);
        setFormFailure(null);
        onValuesChange(detailsFittingForm(loaded, live.current.values));
      } catch (err) {
        if (current) setFormFailure(failureOf(err));
      } finally {
        if (current) setFormLoading(false);
      }
    })();
    return () => {
      current = false;
    };
  }, [code, template.id, template.version, formAttempt]);

  // The document: one request in flight, the latest details win. A change made while one is out
  // is asked for as soon as it answers, from what the form holds then.
  const inFlight = useRef(false);
  const again = useRef(false);
  const requestedKey = useRef<string | null>(null);
  const requestDocument = useCallback(async () => {
    if (inFlight.current) {
      again.current = true;
      return;
    }
    inFlight.current = true;
    try {
      do {
        again.current = false;
        const now = live.current;
        if (
          !(now.form && now.canMake) ||
          Object.keys(missingValues(now.form, now.values)).length > 0
        )
          break;
        requestedKey.current = now.key;
        setDocLoading(true);
        try {
          const made = await previewBlocks(now.code, now.id, {
            values: valuesToSend(now.form, now.values),
            version: versionRef.current,
          });
          // The editor reopened meanwhile (a save made another version): this is not its document.
          if (alive.current && live.current.key === now.key) {
            setDoc(made);
            setDocFailure(null);
            setDocUnavailable(false);
          }
        } catch (err) {
          if (alive.current && live.current.key === now.key) {
            const failure = failureOf(err);
            setDoc(null);
            if (failure.status === 404) {
              // An API from before the route: the download still works.
              setDocUnavailable(true);
              setDocFailure(null);
            } else {
              setDocFailure(failure);
              setDocUnavailable(false);
            }
          }
        }
      } while (again.current && alive.current);
    } finally {
      inFlight.current = false;
      if (alive.current) setDocLoading(false);
    }
  }, []);

  const missingCount = form
    ? Object.keys(missingValues(form, values)).length
    : 0;
  // biome-ignore lint/correctness/useExhaustiveDependencies: `values` is what changes while typing
  useEffect(() => {
    if (!form || !canMake || missingCount > 0) return;
    // The first document of a saved version is asked for at once; what follows a change waits
    // until the typing has stopped.
    const first = requestedKey.current !== key;
    const timer = setTimeout(
      () => void requestDocument(),
      first ? 0 : DOCUMENT_DEBOUNCE_MS
    );
    return () => clearTimeout(timer);
  }, [form, values, key, canMake, missingCount, requestDocument]);

  // The summary takes focus each time Download finds the required details missing.
  // biome-ignore lint/correctness/useExhaustiveDependencies: summaryAttempt is the trigger
  useEffect(() => {
    if (summary) summaryRef.current?.focus();
  }, [summary, summaryAttempt]);

  function refuse(text: string) {
    toast(text);
    noticeRef.current?.focus();
  }

  function change(next: TemplateValues) {
    onValuesChange(next);
    setErrors({});
    setSummary(null);
  }

  function fillWithSamples() {
    if (!form) {
      setFormAttempt((n) => n + 1);
      return;
    }
    change(sampleValues(form));
    toast("Filled with sample answers");
  }

  async function download() {
    setDownloadFailure(null);
    if (incomplete) return refuse(LINK_BOXES);
    if (unsaved) return refuse(SAVE_FIRST);
    if (!form) {
      // The form could not be opened: try again, which says why if it still cannot.
      setFormAttempt((n) => n + 1);
      return;
    }
    const missing = missingValues(form, values);
    setErrors(missing);
    const tags = Object.keys(missing);
    if (tags.length > 0) {
      setSummary({
        items: tags.slice(0, MISSING_SHOWN).map((tag) => {
          const index = form.fields.findIndex((f) => f.tag === tag);
          return {
            id: `${fieldPrefix}${index}`,
            label: form.fields[index]?.label ?? tag,
          };
        }),
        more: Math.max(tags.length - MISSING_SHOWN, 0),
      });
      setSummaryAttempt((n) => n + 1);
      return;
    }
    setSummary(null);
    setMaking(true);
    try {
      const file = await previewTemplate(code, template.id, {
        values: valuesToSend(form, values),
        version: template.version,
      });
      saveFile(file, previewFileName(template.name));
    } catch (err) {
      setDownloadFailure(failureOf(err));
    } finally {
      if (alive.current) setMaking(false);
    }
  }

  const labelOf = (tag: string | undefined) =>
    (tag === undefined
      ? undefined
      : (form?.sections?.find((s) => s.tag === tag)?.label ??
        template.fields.find((f) => f.tag === tag)?.label)) ?? "this section";

  const failure = formFailure ?? downloadFailure ?? docFailure;
  // An error summary or a failure on show: the tab title starts "Error: " (AC-X7).
  useStepError(summary !== null || failure !== null);
  const note = stageNote(template.stage);
  const waiting = canMake && missingCount > 0;

  return (
    <div className="space-y-4" data-slot="preview-step">
      {versionState ? (
        <h2 className="text-lg font-semibold" data-slot="preview-heading">
          {previewHeading(versionState.n)}
        </h2>
      ) : null}
      <div className="flex flex-wrap items-start justify-between gap-3">
        <p className="max-w-[620px] text-sm text-muted-foreground">
          Fill in the form as a judge would. The document on the right is what
          they’d get. Dictated sections show as placeholders.
          {note ? ` ${note}` : ""}
        </p>
        <div className="flex flex-wrap items-center gap-2">
          <Button
            type="button"
            variant="outline"
            size="sm"
            onClick={fillWithSamples}
          >
            <Wand2 aria-hidden />
            Fill with sample answers
          </Button>
          <Button
            type="button"
            size="sm"
            aria-disabled={making || undefined}
            onClick={() => {
              if (!making) void download();
            }}
          >
            {making ? (
              <Loader2 className="animate-spin" aria-hidden />
            ) : (
              <Download aria-hidden />
            )}
            Download preview (.docx)
          </Button>
        </div>
      </div>

      <p role="status" className="sr-only" data-slot="making-status">
        {making ? "Making the preview" : ""}
      </p>

      {incomplete ? (
        <Notice variant="amber" ref={noticeRef} tabIndex={-1}>
          Link every box to a field before previewing.{" "}
          <Link
            href={templateHref(template.id, "fields")}
            className="underline underline-offset-2"
          >
            Go to Fields
          </Link>
        </Notice>
      ) : unsaved ? (
        <Notice variant="amber" ref={noticeRef} tabIndex={-1}>
          Save your changes first. The preview uses the saved template.
        </Notice>
      ) : null}

      {summary ? (
        <div
          ref={summaryRef}
          role="alert"
          tabIndex={-1}
          data-slot="error-summary"
          className="rounded-[var(--bn-r,0.5rem)] border-[3px] border-[color:var(--bn-danger,hsl(var(--destructive)))] bg-[color:var(--bn-surface,hsl(var(--background)))] px-4 py-3.5 text-foreground"
        >
          <h2 className="mb-1.5 text-[15px] font-semibold">
            Fill in the required sample details first
          </h2>
          <ul className="m-0 list-disc pl-[18px]">
            {summary.items.map((item) => (
              <li key={item.id}>
                <a
                  href={`#${item.id}`}
                  onClick={(event) => {
                    if (focusField(item.id)) event.preventDefault();
                  }}
                  className="inline-block min-h-6 font-semibold text-[color:var(--bn-danger,hsl(var(--destructive)))] underline underline-offset-2"
                >
                  {item.label}
                </a>
              </li>
            ))}
            {summary.more > 0 ? <li>and {summary.more} more</li> : null}
          </ul>
        </div>
      ) : null}

      {failure ? (
        <div
          role="alert"
          className="rounded-md border border-destructive/50 bg-destructive/5 p-3 text-sm"
        >
          <p className="font-medium">The preview could not be made.</p>
          {failure.problems.length > 0 ? (
            <ul className="mt-1 list-disc pl-5">
              {failure.problems.map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ul>
          ) : (
            <p className="mt-1">{failure.message}</p>
          )}
        </div>
      ) : null}

      <div className="grid items-start gap-5 min-[1100px]:grid-cols-[minmax(0,1fr)_minmax(0,1.15fr)]">
        <section
          aria-labelledby={`${fieldPrefix}form`}
          className="space-y-3 rounded-lg border p-4"
        >
          <h2 id={`${fieldPrefix}form`} className="sr-only">
            What judges see
          </h2>
          <p className="text-xs font-semibold uppercase tracking-wide text-muted-foreground">
            What judges see in Details
          </p>
          {form ? (
            <TemplateForm
              headingLevel={3}
              templates={[form]}
              templateId={form.id}
              onTemplateChange={() => undefined}
              values={values}
              onValuesChange={change}
              errors={errors}
              onClear={() => change(clearedDetails(form))}
              fieldId={(index) => `${fieldPrefix}${index}`}
            />
          ) : formLoading ? (
            <p role="status" className="text-sm text-muted-foreground">
              Loading the form
            </p>
          ) : null}
        </section>

        <section aria-labelledby={`${fieldPrefix}doc`} className="space-y-2">
          <h2
            id={`${fieldPrefix}doc`}
            className="text-xs font-semibold uppercase tracking-wide text-muted-foreground"
          >
            The document they get
          </h2>
          <p role="status" className="min-h-5 text-sm text-muted-foreground">
            {docLoading ? "Updating the document" : ""}
          </p>
          {doc ? (
            <DocumentPreview
              blocks={doc.blocks}
              truncated={doc.truncated === true}
              labelOf={labelOf}
            />
          ) : docUnavailable ? (
            <p className="rounded-lg border p-4 text-sm">
              The document preview needs the latest version of the API. You can
              still download the preview.
            </p>
          ) : docFailure || docLoading ? null : (
            <p className="rounded-lg border p-4 text-sm text-muted-foreground">
              {waiting
                ? "Fill in the required sample details to see the document."
                : "The document shows here once the preview can be made."}
            </p>
          )}
          {waiting && doc ? (
            <p className="text-xs text-muted-foreground">
              The document updates once the required sample details are filled
              in.
            </p>
          ) : null}
          <p className="text-xs text-muted-foreground">
            This shows the layout. Download the preview for the exact Word
            document.
          </p>
        </section>
      </div>
    </div>
  );
}
