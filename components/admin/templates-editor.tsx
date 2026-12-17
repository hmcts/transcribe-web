"use client";

import {
  ArrowDown,
  ArrowUp,
  Copy,
  Loader2,
  Plus,
  Save,
  Trash2,
  Upload,
} from "lucide-react";
import { useCallback, useEffect, useId, useRef, useState } from "react";
import { toast } from "sonner";
import { SettingHistory } from "@/components/admin/setting-history";
import { SignOffFields } from "@/components/admin/sign-off";
import { TemplatePreview } from "@/components/admin/template-preview";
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
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
} from "@/components/ui/table";
import { Textarea } from "@/components/ui/textarea";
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
import { BUILT_IN_PREFIX, BUILT_IN_VALUES } from "@/lib/template-values";
import {
  type AdminTemplate,
  ANSWER_TYPES,
  type AnswerRule,
  deleteTemplate,
  FIELD_TYPE_GROUPS,
  fetchContentLists,
  fetchSharedTemplates,
  fetchTemplates,
  isAsked,
  LIST_TYPES,
  MAX_OPTION_LENGTH,
  ownValue,
  PRINT_AS,
  type PrintAs,
  partKind,
  type SharedTemplate,
  type StartedFrom,
  saveTemplate,
  startFromSharedTemplate,
  TEMPLATE_STAGES,
  type TemplateContentList,
  type TemplateField,
  type TemplateFieldType,
  TemplateRefusedError,
  type TemplateStage,
  type TemplateValues,
  TITLE_PART,
  uploadTemplate,
} from "@/lib/templates-api";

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

const message = (error: unknown) =>
  error instanceof Error ? error.message : "Something went wrong";

function statusOf(template: AdminTemplate): string {
  if (template.problems.length > 0) return "Incomplete";
  return { draft: "Draft", test: "Test group", live: "Live" }[template.stage];
}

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
              toast.success(`${restored.name} is back to version ${number}.`);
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
        fields: fields.map((f) => fieldToSave(f, optionText)),
      });
      setRefused(null);
      toast.success(`Saved ${saved.name}`);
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
        replaced.problems.length > 0
          ? `Uploaded ${file.name}. Link its new boxes before judges can use it again.`
          : `Uploaded ${file.name}`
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

function startedFromText(from: StartedFrom): string {
  const at = new Date(from.copied_at);
  const on = Number.isNaN(at.getTime())
    ? ""
    : ` on ${at.toLocaleDateString("en-GB", { day: "numeric", month: "long", year: "numeric" })}`;
  return `Started from a copy of ${from.name} (${from.jurisdiction_name})${on}. Changes to that template do not change this one.`;
}

/** The templates shared as a base, to start one from (DIAAT-336). */
function SharedTemplatePicker({
  id,
  code,
  starting,
  disabled,
  onStart,
  onClose,
}: {
  id: string;
  code: string;
  starting: boolean;
  disabled: boolean;
  onStart: (shared: SharedTemplate) => void;
  onClose: () => void;
}) {
  const [shared, setShared] = useState<SharedTemplate[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [chosen, setChosen] = useState("");
  const ids = useId();

  useEffect(() => {
    let cancelled = false;
    fetchSharedTemplates(code).then(
      (list) => {
        if (cancelled) return;
        setShared(list);
        setChosen(list[0]?.id ?? "");
      },
      (err) => {
        if (!cancelled) setError(message(err));
      }
    );
    return () => {
      cancelled = true;
    };
  }, [code]);

  const choice = shared?.find((t) => t.id === chosen) ?? null;

  return (
    <div
      id={id}
      role="region"
      aria-labelledby={`${ids}-heading`}
      className="space-y-3 rounded-md border bg-muted/30 p-3"
    >
      <p id={`${ids}-heading`} className="text-sm font-medium">
        Start from a shared template
      </p>
      <p className="text-sm text-muted-foreground">
        A copy of its file and fields becomes a draft template of {code}, for
        you to change as {code} needs. Later changes to the shared template do
        not change your copy.
      </p>
      {error ? (
        <p role="alert" className="text-sm text-destructive">
          {error}
        </p>
      ) : shared === null ? (
        <p role="status" className="text-sm text-muted-foreground">
          Loading shared templates
        </p>
      ) : shared.length === 0 ? (
        <p className="text-sm text-muted-foreground">
          No jurisdiction shares a template yet.
        </p>
      ) : (
        <div className="space-y-1">
          <Label htmlFor={`${ids}-choice`}>Shared template</Label>
          <Select value={chosen} onValueChange={setChosen}>
            <SelectTrigger id={`${ids}-choice`}>
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {shared.map((t) => (
                <SelectItem key={t.id} value={t.id}>
                  {t.name} ({t.jurisdiction_name}), {t.field_count}{" "}
                  {t.field_count === 1 ? "field" : "fields"}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      )}
      <div className="flex flex-wrap gap-2">
        <Button
          size="sm"
          disabled={disabled || choice === null}
          onClick={() => {
            if (choice) onStart(choice);
          }}
        >
          {starting && (
            <Loader2 className="mr-1 h-4 w-4 animate-spin" aria-hidden />
          )}
          Start from it
        </Button>
        <Button size="sm" variant="ghost" disabled={starting} onClick={onClose}>
          Cancel
        </Button>
      </div>
    </div>
  );
}

/** A question written text can depend on (DIAAT-411), and its answers as saved. */
interface Question {
  tag: string;
  label: string;
  answers: { value: string; label: string }[];
}

const YES_NO_ANSWERS = [
  { value: "yes", label: "Yes" },
  { value: "no", label: "No" },
];

const NEW_RULE: AnswerRule = { field: "", answer: "", text: "" };
// The API's limit on a paragraph's text.
const RULE_TEXT_LIMIT = 10000;
// Select values for no choice: Radix gives "" no item.
const TYPED = "typed";
const ALWAYS = "always";
// A paragraph's question, as its Select value: apart from ALWAYS, whatever the tag.
const ASKED = "question:";
const NO_HEADING = "none";

const lines = (text: string) =>
  text
    .split("\n")
    .map((line) => line.trim())
    .filter(Boolean);

/** A field as it is saved: only the settings of its type. */
function fieldToSave(
  f: TemplateField,
  optionText: Record<string, string>
): TemplateField {
  const choice = LIST_TYPES.includes(f.type);
  const listed = choice && Boolean(f.content_list);
  const printing = f.type === "from_list" || listed;
  const kept = (value: string | null | undefined) =>
    value?.trim() ? value.trim() : undefined;
  return {
    ...f,
    options: choice && !listed ? lines(ownValue(optionText, f.tag) ?? "") : [],
    source: null,
    // BenchNotes fills it: the judge is never asked.
    required: isAsked(f.type) ? f.required : false,
    prefill: f.type === "text" && f.prefill ? f.prefill : undefined,
    hide_label: isAsked(f.type) && f.hide_label ? true : undefined,
    other: choice && f.other ? true : undefined,
    rules: f.type === "written" ? (f.rules ?? []) : undefined,
    content_list: listed ? f.content_list : undefined,
    question: f.type === "from_list" ? (f.question ?? "") : undefined,
    every_question:
      f.type === "from_list" && f.every_question ? true : undefined,
    part: printing && f.part !== TITLE_PART ? f.part || undefined : undefined,
    print_as:
      f.type === "multi_select" || f.type === "from_list"
        ? f.print_as || undefined
        : undefined,
    heading: printing ? f.heading || undefined : undefined,
    text_before: choice || printing ? kept(f.text_before) : undefined,
    empty_text: choice || printing ? kept(f.empty_text) : undefined,
    same_as: f.type === "same_as" ? (f.same_as ?? "") : undefined,
  };
}

/** A question's answers, as written text depends on them: a list's items by id. */
function answersOf(
  f: TemplateField,
  lists: TemplateContentList[],
  optionText: string
): { value: string; label: string }[] {
  if (f.type === "yes_no") return YES_NO_ANSWERS;
  if (f.content_list) {
    const list = lists.find((l) => l.id === f.content_list);
    return (list?.items ?? []).map((item) => ({
      value: item.id,
      label: item.retired ? `${item.title} (retired)` : item.title,
    }));
  }
  return lines(optionText).map((line) => ({ value: line, label: line }));
}

function FieldConfiguration({
  field,
  fields,
  lists,
  listsReady,
  options,
  onOptions,
  onChange,
  questions,
  answerable,
}: {
  field: TemplateField;
  fields: TemplateField[];
  lists: TemplateContentList[];
  listsReady: boolean;
  options: string;
  onOptions: (text: string) => void;
  onChange: (change: Partial<TemplateField>) => void;
  questions: Question[];
  /** The questions the judge answers, whose answers written text can print. */
  answerable: { tag: string; label: string }[];
}) {
  const name = field.label || field.tag;
  // Not from the tag, which can hold spaces (an ID reference list would split it).
  const hintId = useId();
  if (LIST_TYPES.includes(field.type)) {
    const list = lists.find((l) => l.id === field.content_list);
    // DIAAT-525: numbered as saved (blank lines left out), and counted as the API
    // counts them: in characters (code points), not UTF-16 units.
    const tooLong = lines(options).flatMap((option, index) => {
      const length = Array.from(option).length;
      return length > MAX_OPTION_LENGTH ? [{ number: index + 1, length }] : [];
    });
    return (
      <div className="space-y-2">
        <div className="space-y-1">
          <Label htmlFor={`${hintId}-from`} className="text-xs">
            Options
          </Label>
          <Select
            value={field.content_list ?? TYPED}
            onValueChange={(v) =>
              onChange({
                content_list: v === TYPED ? null : v,
                // What it printed of the other options goes with them.
                part: null,
                heading: null,
                print_as: null,
                text_before: null,
                empty_text: null,
              })
            }
          >
            <SelectTrigger
              id={`${hintId}-from`}
              aria-label={`Options of ${name}`}
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={TYPED}>Typed here</SelectItem>
              {lists.length > 0 && (
                <SelectGroup>
                  <SelectLabel>The items of a content list</SelectLabel>
                  {lists.map((l) => (
                    <SelectItem key={l.id} value={l.id}>
                      {l.name}
                    </SelectItem>
                  ))}
                </SelectGroup>
              )}
              {field.content_list && !list && (
                <SelectItem value={field.content_list}>
                  {listsReady
                    ? "A list this jurisdiction no longer has"
                    : "A content list (loading)"}
                </SelectItem>
              )}
            </SelectContent>
          </Select>
        </div>
        {field.content_list ? (
          <>
            <p className="text-xs text-muted-foreground">
              Judges choose by the items' titles, in the list's order. The Legal
              Text Manager keeps the list in Document Content.
            </p>
            <PrintSettings
              name={name}
              field={field}
              list={list}
              listsReady={listsReady}
              onChange={onChange}
            />
          </>
        ) : (
          <>
            <Textarea
              aria-label={`Options for ${name}`}
              aria-describedby={
                tooLong.length > 0 ? `${hintId} ${hintId}-long` : hintId
              }
              aria-invalid={tooLong.length > 0 || undefined}
              rows={Math.min(8, Math.max(3, options.split("\n").length))}
              value={options}
              onChange={(e) => onOptions(e.target.value)}
            />
            <span id={hintId} className="block text-xs text-muted-foreground">
              One option per line, in order, each up to {MAX_OPTION_LENGTH}{" "}
              characters.
            </span>
            {tooLong.length > 0 && (
              <ul
                id={`${hintId}-long`}
                className="space-y-0.5 text-xs font-medium text-red-600 dark:text-red-400"
              >
                {tooLong.map(({ number, length }) => (
                  <li key={number}>
                    Option {number} is {length} characters: an option can be up
                    to {MAX_OPTION_LENGTH}.
                  </li>
                ))}
              </ul>
            )}
            {field.type === "multi_select" && (
              <PrintAsSelect name={name} field={field} onChange={onChange} />
            )}
          </>
        )}
        <div className="flex items-start gap-2">
          <Checkbox
            id={`${hintId}-other`}
            checked={!!field.other}
            onCheckedChange={(value) =>
              onChange({ other: value === true || undefined })
            }
            aria-describedby={`${hintId}-other-hint`}
          />
          <div className="space-y-0.5">
            <Label htmlFor={`${hintId}-other`} className="text-xs font-normal">
              Offer “Other” <span className="sr-only">for {name}</span>
            </Label>
            <span
              id={`${hintId}-other-hint`}
              className="block text-xs text-muted-foreground"
            >
              The judge types their own answer, printed after the options
              chosen.
            </span>
          </div>
        </div>
      </div>
    );
  }
  if (field.type === "from_list") {
    const onLists = fields.filter(
      (o) =>
        LIST_TYPES.includes(o.type) && o.content_list && o.tag !== field.tag
    );
    const question = onLists.find((o) => o.tag === field.question);
    const list = lists.find((l) => l.id === question?.content_list);
    const sameList = onLists.filter(
      (o) => question && o.content_list === question.content_list
    );
    return (
      <div className="space-y-2">
        <div className="space-y-1">
          <Label htmlFor={`${hintId}-question`} className="text-xs">
            Prints the items chosen in
          </Label>
          <Select
            value={field.question || undefined}
            onValueChange={(v) =>
              onChange({ question: v, part: null, heading: null })
            }
          >
            <SelectTrigger
              id={`${hintId}-question`}
              aria-label={`Question whose items ${name} prints`}
            >
              <SelectValue placeholder="Choose a question" />
            </SelectTrigger>
            <SelectContent>
              {onLists.map((o) => (
                <SelectItem key={o.tag} value={o.tag}>
                  {o.label || o.tag}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
          {onLists.length === 0 && (
            <p className="text-xs text-muted-foreground">
              Make another box a Choose one or Choose several question on a
              content list first.
            </p>
          )}
        </div>
        {question && (sameList.length > 1 || field.every_question) && (
          <div className="flex items-center gap-2">
            <Checkbox
              id={`${hintId}-every`}
              checked={!!field.every_question}
              onCheckedChange={(value) =>
                onChange({ every_question: value === true })
              }
            />
            <Label htmlFor={`${hintId}-every`} className="text-xs font-normal">
              Also print the items chosen in the other questions on this list
            </Label>
          </div>
        )}
        {question && (
          <PrintSettings
            name={name}
            field={field}
            list={list}
            listsReady={listsReady}
            onChange={onChange}
          />
        )}
      </div>
    );
  }
  if (field.type === "same_as") {
    // Any other box that prints something of its own: not itself, not another copy.
    const sources = fields.filter(
      (o) => o.tag !== field.tag && o.type !== "same_as"
    );
    // The box it was set to copy has since become a copy itself, or is gone: say
    // so here (saving would be refused), rather than show an empty choice.
    const stale =
      field.same_as && !sources.some((o) => o.tag === field.same_as)
        ? fields.find((o) => o.tag === field.same_as)
        : undefined;
    const staleText = field.same_as
      ? stale
        ? stale.tag === field.tag
          ? "It cannot print the same as itself: choose another box."
          : `“${stale.label || stale.tag}” now prints the same as another box: choose the box it copies, or another.`
        : sources.some((o) => o.tag === field.same_as)
          ? null
          : `“${field.same_as}” is not a box of this template any more: choose another.`
      : null;
    const copied = sources.find((o) => o.tag === field.same_as);
    return (
      <div className="space-y-1">
        <Label htmlFor={`${hintId}-same-as`} className="text-xs">
          Prints the same as
        </Label>
        <Select
          value={field.same_as || undefined}
          onValueChange={(v) => onChange({ same_as: v })}
        >
          <SelectTrigger
            id={`${hintId}-same-as`}
            aria-label={`Box whose content ${name} prints`}
          >
            <SelectValue placeholder="Choose a box" />
          </SelectTrigger>
          <SelectContent>
            {sources.map((o) => (
              <SelectItem key={o.tag} value={o.tag}>
                {o.label || o.tag} ({o.tag})
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
        {staleText && (
          <p role="alert" className="text-xs text-destructive">
            {staleText}
          </p>
        )}
        <p className="text-xs text-muted-foreground">
          {copied && isAsked(copied.type)
            ? `On the judge's form too, under its own title: it starts with the answer to “${copied.label || copied.tag}”, and the judge can change it. Left empty, it prints the same as that box.`
            : "Not on the judge's form: it prints whatever that box prints."}
        </p>
      </div>
    );
  }
  if (field.type === "written") {
    return (
      <AnswerRules
        name={name}
        rules={field.rules ?? []}
        questions={questions}
        onRules={(rules) => onChange({ rules })}
        answerable={answerable}
      />
    );
  }
  if (field.type === "dictated") {
    return (
      <span className="text-sm">
        A section the judge dictates, chosen by this field's label. Several
        boxes can each be one.
      </span>
    );
  }
  if (field.type === "text") {
    // DIAAT-340: as the IAC's form does for its first judge.
    return (
      <div className="flex items-center gap-2">
        <Checkbox
          id={`${hintId}-judge`}
          checked={field.prefill === "judge_name"}
          onCheckedChange={(value) =>
            onChange({ prefill: value === true ? "judge_name" : null })
          }
        />
        <Label htmlFor={`${hintId}-judge`} className="text-xs font-normal">
          Start with the signed-in judge's name (they can change it)
        </Label>
      </div>
    );
  }
  if (field.type === "long_text") {
    return (
      <span className="text-sm text-muted-foreground">
        The judge can write several paragraphs.
      </span>
    );
  }
  return <span className="text-sm text-muted-foreground">No list needed</span>;
}

/** How a box prints a list's items: which part, laid out how, with what before it,
 * and what when nothing is chosen. */
function PrintSettings({
  name,
  field,
  list,
  listsReady,
  onChange,
}: {
  name: string;
  field: TemplateField;
  list: TemplateContentList | undefined;
  listsReady: boolean;
  onChange: (change: Partial<TemplateField>) => void;
}) {
  const id = useId();
  const kind = partKind(list, field.part);
  const headings = (list?.parts ?? []).filter((p) => p.kind === "short_text");
  const kindLabel = {
    short_text: "short text",
    long_text: "long text",
    lines: "lines",
  };
  return (
    <div className="space-y-2">
      <div className="space-y-1">
        <Label htmlFor={`${id}-part`} className="text-xs">
          Prints
        </Label>
        <Select
          value={field.part || TITLE_PART}
          onValueChange={(v) => onChange({ part: v, heading: null })}
        >
          <SelectTrigger id={`${id}-part`} aria-label={`What ${name} prints`}>
            <SelectValue />
          </SelectTrigger>
          <SelectContent>
            <SelectItem value={TITLE_PART}>Their titles</SelectItem>
            {list?.parts.map((p) => (
              <SelectItem key={p.id} value={p.id}>
                {p.name} ({kindLabel[p.kind]})
              </SelectItem>
            ))}
            {field.part && field.part !== TITLE_PART && !kind && (
              <SelectItem value={field.part}>
                {listsReady
                  ? "A part the list no longer has"
                  : "A part of the list (loading)"}
              </SelectItem>
            )}
          </SelectContent>
        </Select>
      </div>
      {kind === "long_text" ? (
        <div className="space-y-1">
          <Label htmlFor={`${id}-heading`} className="text-xs">
            Heading above each item, in bold
          </Label>
          <Select
            value={field.heading || NO_HEADING}
            onValueChange={(v) =>
              onChange({ heading: v === NO_HEADING ? null : v })
            }
          >
            <SelectTrigger
              id={`${id}-heading`}
              aria-label={`Heading of ${name}`}
            >
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              <SelectItem value={NO_HEADING}>No heading</SelectItem>
              <SelectItem value={TITLE_PART}>Its title</SelectItem>
              {headings.map((p) => (
                <SelectItem key={p.id} value={p.id}>
                  {p.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
      ) : (
        // Choose one has one answer: nothing several to lay out.
        field.type !== "dropdown" && (
          <PrintAsSelect name={name} field={field} onChange={onChange} />
        )
      )}
      <div className="space-y-1">
        <Label htmlFor={`${id}-before`} className="text-xs">
          Text before it (optional)
        </Label>
        <Input
          id={`${id}-before`}
          maxLength={2000}
          value={field.text_before ?? ""}
          onChange={(e) => onChange({ text_before: e.target.value || null })}
        />
      </div>
      <div className="space-y-1">
        <Label htmlFor={`${id}-empty`} className="text-xs">
          When nothing is chosen, print (optional)
        </Label>
        <Input
          id={`${id}-empty`}
          aria-describedby={`${id}-empty-hint`}
          maxLength={2000}
          value={field.empty_text ?? ""}
          onChange={(e) => onChange({ empty_text: e.target.value || null })}
        />
        <span
          id={`${id}-empty-hint`}
          className="block text-xs text-muted-foreground"
        >
          Left blank, the line is removed when nothing is chosen.
        </span>
      </div>
    </div>
  );
}

function PrintAsSelect({
  name,
  field,
  onChange,
}: {
  name: string;
  field: TemplateField;
  onChange: (change: Partial<TemplateField>) => void;
}) {
  const id = useId();
  return (
    <div className="space-y-1">
      <Label htmlFor={id} className="text-xs">
        Several chosen print
      </Label>
      <Select
        value={field.print_as ?? "comma"}
        onValueChange={(v) =>
          onChange({ print_as: v === "comma" ? null : (v as PrintAs) })
        }
      >
        <SelectTrigger id={id} aria-label={`How ${name} prints several`}>
          <SelectValue />
        </SelectTrigger>
        <SelectContent>
          {PRINT_AS.map((p) => (
            <SelectItem key={p.value} value={p.value}>
              {p.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

/** DIAAT-438: the question stays on the judge's form, without its title. */
function HideTitle({
  name,
  hidden,
  onHidden,
}: {
  name: string;
  hidden: boolean;
  onHidden: (hidden: boolean) => void;
}) {
  const id = useId();
  return (
    <div className="mt-2 flex items-center gap-2">
      <Checkbox
        id={id}
        checked={hidden}
        aria-label={`Hide title on Hearing Details for ${name}`}
        onCheckedChange={(value) => onHidden(value === true)}
      />
      <Label htmlFor={id} className="text-xs font-normal">
        Hide title on Hearing Details
      </Label>
    </div>
  );
}

/**
 * DIAAT-411: the paragraphs of a box of text written here, in the order printed. Each
 * prints always, or only when a question has an answer, as the IAC's decision adds
 * its rule 28 paragraphs; with none printed, the box's line is removed.
 */
function AnswerRules({
  name,
  rules,
  questions,
  onRules,
  answerable,
}: {
  name: string;
  rules: AnswerRule[];
  questions: Question[];
  onRules: (rules: AnswerRule[]) => void;
  answerable: { tag: string; label: string }[];
}) {
  const hintId = useId();
  const texts = useRef<(HTMLTextAreaElement | null)[]>([]);
  // The text boxes given their starting cursor, which later renders must keep.
  const placed = useRef(new WeakSet<HTMLTextAreaElement>());
  // Where the cursor goes once an inserted answer is in the text: React's update
  // would otherwise put it at the end, and the next answer there.
  const caret = useRef<{ index: number; at: number } | null>(null);
  useEffect(() => {
    if (!caret.current) return;
    texts.current[caret.current.index]?.setSelectionRange(
      caret.current.at,
      caret.current.at
    );
    caret.current = null;
  });
  const change = (index: number, rule: Partial<AnswerRule>) =>
    onRules(rules.map((r, i) => (i === index ? { ...r, ...rule } : r)));
  // DIAAT-412: an answer goes where the admin's cursor is, else at the end.
  const insert = (index: number, tag: string) => {
    const text = rules[index].text;
    const box = texts.current[index];
    const start = box?.selectionStart ?? text.length;
    const end = box?.selectionEnd ?? start;
    const placeholder = `{{${tag}}}`;
    const next = `${text.slice(0, start)}${placeholder}${text.slice(end)}`;
    if (next.length > RULE_TEXT_LIMIT) {
      toast.error("The paragraph is too long to add more to it.");
      return;
    }
    caret.current = { index, at: start + placeholder.length };
    change(index, { text: next });
  };
  return (
    <div className="space-y-3">
      <p id={hintId} className="text-xs text-muted-foreground">
        Prints each paragraph in this order: always, or only when the judge
        gives an answer. With none printed, the line is removed. Use **bold**,
        lists and [placeholders] for the judge to complete. An added answer
        prints as its own box would (a date as 12 February 2026, a yes/no
        question as Yes or No). Left empty, it prints nothing, nor the comma
        next to it.
      </p>
      {rules.map((rule, index) => {
        const label = `paragraph ${index + 1} of ${name}`;
        const question = questions.find((q) => q.tag === rule.field);
        return (
          // Paragraphs have no identity of their own; editing one keeps its place.
          <fieldset key={index} className="space-y-2 rounded-md border p-2">
            <legend className="px-1 text-xs font-medium">
              Paragraph {index + 1}
            </legend>
            <Select
              value={rule.field ? `${ASKED}${rule.field}` : ALWAYS}
              onValueChange={(field) =>
                change(index, {
                  field: field === ALWAYS ? "" : field.slice(ASKED.length),
                  answer: "",
                })
              }
            >
              <SelectTrigger aria-label={`When ${label} prints`}>
                <SelectValue />
              </SelectTrigger>
              <SelectContent>
                <SelectItem value={ALWAYS}>Always</SelectItem>
                {questions.map((q) => (
                  <SelectItem key={q.tag} value={`${ASKED}${q.tag}`}>
                    When {q.label} is answered
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
            {rule.field && (
              <Select
                value={rule.answer}
                onValueChange={(answer) => change(index, { answer })}
                disabled={!question}
              >
                <SelectTrigger aria-label={`Answer of ${label}`}>
                  <SelectValue placeholder="with the answer" />
                </SelectTrigger>
                <SelectContent>
                  {question?.answers.map((answer) => (
                    <SelectItem key={answer.value} value={answer.value}>
                      {answer.label}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            )}
            <Textarea
              ref={(box) => {
                // Until the admin places the cursor, an answer goes at the end.
                if (box && !placed.current.has(box)) {
                  placed.current.add(box);
                  box.setSelectionRange(box.value.length, box.value.length);
                }
                texts.current[index] = box;
              }}
              aria-label={`Text of ${label}`}
              aria-describedby={hintId}
              rows={4}
              maxLength={RULE_TEXT_LIMIT}
              placeholder="print"
              value={rule.text}
              onChange={(e) => change(index, { text: e.target.value })}
            />
            <div className="space-y-1">
              <Select
                value=""
                // Prefixed: a question's tag can be the name of one of the values.
                onValueChange={(choice) => {
                  const name = choice.slice(choice.indexOf(":") + 1);
                  // A value named as a question is tagged: {{Year}} would print
                  // that question's answer.
                  const shadowed =
                    choice.startsWith("value:") &&
                    answerable.some((q) => q.tag === name);
                  insert(index, shadowed ? `${BUILT_IN_PREFIX}${name}` : name);
                }}
              >
                <SelectTrigger
                  aria-label={`Add an answer or value to ${label}`}
                  aria-describedby={`${hintId}-answer-${index}`}
                >
                  <SelectValue placeholder="Add an answer or value" />
                </SelectTrigger>
                <SelectContent>
                  {answerable.length > 0 && (
                    <SelectGroup>
                      <SelectLabel>The judge's answers</SelectLabel>
                      {answerable.map((q) => (
                        <SelectItem key={q.tag} value={`answer:${q.tag}`}>
                          {q.label}
                        </SelectItem>
                      ))}
                    </SelectGroup>
                  )}
                  <SelectGroup>
                    <SelectLabel>What BenchNotes knows</SelectLabel>
                    {BUILT_IN_VALUES.map((v) => (
                      <SelectItem key={v.value} value={`value:${v.value}`}>
                        {v.label}
                      </SelectItem>
                    ))}
                  </SelectGroup>
                </SelectContent>
              </Select>
              <span
                id={`${hintId}-answer-${index}`}
                className="block text-xs text-muted-foreground"
              >
                Puts the judge's answer to another question, or something
                BenchNotes knows, into this text where your cursor is. It shows
                here as {"{{name}}"} and is replaced in the document.
              </span>
            </div>
            <Button
              type="button"
              variant="ghost"
              size="sm"
              aria-label={`Remove ${label}`}
              onClick={() => onRules(rules.filter((_, i) => i !== index))}
            >
              <Trash2 className="mr-1 h-4 w-4" aria-hidden />
              Remove
            </Button>
          </fieldset>
        );
      })}
      <Button
        type="button"
        variant="outline"
        size="sm"
        onClick={() => onRules([...rules, NEW_RULE])}
      >
        <Plus className="mr-1 h-4 w-4" aria-hidden />
        Add a paragraph
      </Button>
    </div>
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
