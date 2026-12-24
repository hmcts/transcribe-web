"use client";

import {
  ArrowDown,
  ArrowUp,
  Copy,
  Loader2,
  Save,
  Trash2,
  Upload,
} from "lucide-react";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { SettingHistory } from "@/components/admin/setting-history";
import { SignOffFields } from "@/components/admin/sign-off";
import { TemplatePreview } from "@/components/admin/template-preview";
import {
  TemplateVersionNotice,
  WaitingVersionLine,
} from "@/components/admin/template-version-notice";
import {
  FieldConfiguration,
  HideTitle,
  type Question,
} from "@/components/admin/templates/field-configuration";
import { SharedTemplatePicker } from "@/components/admin/templates/shared-template-picker";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import { Badge } from "@/components/ui/badge";
import { Button, buttonVariants } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import {
  Select,
  SelectContent,
  SelectGroup,
  SelectItem,
  SelectLabel,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import {
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { useJurisdictionSwitchGuard } from "@/hooks/use-jurisdiction-switch-guard";
import { useLeaveGuard } from "@/hooks/use-leave-guard";
import { fetchTemplateHistory, restoreTemplate } from "@/lib/history-api";
import {
  NO_SIGN_OFF,
  SIGN_OFF_MISSING,
  type SignOffDraft,
  signedOffText,
  signOffToSend,
} from "@/lib/sign-off";
import {
  answersOf,
  fieldToSave,
  message,
  NEW_RULE,
  startedFromText,
  statusOf,
} from "@/lib/template-editing";
import {
  versionInProgress,
  versionRestoredToast,
  versionSavedToast,
  versionUploadedToast,
} from "@/lib/template-versioning";
import {
  type AdminTemplate,
  ANSWER_TYPES,
  deleteTemplate,
  FIELD_TYPE_GROUPS,
  fetchContentLists,
  fetchTemplates,
  isAsked,
  ownValue,
  type SharedTemplate,
  saveTemplate,
  startFromSharedTemplate,
  TEMPLATE_STAGES,
  type TemplateContentList,
  type TemplateField,
  type TemplateFieldType,
  TemplateRefusedError,
  type TemplateStage,
  type TemplateValues,
  uploadTemplate,
} from "@/lib/templates-api";
import { toast } from "@/lib/toast";

/**
 * A jurisdiction's Word templates (DIAAT-344). Uploading one lists its fill-in boxes as
 * fields; the admin sets each field's label, type, whether it is required and its
 * options, and their order, but cannot add one. A template is saved only with every
 * box linked, and only then can it leave draft. Before that (DIAAT-346) the admin
 * previews it with sample details. DIAAT-347: it goes to the jurisdiction's test group
 * first, then to all its judges with the service lead's sign-off.
 *
 * DIAAT-336: a template can be shared as a base, and an admin of any jurisdiction can
 * start one of their own from a copy of it, then change it as their jurisdiction needs.
 * The copy is theirs: later changes to the shared one do not change it.
 *
 * A Choose one or Choose several question can offer the items of one of the
 * jurisdiction's content lists, which its Legal Text Manager keeps in Document Content
 * with no release; a From a list box prints a part of the items chosen.
 */

const DOCX_ACCEPT =
  ".docx,application/vnd.openxmlformats-officedocument.wordprocessingml.document";

/** A change under way, or edits not saved: what the open field list reports to the list. */
interface EditorState {
  busy: boolean;
  unsaved: boolean;
}

const IDLE: EditorState = { busy: false, unsaved: false };

const byName = (a: AdminTemplate, b: AdminTemplate) =>
  a.name.localeCompare(b.name);

export function TemplatesEditor({
  code,
  jurisdictionName,
}: {
  code: string;
  /** The jurisdiction's name, for the delete confirmation (DIAAT-528); its code if absent. */
  jurisdictionName?: string;
}) {
  const [templates, setTemplates] = useState<AdminTemplate[]>([]);
  const [selected, setSelected] = useState<string | null>(null);
  const [editor, setEditor] = useState<EditorState>(IDLE);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [uploading, setUploading] = useState(false);
  // DIAAT-336: choosing a shared template to start from, and starting from it.
  const [picking, setPicking] = useState(false);
  const [starting, setStarting] = useState(false);
  // Loads the shared templates again: after a failed start, the list may be stale.
  const [pickerKey, setPickerKey] = useState(0);
  const pickerId = useId();
  // Going back to an earlier version (DIAAT-348): the field list then reopens from the
  // API's copy, so nothing in it can be edited meanwhile.
  const [restoring, setRestoring] = useState(false);
  // Each template's sample details for its preview, by id: kept while its field list
  // reopens after a save, so a fix can be previewed again with the same details.
  const [samples, setSamples] = useState<Record<string, TemplateValues>>({});
  // The jurisdiction's content lists, for questions to choose from and boxes to print.
  const [lists, setLists] = useState<TemplateContentList[]>([]);
  const [listsReady, setListsReady] = useState(false);
  useJurisdictionSwitchGuard({
    busy: uploading || restoring || starting,
    unsaved: false,
  });
  const fileInput = useRef<HTMLInputElement>(null);
  const busy = uploading || restoring || starting || editor.busy;

  const load = useCallback(async () => {
    try {
      setTemplates(await fetchTemplates(code));
      setLoadError(null);
    } catch (err) {
      // An API from before DIAAT-344 has no templates route.
      setLoadError(
        err instanceof TemplateRefusedError && err.status === 404
          ? "Templates need the latest version of the API."
          : message(err)
      );
    } finally {
      setLoading(false);
    }
  }, [code]);

  useEffect(() => {
    void load();
  }, [load]);

  useEffect(() => {
    let cancelled = false;
    fetchContentLists(code).then(
      (found) => {
        if (cancelled) return;
        setLists(found);
        setListsReady(true);
      },
      (err) => {
        if (!cancelled)
          toast.error(`The content lists could not be loaded: ${message(err)}`);
      }
    );
    return () => {
      cancelled = true;
    };
  }, [code]);

  /** A template saved, given a new file or added: from the API's answer, not a
   * reload (which could fail and leave a stale version in the editor). */
  const applySaved = useCallback((saved: AdminTemplate) => {
    setTemplates((all) =>
      [...all.filter((t) => t.id !== saved.id), saved].sort(byName)
    );
    setSelected(saved.id);
  }, []);

  /** Leave the open field list: at once if nothing would be lost, else if the
   * admin agrees to discard their edits. */
  function mayLeaveEditor(): boolean {
    if (!editor.unsaved) return true;
    const name =
      templates.find((t) => t.id === selected)?.name ?? "this template";
    return window.confirm(`Discard your unsaved changes to ${name}?`);
  }

  function choose(id: string) {
    if (id === selected || !mayLeaveEditor()) return;
    setSelected(id);
  }

  async function upload(file: File) {
    setUploading(true);
    try {
      const added = await uploadTemplate(code, file);
      toast.success(
        `Uploaded ${added.name}: check its fields, then make it available to judges.`
      );
      applySaved(added);
    } catch (err) {
      toast.error(message(err));
    } finally {
      setUploading(false);
      if (fileInput.current) fileInput.current.value = "";
    }
  }

  async function startFrom(shared: SharedTemplate) {
    if (!mayLeaveEditor()) return;
    setStarting(true);
    try {
      const added = await startFromSharedTemplate(code, shared.id);
      toast.success(
        `Started ${added.name} from a copy of ${shared.name} (${shared.jurisdiction_name}): change it as ${code} needs, then make it available to judges.`
      );
      setPicking(false);
      applySaved(added);
    } catch (err) {
      toast.error(message(err));
      setPickerKey((key) => key + 1);
    } finally {
      setStarting(false);
    }
  }

  const current = templates.find((t) => t.id === selected) ?? null;

  return (
    <section
      className="space-y-4 rounded-md border p-4"
      aria-labelledby="jurisdiction-templates"
    >
      <div className="flex items-center justify-between gap-2">
        <h3 id="jurisdiction-templates" className="text-lg font-semibold">
          Templates of {code}
        </h3>
        <div className="flex flex-wrap justify-end gap-2">
          <Button
            size="sm"
            variant="outline"
            disabled={loading || busy}
            aria-expanded={picking}
            aria-controls={pickerId}
            onClick={() => setPicking((open) => !open)}
          >
            <Copy className="mr-1 h-4 w-4" aria-hidden />
            Start from a shared template
          </Button>
          <input
            ref={fileInput}
            id="template-upload"
            type="file"
            accept={DOCX_ACCEPT}
            aria-label="Word template to upload"
            hidden
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void upload(file);
            }}
          />
          <Button
            size="sm"
            // Not before the list has loaded: its answer would replace the upload's.
            disabled={loading || busy}
            onClick={() => {
              if (mayLeaveEditor()) fileInput.current?.click();
            }}
          >
            {uploading ? (
              <Loader2 className="mr-1 h-4 w-4 animate-spin" aria-hidden />
            ) : (
              <Upload className="mr-1 h-4 w-4" aria-hidden />
            )}
            Upload a Word template
          </Button>
        </div>
      </div>
      <p className="text-sm text-muted-foreground">
        A Word document (.docx) whose fill-in boxes are content controls. Each
        box becomes a field judges fill on the Hearing Details form.
      </p>
      {picking && (
        <SharedTemplatePicker
          key={pickerKey}
          id={pickerId}
          code={code}
          starting={starting}
          disabled={busy}
          onStart={(shared) => void startFrom(shared)}
          onClose={() => setPicking(false)}
        />
      )}

      {loading ? (
        <p role="status" className="text-sm text-muted-foreground">
          Loading templates
        </p>
      ) : loadError ? (
        <p className="text-sm text-destructive">{loadError}</p>
      ) : templates.length === 0 ? (
        <p className="text-sm text-muted-foreground">No templates yet.</p>
      ) : (
        <Table>
          <TableCaption className="sr-only">Templates</TableCaption>
          <TableHeader>
            <TableRow>
              <TableHead>Template</TableHead>
              <TableHead>File</TableHead>
              <TableHead>Status</TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {templates.map((t) => (
              <TableRow
                key={t.id}
                className={t.id === selected ? "bg-muted/60" : undefined}
              >
                <TableCell className="font-medium">
                  <button
                    type="button"
                    aria-current={t.id === selected ? "true" : undefined}
                    className="underline-offset-2 hover:underline disabled:no-underline disabled:opacity-60"
                    disabled={busy}
                    onClick={() => choose(t.id)}
                  >
                    {t.name}
                  </button>
                  {t.service && (
                    <span className="block text-xs text-muted-foreground">
                      {t.service}
                    </span>
                  )}
                </TableCell>
                <TableCell className="text-sm">{t.file_name}</TableCell>
                <TableCell>
                  <Badge
                    variant={
                      t.stage === "live" && t.problems.length === 0
                        ? "default"
                        : "secondary"
                    }
                  >
                    {statusOf(t)}
                  </Badge>
                  <WaitingVersionLine template={t} />
                </TableCell>
              </TableRow>
            ))}
          </TableBody>
        </Table>
      )}

      {current && (
        <TemplateFieldsEditor
          key={`${current.id}:${current.version}`}
          code={code}
          jurisdictionName={jurisdictionName || code}
          template={current}
          lists={lists}
          listsReady={listsReady}
          locked={uploading || restoring || starting}
          onStateChange={setEditor}
          onSaved={applySaved}
          onDeleted={(id) => {
            setTemplates((all) => all.filter((t) => t.id !== id));
            setSamples(({ [id]: _, ...rest }) => rest);
            setSelected(null);
          }}
          samples={ownValue(samples, current.id) ?? {}}
          onSamplesChange={(values) =>
            setSamples((all) => ({ ...all, [current.id]: values }))
          }
        />
      )}
      {current && (
        // Outside the field list, which reopens after each save: it stays open, and
        // loads again for the new version (DIAAT-348).
        <SettingHistory
          key={current.id}
          id={`template-history-${current.id}`}
          load={() => fetchTemplateHistory(code, current.id)}
          version={current.version}
          locked={busy}
          unsaved={editor.unsaved}
          onRestore={async (number) => {
            setRestoring(true);
            try {
              const restored = await restoreTemplate(
                code,
                current.id,
                number,
                current.version
              );
              toast.success(
                versionRestoredToast(restored, number) ??
                  `${restored.name} is back to version ${number}.`
              );
              applySaved(restored);
            } finally {
              setRestoring(false);
            }
          }}
        />
      )}
    </section>
  );
}

function TemplateFieldsEditor({
  code,
  template,
  jurisdictionName,
  lists,
  listsReady,
  locked,
  onStateChange,
  onSaved,
  onDeleted,
  samples,
  onSamplesChange,
}: {
  code: string;
  template: AdminTemplate;
  jurisdictionName: string;
  lists: TemplateContentList[];
  /** Whether the lists have loaded: until then a list a field names is not missing. */
  listsReady: boolean;
  /** Another template is being uploaded or started from a shared one (it opens when
   * done), or this one is going back to an earlier version (it reopens): nothing here
   * can be changed meanwhile. */
  locked: boolean;
  /** Busy or unsaved: the list stops other changes while busy, and asks before
   * dropping unsaved edits. */
  onStateChange: (state: EditorState) => void;
  /** The API's copy after a save or a new file: the editor reopens from it. */
  onSaved: (saved: AdminTemplate) => void;
  onDeleted: (id: string) => void;
  /** The sample details of its preview (DIAAT-346). */
  samples: TemplateValues;
  onSamplesChange: (values: TemplateValues) => void;
}) {
  const [name, setName] = useState(template.name);
  const [service, setService] = useState(template.service ?? "");
  const [stage, setStage] = useState<TemplateStage>(template.stage);
  // Absent from an API from before DIAAT-336: not offered then.
  const canShare = template.shared_as_base !== undefined;
  const [shared, setShared] = useState(template.shared_as_base ?? false);
  const [signOff, setSignOff] = useState<SignOffDraft>(NO_SIGN_OFF);
  const [signOffError, setSignOffError] = useState<string | null>(null);
  const ids = useId();
  // Going live, not saving one already live: the service lead's sign-off (DIAAT-347).
  const needsSignOff = stage === "live" && template.stage !== "live";
  const [fields, setFields] = useState<TemplateField[]>(template.fields);
  // Each list's options as typed, one per line, by tag.
  const [optionText, setOptionText] = useState<Record<string, string>>(() =>
    Object.fromEntries(
      template.fields.map((f) => [f.tag, f.options.join("\n")])
    )
  );
  const [refused, setRefused] = useState<string[] | null>(null);
  const [busy, setBusy] = useState(false);
  const [confirmDelete, setConfirmDelete] = useState(false);
  const fileInput = useRef<HTMLInputElement>(null);

  const linked = new Set(fields.map((f) => f.tag));
  // DIAAT-412: the questions whose answers written text can print.
  const answerable = fields.flatMap((f) =>
    isAsked(f.type) ? [{ tag: f.tag, label: f.label || f.tag }] : []
  );
  // DIAAT-411: the questions written text can depend on, with their answers.
  const questionsFor = (tag: string): Question[] =>
    fields.flatMap((o) =>
      o.tag !== tag && ANSWER_TYPES.includes(o.type)
        ? [
            {
              tag: o.tag,
              label: o.label || o.tag,
              answers: answersOf(o, lists, ownValue(optionText, o.tag) ?? ""),
            },
          ]
        : []
    );
  const unlinked = template.boxes.filter((b) => !linked.has(b.key));
  const form = JSON.stringify({
    name,
    service,
    stage,
    shared,
    fields,
    optionText,
  });
  const [savedForm] = useState(form);
  const unsaved = form !== savedForm;
  useJurisdictionSwitchGuard({ busy, unsaved });
  // Leaving the admin area (a link, Back, closing the tab) would drop the edits.
  useLeaveGuard(
    unsaved || busy,
    `Leave this page? Your unsaved changes to ${template.name} will be lost.`,
    { beforeUnload: true }
  );
  useEffect(() => {
    onStateChange({ busy, unsaved });
  }, [busy, unsaved, onStateChange]);
  // Closed (another template, or deleted): nothing of it is busy or unsaved.
  useEffect(() => () => onStateChange(IDLE), [onStateChange]);

  function update(tag: string, change: Partial<TemplateField>) {
    setFields((all) =>
      all.map((f) => (f.tag === tag ? { ...f, ...change } : f))
    );
  }

  function move(index: number, by: -1 | 1) {
    setFields((all) => {
      const next = [...all];
      const [field] = next.splice(index, 1);
      next.splice(index + by, 0, field);
      return next;
    });
  }

  function linkBox(key: string) {
    const box = template.boxes.find((b) => b.key === key);
    if (!box) return;
    const type: TemplateFieldType =
      box.kind === "dropdown"
        ? "dropdown"
        : box.kind === "date"
          ? "date"
          : "text";
    setFields((all) => [
      ...all,
      {
        tag: box.key,
        label: box.label,
        type,
        required: true,
        options: box.options,
      },
    ]);
    setOptionText((all) => ({ ...all, [box.key]: box.options.join("\n") }));
  }

  async function save() {
    const sign_off = needsSignOff ? signOffToSend(signOff) : undefined;
    if (sign_off === null) {
      setSignOffError(SIGN_OFF_MISSING);
      return;
    }
    setSignOffError(null);
    setBusy(true);
    try {
      const saved = await saveTemplate(code, template.id, {
        name,
        service: service.trim() || null,
        stage,
        sign_off,
        ...(canShare && { shared_as_base: shared }),
        version: template.version,
        fields: fields.map((f) => fieldToSave(f, optionText, fields)),
      });
      setRefused(null);
      // With a version in progress the save went there, not to judges.
      toast.success(
        versionSavedToast(template, saved) ?? `Saved ${saved.name}`
      );
      onSaved(saved);
    } catch (err) {
      if (err instanceof TemplateRefusedError && err.problems.length > 0) {
        setRefused(err.problems);
        toast.error("The template cannot be saved yet: see what is missing.");
      } else {
        toast.error(message(err));
      }
    } finally {
      setBusy(false);
    }
  }

  // Unsaved edits: the button asked before the file was chosen.
  async function replaceFile(file: File) {
    setBusy(true);
    try {
      const replaced = await uploadTemplate(code, file, {
        id: template.id,
        version: template.version,
      });
      toast.success(
        versionUploadedToast(replaced, file.name) ??
          (replaced.problems.length > 0
            ? `Uploaded ${file.name}. Link its new boxes before judges can use it again.`
            : `Uploaded ${file.name}`)
      );
      onSaved(replaced);
    } catch (err) {
      toast.error(message(err));
    } finally {
      setBusy(false);
      if (fileInput.current) fileInput.current.value = "";
    }
  }

  async function remove() {
    setBusy(true);
    try {
      await deleteTemplate(code, template.id);
      toast.success(`Deleted ${template.name}`);
      onDeleted(template.id);
    } catch (err) {
      toast.error(message(err));
      setBusy(false);
    }
  }

  const problems = refused ?? template.problems;
  const waiting = versionInProgress(template);

  return (
    <section
      className="space-y-4 rounded-md border p-4"
      aria-labelledby="template-fields-heading"
    >
      <h4 id="template-fields-heading" className="font-semibold">
        Fields of {template.name}
      </h4>
      {template.started_from && (
        <p className="text-sm text-muted-foreground">
          {startedFromText(template.started_from)}
        </p>
      )}
      {waiting && (
        <TemplateVersionNotice
          code={code}
          template={template}
          state={waiting}
          unsaved={unsaved}
          disabled={busy || locked}
          onBusy={setBusy}
          onDiscarded={onSaved}
        />
      )}
      {/* Nothing can be edited while a save, a new file or a delete is under way
          (the editor then reopens from the server's copy, which would drop it), or
          while another template is uploaded (it opens instead). */}
      <fieldset
        disabled={busy || locked}
        aria-busy={busy || locked}
        className="m-0 min-w-0 space-y-4 border-0 p-0"
      >
        <div className="grid gap-4 sm:grid-cols-2">
          <div className="space-y-1">
            <Label htmlFor="template-name">Name judges choose it by</Label>
            <Input
              id="template-name"
              value={name}
              maxLength={200}
              onChange={(e) => setName(e.target.value)}
            />
          </div>
          <div className="space-y-1">
            <Label htmlFor="template-service">Service (where it applies)</Label>
            <Input
              id="template-service"
              value={service}
              maxLength={200}
              onChange={(e) => setService(e.target.value)}
            />
          </div>
        </div>
        <div className="space-y-1">
          <Label htmlFor={`${ids}-stage`}>Who can choose it</Label>
          <Select
            value={stage}
            onValueChange={(v) => {
              setStage(v as TemplateStage);
              setSignOffError(null);
            }}
          >
            <SelectTrigger
              id={`${ids}-stage`}
              aria-describedby={`${ids}-stage-hint`}
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {TEMPLATE_STAGES.map((s) => (
                <SelectItem key={s.value} value={s.value}>
                  {s.label}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          <p id={`${ids}-stage-hint`} className="text-xs text-muted-foreground">
            {template.stage === "live" && template.sign_off
              ? `${signedOffText(template.sign_off)}.`
              : "Test: its test group (choose who is in it in Users) and its administrators."}
          </p>
        </div>
        {canShare && (
          <div className="space-y-1">
            <div className="flex items-center gap-2">
              <Checkbox
                id={`${ids}-shared`}
                checked={shared}
                aria-describedby={`${ids}-shared-hint`}
                onCheckedChange={(value) => setShared(value === true)}
              />
              <Label htmlFor={`${ids}-shared`}>
                Share as a base template for other jurisdictions
              </Label>
            </div>
            <p
              id={`${ids}-shared-hint`}
              className="text-xs text-muted-foreground"
            >
              Administrators of any jurisdiction can start a template of their
              own from a copy of it. Changes saved here later do not change
              their copies.
            </p>
          </div>
        )}
        {needsSignOff && (
          <SignOffFields
            id={`${ids}-sign-off`}
            value={signOff}
            onChange={(value) => {
              setSignOff(value);
              setSignOffError(null);
            }}
            error={signOffError}
          />
        )}

        {problems.length > 0 && (
          <div
            role="region"
            aria-labelledby="template-problems"
            className="rounded-md border border-amber-300 bg-amber-50 p-3 text-sm dark:border-amber-700 dark:bg-amber-950"
          >
            <p id="template-problems" className="font-medium">
              Before it can be saved:
            </p>
            <ul className="mt-1 list-disc pl-5">
              {problems.map((p) => (
                <li key={p}>{p}</li>
              ))}
            </ul>
          </div>
        )}

        <Table>
          <TableCaption className="sr-only">Template fields</TableCaption>
          <TableHeader>
            <TableRow>
              <TableHead>Field label</TableHead>
              <TableHead>Field type</TableHead>
              <TableHead>Required</TableHead>
              <TableHead>Configuration</TableHead>
              <TableHead className="w-24">
                <span className="sr-only">Order</span>
              </TableHead>
            </TableRow>
          </TableHeader>
          <TableBody>
            {fields.map((f, index) => {
              const box = template.boxes.find((b) => b.key === f.tag);
              const asked = isAsked(f.type);
              return (
                <TableRow key={f.tag}>
                  <TableCell className="align-top">
                    <Input
                      aria-label={`Label of box ${f.tag}`}
                      value={f.label}
                      maxLength={200}
                      onChange={(e) => update(f.tag, { label: e.target.value })}
                    />
                    <span className="mt-1 block text-xs text-muted-foreground">
                      Box {f.tag}
                      {box && box.count > 1 ? `, ${box.count} places` : ""}
                    </span>
                    {asked && (
                      <HideTitle
                        name={f.label || f.tag}
                        hidden={f.hide_label === true}
                        onHidden={(hidden) =>
                          update(f.tag, { hide_label: hidden || undefined })
                        }
                      />
                    )}
                  </TableCell>
                  <TableCell className="align-top">
                    <Select
                      value={f.type}
                      onValueChange={(v) =>
                        update(f.tag, {
                          type: v as TemplateFieldType,
                          // Written text starts with a paragraph to write.
                          ...(v === "written" &&
                            !f.rules?.length && { rules: [NEW_RULE] }),
                        })
                      }
                    >
                      <SelectTrigger aria-label={`Type of ${f.label || f.tag}`}>
                        <SelectValue />
                      </SelectTrigger>
                      <SelectContent>
                        {FIELD_TYPE_GROUPS.map((group) => (
                          <SelectGroup key={group.label}>
                            <SelectLabel>{group.label}</SelectLabel>
                            {group.types.map((t) => (
                              <SelectItem key={t.value} value={t.value}>
                                {t.label}
                              </SelectItem>
                            ))}
                          </SelectGroup>
                        ))}
                      </SelectContent>
                    </Select>
                  </TableCell>
                  <TableCell className="align-top">
                    {asked ? (
                      <Select
                        value={f.required ? "required" : "optional"}
                        onValueChange={(v) =>
                          update(f.tag, { required: v === "required" })
                        }
                      >
                        <SelectTrigger
                          aria-label={`Is ${f.label || f.tag} required`}
                        >
                          <SelectValue />
                        </SelectTrigger>
                        <SelectContent>
                          <SelectItem value="required">Required</SelectItem>
                          <SelectItem value="optional">Optional</SelectItem>
                        </SelectContent>
                      </Select>
                    ) : (
                      <span className="text-sm text-muted-foreground">
                        Not asked
                      </span>
                    )}
                  </TableCell>
                  <TableCell className="align-top">
                    <FieldConfiguration
                      field={f}
                      fields={fields}
                      lists={lists}
                      listsReady={listsReady}
                      options={ownValue(optionText, f.tag) ?? ""}
                      onOptions={(text) =>
                        setOptionText((all) => ({ ...all, [f.tag]: text }))
                      }
                      onChange={(change) => update(f.tag, change)}
                      questions={questionsFor(f.tag)}
                      answerable={answerable}
                    />
                  </TableCell>
                  <TableCell className="align-top">
                    <div className="flex gap-1">
                      <Button
                        variant="ghost"
                        size="icon"
                        disabled={index === 0}
                        aria-label={`Move ${f.label || f.tag} up`}
                        onClick={() => move(index, -1)}
                      >
                        <ArrowUp className="h-4 w-4" aria-hidden />
                      </Button>
                      <Button
                        variant="ghost"
                        size="icon"
                        disabled={index === fields.length - 1}
                        aria-label={`Move ${f.label || f.tag} down`}
                        onClick={() => move(index, 1)}
                      >
                        <ArrowDown className="h-4 w-4" aria-hidden />
                      </Button>
                    </div>
                  </TableCell>
                </TableRow>
              );
            })}
          </TableBody>
        </Table>

        {unlinked.length > 0 && (
          <div className="space-y-2">
            <p className="text-sm font-medium">Boxes with no field yet</p>
            <ul className="space-y-1">
              {unlinked.map((b) => (
                <li key={b.key} className="flex items-center gap-2 text-sm">
                  <span>
                    {b.label} (box {b.key})
                  </span>
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => linkBox(b.key)}
                  >
                    Link a field
                  </Button>
                </li>
              ))}
            </ul>
          </div>
        )}

        <div className="flex flex-wrap items-center gap-2">
          <Button onClick={() => void save()} disabled={busy}>
            <Save className="mr-1 h-4 w-4" aria-hidden />
            Save
          </Button>
          <input
            ref={fileInput}
            id={`template-replace-${template.id}`}
            type="file"
            accept={DOCX_ACCEPT}
            aria-label="New file for this template"
            hidden
            onChange={(e) => {
              const file = e.target.files?.[0];
              if (file) void replaceFile(file);
            }}
          />
          <Button
            variant="outline"
            disabled={busy}
            onClick={() => {
              // The new file reopens the editor from the server: edits not saved
              // would be dropped.
              if (
                unsaved &&
                !window.confirm(
                  `Uploading a new file discards your unsaved changes to ${template.name}. Continue?`
                )
              )
                return;
              fileInput.current?.click();
            }}
          >
            <Upload className="mr-1 h-4 w-4" aria-hidden />
            Upload a new file
          </Button>
          <DeleteTemplateDialog
            disabled={busy}
            open={confirmDelete}
            onOpenChange={setConfirmDelete}
            name={template.name}
            jurisdictionName={jurisdictionName}
            savedStage={template.stage}
            chosenStage={stage}
            onConfirm={() => {
              setConfirmDelete(false);
              void remove();
            }}
          />
        </div>
      </fieldset>

      <TemplatePreview
        code={code}
        template={template}
        unsaved={unsaved}
        locked={busy || locked}
        values={samples}
        onValuesChange={onSamplesChange}
      />
    </section>
  );
}

/**
 * DIAAT-528: deleting a template. Only a draft can be deleted (as saved: the API checks
 * the same): one judges can choose, live or in test, is told it must be moved to draft
 * first. A draft is deleted only once the admin confirms, told which template and which
 * jurisdiction.
 */
function DeleteTemplateDialog({
  disabled,
  open,
  onOpenChange,
  name,
  jurisdictionName,
  savedStage,
  chosenStage,
  onConfirm,
}: {
  /** A save, a new file or a delete is under way. */
  disabled: boolean;
  open: boolean;
  onOpenChange: (open: boolean) => void;
  name: string;
  jurisdictionName: string;
  /** Its stage as saved: what decides whether it can be deleted. */
  savedStage: TemplateStage;
  /** The stage chosen in the editor, perhaps not saved yet. */
  chosenStage: TemplateStage;
  onConfirm: () => void;
}) {
  const deletable = savedStage === "draft";
  return (
    <AlertDialog open={open} onOpenChange={onOpenChange}>
      {/* Its trigger: closing the dialog (Cancel, OK, Escape) returns focus to it. */}
      <AlertDialogTrigger asChild>
        <Button variant="ghost" disabled={disabled}>
          <Trash2 className="mr-1 h-4 w-4" aria-hidden />
          Delete template
        </Button>
      </AlertDialogTrigger>
      <AlertDialogContent>
        {deletable ? (
          <>
            <AlertDialogHeader>
              <AlertDialogTitle>
                Permanently delete this template?
              </AlertDialogTitle>
              <AlertDialogDescription>
                You&rsquo;re about to permanently delete &lsquo;{name}&rsquo;
                from the {jurisdictionName} jurisdiction. Are you sure you want
                to continue?
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancel</AlertDialogCancel>
              <AlertDialogAction
                className={buttonVariants({ variant: "destructive" })}
                onClick={onConfirm}
              >
                Permanently Delete
              </AlertDialogAction>
            </AlertDialogFooter>
          </>
        ) : (
          <>
            <AlertDialogHeader>
              <AlertDialogTitle>
                This template cannot be deleted
              </AlertDialogTitle>
              <AlertDialogDescription>
                {savedStage === "live"
                  ? "This template is currently live and cannot be deleted."
                  : "This template is in test, so its test group can choose it, and cannot be deleted."}{" "}
                {chosenStage === "draft"
                  ? "You have changed its status to Draft: save it, then delete it."
                  : "Please change its status to Draft before attempting to delete it."}
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>OK</AlertDialogCancel>
            </AlertDialogFooter>
          </>
        )}
      </AlertDialogContent>
    </AlertDialog>
  );
}
