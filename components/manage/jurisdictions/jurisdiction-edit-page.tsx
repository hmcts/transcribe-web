"use client";

import { Check, Circle, History, Loader2 } from "lucide-react";
import Link from "next/link";
import type React from "react";
import { useCallback, useEffect, useRef, useState } from "react";
import { FlashStatus } from "@/components/manage/flash-status";
import { JurisdictionHistoryDrawer } from "@/components/manage/jurisdictions/jurisdiction-history-drawer";
import {
  JURISDICTIONS_HREF,
  jurisdictionHref,
} from "@/components/manage/jurisdictions/jurisdictions-list-page";
import {
  RequiredWordingDetails,
  requiredWordingId,
} from "@/components/manage/jurisdictions/required-wording-details";
import { WordingFieldset } from "@/components/manage/jurisdictions/wording-fieldset";
import { WordingMapPanel } from "@/components/manage/jurisdictions/wording-map-panel";
import { useManageDraft } from "@/components/manage/manage-draft-context";
import { RoleHolders } from "@/components/manage/role-holders";
import { LoadingState } from "@/components/states";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { ErrorSummary } from "@/components/ui/error-summary";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Notice } from "@/components/ui/notice";
import {
  Select,
  SelectContent,
  SelectItem,
  SelectTrigger,
  SelectValue,
} from "@/components/ui/select";
import { focusField, useFieldErrors } from "@/hooks/use-field-errors";
import { useJurisdictionSwitchGuard } from "@/hooks/use-jurisdiction-switch-guard";
import { usePageTitle } from "@/hooks/use-page-title";
import { JURISDICTION_ADMINISTRATOR } from "@/lib/access/assignable-roles";
import { describeRefusal } from "@/lib/access/refusal-messages";
import {
  type AdminJurisdiction,
  fetchAdminJurisdictions,
  fetchWordingKeys,
  saveJurisdiction,
} from "@/lib/admin-jurisdictions-api";
import type { JurisdictionStage } from "@/lib/jurisdiction-api";
import {
  type ChecklistItem,
  conflictMessage,
  downConfirm,
  type EditValues,
  isDirty,
  isGoingLive,
  isStaleVersion,
  movesLiveDown,
  mustNameCaseReference,
  NOT_READY_CODE,
  otherProblems,
  readinessChecklist,
  savedMessage,
  signOffComplete,
  stageNoticeWho,
  valuesOf,
} from "@/lib/manage/jurisdiction-edit";
import {
  CASE_REFERENCE_NAME_MAX,
  isUnshortenedLegacyName,
  requiredWordingKeys,
  type SettingsField,
  settingsSupported,
  settingsToSend,
  settingsValuesOf,
  validateSettings,
} from "@/lib/manage/jurisdiction-settings";
import {
  STAGE_WORDS,
  stageOf,
  stagesSupported,
} from "@/lib/manage/jurisdictions";
import { SIGN_OFF_MISSING, signedOffText } from "@/lib/sign-off";
import { toast } from "@/lib/toast";
import { useAccess } from "@/providers/access";

/**
 * Manage > Jurisdictions > Edit {CODE} (M-6, S-6.12; DIAAT-345, 347, 348, 394, 406; P:4152-4233).
 * The re-skin of the live `JurisdictionEditor`, with the same calls (`saveJurisdiction`,
 * `fetchJurisdictionHistory`, `restoreJurisdiction`) and the same rules, which are the API's:
 * a stage change out of Draft needs the jurisdiction to be ready (400 with what is missing),
 * going Live needs the service lead's sign-off, leaving Live clears it, a stale `version` is
 * refused (409).
 *
 * - **What is missing** (an amber notice for a Draft or Test jurisdiction): a checklist whose
 *   items are links to their fields, plus the API's own words for anything the checklist has
 *   no item for (the screen wording it still requires until manageother-23).
 * - **About the jurisdiction**: code (read only), name, display name, service, who sees it,
 *   enabled, hearing recordings, and the sign-off fieldset when going Live. A caller without
 *   `jurisdiction.create` may not change the first five (the API refuses it, 403
 *   `permission_denied`), so they are locked; the recordings switch and the wording are theirs.
 * - **Wording** (manageother-22): what a case reference is called, an example and what to do if
 *   dictation stops, which replace the live "Screen wording" editor. The case reference name
 *   is required when the save moves the jurisdiction out of Draft; on a Test or Live one a
 *   blank is a notice, not an error. The old wording keys are sent back unchanged (the API
 *   mirror-writes each pair), and "What happened to “Screen wording”?" says where each went.
 *   Party names and Welsh are not shown (D11, D12, D36).
 * - **Moving a Live jurisdiction down or off** asks first, naming it.
 * - **Unsaved edits** are held per jurisdiction in the Manage draft context, so they survive
 *   visiting another section without asking (DIAAT-344; the live tab was `forceMount`ed). The
 *   context asks before the tab is closed or reloaded and stops a jurisdiction switch.
 * - **Administrators of {CODE}** (`RoleHolders`), only with `jurisdiction_admin.assign`.
 *
 * Every state draws the same heading block, so the `h1` is one node that keeps focus while the
 * list loads (`RouteFocus` focuses it once on arrival).
 */

const MUTED = "text-[color:var(--bn-text-2,hsl(var(--muted-foreground)))]";
const SUBTLE = "text-[color:var(--bn-text-3,hsl(var(--muted-foreground)))]";

const ADMINISTRATORS_HEADING_ID = "jurisdiction-administrators";
// `RoleHolders` gives its email input this id.
const ADMINISTRATORS_INPUT_ID = `${ADMINISTRATORS_HEADING_ID}-who`;
const STAGE_ID = "jurisdiction-stage";
const HEADING_ID = "jurisdiction-edit-heading";
const ABOUT_HEADING_ID = "jurisdiction-about-heading";
const REQUIRED_WORDING_PREFIX = requiredWordingId("");

type FieldName = "name" | "signOff" | SettingsField;
const ORDER: readonly FieldName[] = [
  "name",
  "signOff",
  "caseReferenceName",
  "caseReferenceExample",
  "dictationStopGuidance",
];

/** The edits held while the person is in another section. `base` is the version they started from. */
interface HeldDraft {
  values: EditValues;
  base: string;
}

export function JurisdictionEditPage({ code }: { code: string }) {
  const upper = code.toUpperCase();
  const { can } = useAccess();
  const canManage = can("jurisdictions.manage");
  const [list, setList] = useState<AdminJurisdiction[] | null>(null);
  const [wordingKeys, setWordingKeys] = useState<Record<string, string>>({});
  const [loadError, setLoadError] = useState<string | null>(null);
  const [formErrors, setFormErrors] = useState(false);
  const [historyOpen, setHistoryOpen] = useState(false);
  const historyButton = useRef<HTMLButtonElement | null>(null);

  const load = useCallback(async () => {
    setLoadError(null);
    try {
      const [rows, keys] = await Promise.all([
        fetchAdminJurisdictions(),
        fetchWordingKeys(),
      ]);
      setList(rows);
      setWordingKeys(keys);
    } catch (err) {
      setLoadError(describeRefusal(err));
    }
  }, []);

  useEffect(() => {
    if (canManage) void load();
  }, [canManage, load]);

  const row = list?.find((item) => item.code.toUpperCase() === upper) ?? null;

  const onRowChanged = useCallback((changed: AdminJurisdiction) => {
    setList((rows) =>
      rows
        ? rows.map((item) => (item.code === changed.code ? changed : item))
        : rows
    );
  }, []);

  let body: React.ReactNode;
  if (!canManage) {
    body = (
      <>
        <Notice variant="amber">
          You don’t have permission to edit a jurisdiction.
        </Notice>
        <BackLink />
      </>
    );
  } else if (loadError) {
    body = (
      <div role="alert" className="space-y-2 text-destructive">
        <p>{loadError}</p>
        <Button type="button" variant="outline" onClick={() => void load()}>
          Try again
        </Button>
      </div>
    );
  } else if (list === null) {
    body = <LoadingState label="Loading…" lines={5} />;
  } else if (row === null) {
    body = (
      <>
        <Notice variant="amber">
          There is no jurisdiction {upper}, or you can’t edit it.
        </Notice>
        <BackLink />
      </>
    );
  } else {
    body = (
      <EditBody
        key={upper}
        row={row}
        staged={stagesSupported(list)}
        wordingKeys={wordingKeys}
        onRowChanged={onRowChanged}
        onErrors={setFormErrors}
        historyOpen={historyOpen}
        onHistoryOpenChange={setHistoryOpen}
        historyButton={historyButton}
      />
    );
  }

  return (
    <Shell
      code={upper}
      name={row?.name ?? null}
      error={formErrors}
      actions={
        row && canManage ? (
          <Button
            ref={historyButton}
            type="button"
            variant="outline"
            onClick={() => setHistoryOpen(true)}
          >
            <History aria-hidden="true" />
            History
          </Button>
        ) : null
      }
    >
      {body}
    </Shell>
  );
}

function BackLink() {
  return (
    <p className="mt-4">
      <Button asChild variant="outline">
        <Link href={JURISDICTIONS_HREF}>Back to Jurisdictions</Link>
      </Button>
    </p>
  );
}

/** The heading block and the tab title ("Error: " in front while the form shows errors). */
function Shell({
  code,
  name,
  error,
  actions,
  children,
}: {
  code: string;
  name: string | null;
  error: boolean;
  actions: React.ReactNode;
  children: React.ReactNode;
}) {
  usePageTitle(`Edit ${code}`, { error });
  return (
    <div className="max-w-[860px]">
      <nav aria-label="Breadcrumb" className="mb-2">
        <p className="text-sm font-medium">
          <Link
            href={JURISDICTIONS_HREF}
            className="inline-flex min-h-6 items-center text-primary underline underline-offset-2"
          >
            Jurisdictions
          </Link>
        </p>
      </nav>
      <div className="mb-5 flex flex-wrap items-start justify-between gap-3">
        <div>
          <h1
            id={HEADING_ID}
            tabIndex={-1}
            className="text-2xl font-semibold tracking-tight focus:outline-none"
          >
            Edit {code}
          </h1>
          {name ? <p className={`mt-1 ${MUTED}`}>{name}</p> : null}
        </div>
        {actions}
      </div>
      {children}
    </div>
  );
}

interface Refusal {
  message: string;
  problems: string[];
}

function EditBody({
  row,
  staged,
  wordingKeys,
  onRowChanged,
  onErrors,
  historyOpen,
  onHistoryOpenChange,
  historyButton,
}: {
  row: AdminJurisdiction;
  /** False: an API before DIAAT-345, which would ignore (or refuse) a stage, display name or service. */
  staged: boolean;
  wordingKeys: Record<string, string>;
  onRowChanged: (row: AdminJurisdiction) => void;
  onErrors: (hasErrors: boolean) => void;
  historyOpen: boolean;
  onHistoryOpenChange: (open: boolean) => void;
  historyButton: React.RefObject<HTMLButtonElement | null>;
}) {
  const { can } = useAccess();
  const canRename = can("jurisdiction.create");
  const canAssign = can("jurisdiction_admin.assign");
  const code = row.code;

  // Edits held while the person was in another section (read once, when the form opens).
  const [held, setHeld] = useManageDraft<HeldDraft>("jurisdictions", code);
  const [heldAtOpen] = useState(held);

  // The copy this form was opened from or last saved: a change made meanwhile is refused (409),
  // not overwritten, so a save names `baseVersion`, the version the edits started from.
  const [stored, setStored] = useState(row);
  const [baseVersion, setBaseVersion] = useState(
    heldAtOpen?.base ?? row.version
  );
  const [values, setValues] = useState<EditValues>(
    heldAtOpen?.values ?? valuesOf(row)
  );
  const dirty = isDirty(values, valuesOf(stored));
  const [saving, setSaving] = useState(false);
  // Saving stops edits (the form is inert, Save is disabled), which takes focus off the control
  // the person was in. When a save is refused, focus goes back to it (or to Save), so they are
  // not left at the top of the page with the error unread.
  const saveButton = useRef<HTMLButtonElement | null>(null);
  const returnFocusTo = useRef<HTMLElement | null>(null);
  const refocusAfterRefusal = useRef(false);
  useEffect(() => {
    if (saving || !refocusAfterRefusal.current) return;
    refocusAfterRefusal.current = false;
    const target = returnFocusTo.current;
    (target?.isConnected ? target : saveButton.current)?.focus();
  }, [saving]);
  const [status, setStatus] = useState("");
  const [refusal, setRefusal] = useState<Refusal | null>(null);
  const [conflict, setConflict] = useState(false);
  const [confirmDown, setConfirmDown] = useState(false);
  const [pendingFocus, setPendingFocus] = useState<string | null>(null);
  // The still-required old wording keys (BD-22-10): open from the start when the API lists
  // them as missing, so the person can see what to fill in.
  const [wordingOpen, setWordingOpen] = useState(
    () => otherProblems(row).length > 0
  );

  const { errors, idFor, show, clear, summary, attempt, hasErrors } =
    useFieldErrors<FieldName>(ORDER);
  useEffect(() => {
    onErrors(hasErrors);
    return () => onErrors(false);
  }, [hasErrors, onErrors]);

  // Hold the edits in the Manage layout while there are any; drop them once saved or discarded.
  useEffect(() => {
    setHeld(dirty ? { values, base: baseVersion } : undefined);
  }, [dirty, values, baseVersion, setHeld]);

  // DIAAT-332: a switch reloads the tab, losing edits or a save under way.
  useJurisdictionSwitchGuard({ busy: saving, unsaved: dirty });

  // A link in the checklist: open the wording if that is where the field is, then focus it.
  useEffect(() => {
    if (!pendingFocus) return;
    focusField(pendingFocus);
    setPendingFocus(null);
  }, [pendingFocus]);

  const stage = stageOf(stored);
  const goingLive = isGoingLive(stored, values, staged);
  const nameLocked = !canRename;

  const set = <K extends keyof EditValues>(key: K, value: EditValues[K]) =>
    setValues((current) => ({ ...current, [key]: value }));

  function reveal(id: string) {
    if (id.startsWith(REQUIRED_WORDING_PREFIX)) setWordingOpen(true);
    setPendingFocus(id);
  }

  const newSettings = settingsSupported(stored);
  const setWording = (key: string, value: string) =>
    setValues((current) => ({
      ...current,
      wording: { ...current.wording, [key]: value },
    }));
  const setSetting = (field: SettingsField, value: string) => {
    set(field, value);
    clear(field);
  };

  /** The API's copy replaces everything: after going back, or when loading it again. */
  function adopt(fresh: AdminJurisdiction) {
    setStored(fresh);
    setBaseVersion(fresh.version);
    setValues(valuesOf(fresh));
    setConflict(false);
    setRefusal(null);
    clear();
    onRowChanged(fresh);
  }

  async function reload() {
    try {
      const fresh = (await fetchAdminJurisdictions()).find(
        (item) => item.code === code
      );
      if (!fresh) throw new Error(`There is no jurisdiction ${code}`);
      adopt(fresh);
      setStatus(`${code} loaded again. Your changes were discarded.`);
    } catch (err) {
      const message = describeRefusal(err);
      setRefusal({ message, problems: [] });
      toast.error(message);
    }
  }

  function discard() {
    setValues(valuesOf(stored));
    setBaseVersion(stored.version);
    setConflict(false);
    setRefusal(null);
    clear();
    setStatus("Changes discarded");
    toast.success("Changes discarded");
  }

  async function save() {
    setSaving(true);
    setRefusal(null);
    setConflict(false);
    try {
      const saved = await saveJurisdiction(code, {
        name: values.name.trim(),
        // Only to an API that knows them: an older one would ignore them.
        ...(staged
          ? {
              display_name: values.displayName.trim(),
              service: values.service.trim(),
              stage: values.stage,
            }
          : {}),
        ...(goingLive
          ? {
              sign_off: {
                service_lead: values.signOffName.trim(),
                confirmed: true as const,
              },
            }
          : {}),
        enabled: values.enabled,
        settings: {
          // The old wording keys go back as stored, only those this release knows (one it no
          // longer knows would be refused; blank lines use the default), beside the settings.
          ...settingsToSend(
            values,
            values.wording,
            newSettings,
            wordingKeys,
            settingsValuesOf(stored).caseReferenceName
          ),
          features: { hearing_recordings: values.recordings },
        },
        version: baseVersion,
      });
      adopt(saved);
      const message = savedMessage(saved.code, stageOf(saved));
      setStatus(message);
      toast.success(message);
      document.getElementById(HEADING_ID)?.focus();
    } catch (err) {
      refocusAfterRefusal.current = true;
      if (isStaleVersion(err)) {
        const message = conflictMessage(code);
        setConflict(true);
        toast.error(message);
      } else {
        const failed = err as { code?: string; problems?: string[] } | null;
        const message = describeRefusal(err, { savingJurisdiction: true });
        const notReady =
          failed?.code === NOT_READY_CODE && (failed.problems?.length ?? 0) > 0;
        setRefusal({
          message: notReady
            ? `${code} is not ready to be switched on.`
            : message,
          problems: notReady ? (failed?.problems ?? []) : [],
        });
        toast.error(message);
      }
    } finally {
      setSaving(false);
    }
  }

  function submit(event: React.FormEvent) {
    event.preventDefault();
    if (saving) return;
    const found: Partial<Record<FieldName, string>> = {};
    if (!values.name.trim()) found.name = "Enter a name";
    if (goingLive && !signOffComplete(values)) found.signOff = SIGN_OFF_MISSING;
    Object.assign(
      found,
      validateSettings(values, {
        requireName: mustNameCaseReference(stored, values, staged),
        baseName: settingsValuesOf(stored).caseReferenceName,
      })
    );
    show(found);
    if (Object.keys(found).length > 0) return;
    const active = document.activeElement;
    returnFocusTo.current =
      active instanceof HTMLElement && active !== document.body ? active : null;
    if (movesLiveDown(stored, values)) {
      setConfirmDown(true);
      return;
    }
    void save();
  }

  const checklist = readinessChecklist(stored, values, staged);
  const blockers = otherProblems(stored);
  const requiredKeys = requiredWordingKeys(wordingKeys, values.recordings);
  // Where a "screen wording" blocker leads: the first of those fields still blank.
  const blockerKey =
    requiredKeys.find((key) => !(values.wording[key] ?? "").trim()) ??
    requiredKeys[0];
  const legacyName = isUnshortenedLegacyName(
    values,
    settingsValuesOf(stored).caseReferenceName
  );
  const who = staged ? stageNoticeWho(stage) : null;
  const down = downConfirm(stored, values);

  const targetOf = (item: ChecklistItem): string | null => {
    switch (item.key) {
      case "administrator":
        return canAssign ? ADMINISTRATORS_INPUT_ID : null;
      case "caseReference":
        return idFor("caseReferenceName");
      case "signOff":
        return goingLive ? idFor("signOff") : STAGE_ID;
    }
  };

  return (
    <>
      {heldAtOpen ? (
        <p role="status" className={`mb-3 text-sm ${MUTED}`}>
          Your unsaved changes to {code} are still here.
        </p>
      ) : null}
      <FlashStatus at={jurisdictionHref(code)} />
      <p
        role="status"
        data-slot="edit-status"
        className={`text-sm ${MUTED} ${status ? "mb-4 min-h-5" : ""}`}
      >
        {status}
      </p>

      <ErrorSummary errors={summary} focusKey={attempt} />

      {staged && who ? (
        <Notice
          variant="amber"
          className="mb-4"
          title={`This jurisdiction is in ${STAGE_WORDS[stage]}.`}
        >
          {who} Before it can go live:
          <ul className="m-0 mt-1.5 flex list-none flex-col gap-0.5 p-0">
            {checklist.map((item) => {
              const target = targetOf(item);
              return (
                <li key={item.key} className="flex items-center gap-1.5">
                  {item.done ? (
                    <Check aria-hidden="true" className="size-4 shrink-0" />
                  ) : (
                    <Circle aria-hidden="true" className="size-4 shrink-0" />
                  )}
                  {target ? (
                    <a
                      href={`#${target}`}
                      className="min-h-6 underline underline-offset-2"
                      onClick={(event) => {
                        event.preventDefault();
                        reveal(target);
                      }}
                    >
                      {item.label}
                    </a>
                  ) : (
                    <span>{item.label}</span>
                  )}
                  <span className="sr-only">
                    {item.done ? "(done)" : "(not done)"}
                  </span>
                </li>
              );
            })}
            {blockers.map((problem) => (
              <li key={problem} className="flex items-center gap-1.5">
                <Circle aria-hidden="true" className="size-4 shrink-0" />
                {blockerKey ? (
                  <a
                    href={`#${requiredWordingId(blockerKey)}`}
                    className="min-h-6 underline underline-offset-2"
                    onClick={(event) => {
                      event.preventDefault();
                      reveal(requiredWordingId(blockerKey));
                    }}
                  >
                    {problem}
                  </a>
                ) : (
                  <span>{problem}</span>
                )}
                <span className="sr-only">(not done)</span>
              </li>
            ))}
          </ul>
        </Notice>
      ) : null}

      {!(staged && who) && values.caseReferenceName.trim() === "" ? (
        // A Test jurisdiction has this in its checklist above. A Live one, or one on an API
        // from before stages, has no checklist, and a blank here (a migrated value the dry
        // run flagged) must not block saving it: it is a notice (BD-22).
        <Notice variant="amber" className="mb-4">
          <a
            href={`#${idFor("caseReferenceName")}`}
            className="inline-flex min-h-6 items-center underline underline-offset-2"
            onClick={(event) => {
              event.preventDefault();
              reveal(idFor("caseReferenceName"));
            }}
          >
            Add what a case reference is called
          </a>
        </Notice>
      ) : null}

      {legacyName ? (
        // A migrated name longer than the setting allows is not an error (BD-22-6): the
        // old key stays the source and every other edit still saves.
        <Notice variant="amber" className="mb-4">
          <a
            href={`#${idFor("caseReferenceName")}`}
            className="inline-flex min-h-6 items-center underline underline-offset-2"
            onClick={(event) => {
              event.preventDefault();
              reveal(idFor("caseReferenceName"));
            }}
          >
            What a case reference is called is longer than{" "}
            {CASE_REFERENCE_NAME_MAX} characters
          </a>
          . It still works as it is; shorten it to save it as the new setting.
        </Notice>
      ) : null}

      {conflict ? (
        <Notice
          variant="red"
          className="mb-4"
          actions={
            <Button
              type="button"
              variant="outline"
              onClick={() => void reload()}
            >
              Reload
            </Button>
          }
        >
          {conflictMessage(code)}
        </Notice>
      ) : null}
      {refusal ? (
        <Notice variant="red" className="mb-4">
          {refusal.message}
          {refusal.problems.length > 0 ? (
            <ul className="m-0 mt-1.5 list-disc pl-5">
              {refusal.problems.map((problem) => (
                <li key={problem}>{problem}</li>
              ))}
            </ul>
          ) : null}
        </Notice>
      ) : null}

      <form noValidate onSubmit={submit}>
        <div className="rounded-[var(--bn-r-lg,0.75rem)] border border-[color:var(--bn-border,hsl(var(--border)))] bg-[color:var(--bn-surface,hsl(var(--background)))] p-6">
          {/* Not a `<fieldset disabled>`: that marks every control unavailable to a screen reader
              and takes focus off the one the person was in. `inert` stops edits while it saves
              and is lifted when it ends (focus is put back after a refusal, see `save`). */}
          <div
            role="group"
            aria-labelledby={ABOUT_HEADING_ID}
            inert={saving}
            className="m-0 min-w-0 border-0 p-0"
          >
            <h2
              id={ABOUT_HEADING_ID}
              className="mb-3 p-0 text-[17px] font-semibold"
            >
              About the jurisdiction
            </h2>
            <div className="grid gap-4 sm:grid-cols-2">
              <Field label="Code" hint="Set when it was added">
                {(control) => (
                  <Input
                    {...control}
                    value={code}
                    readOnly
                    spellCheck={false}
                  />
                )}
              </Field>
              <Field id={idFor("name")} label="Name" error={errors.name}>
                {(control) => (
                  <Input
                    {...control}
                    value={values.name}
                    onChange={(event) => {
                      set("name", event.target.value);
                      clear("name");
                    }}
                    readOnly={nameLocked}
                    autoComplete="off"
                  />
                )}
              </Field>
              {staged ? (
                <>
                  <Field
                    label="Display name"
                    optional
                    hint="What users see. Blank uses the name."
                  >
                    {(control) => (
                      <Input
                        {...control}
                        value={values.displayName}
                        onChange={(event) =>
                          set("displayName", event.target.value)
                        }
                        readOnly={nameLocked}
                        maxLength={200}
                        autoComplete="off"
                      />
                    )}
                  </Field>
                  <Field
                    label="Service"
                    optional
                    hint="For example England and Wales"
                  >
                    {(control) => (
                      <Input
                        {...control}
                        value={values.service}
                        onChange={(event) => set("service", event.target.value)}
                        readOnly={nameLocked}
                        maxLength={200}
                        autoComplete="off"
                      />
                    )}
                  </Field>
                  <div className="space-y-1.5">
                    <Field
                      id={STAGE_ID}
                      label="Who sees it"
                      hint="Draft: only its administrators. Test: its test group too (chosen in People). Live: everyone with a role there."
                    >
                      {(control) => (
                        <Select
                          value={values.stage}
                          disabled={nameLocked}
                          onValueChange={(next) => {
                            set("stage", next as JurisdictionStage);
                            clear("signOff");
                          }}
                        >
                          <SelectTrigger {...control}>
                            <SelectValue />
                          </SelectTrigger>
                          <SelectContent>
                            {(["draft", "test", "live"] as const).map((s) => (
                              <SelectItem key={s} value={s}>
                                {STAGE_WORDS[s]}
                              </SelectItem>
                            ))}
                          </SelectContent>
                        </Select>
                      )}
                    </Field>
                    {stage === "live" && stored.sign_off ? (
                      <p className={`text-sm ${MUTED}`}>
                        {signedOffText(stored.sign_off)}.
                      </p>
                    ) : null}
                  </div>
                </>
              ) : null}
              <div className="flex flex-col gap-3 sm:col-span-2">
                <CheckRow
                  id="jurisdiction-enabled"
                  label="Enabled"
                  checked={values.enabled}
                  disabled={nameLocked}
                  onChange={(next) => set("enabled", next)}
                />
                <CheckRow
                  id="jurisdiction-recordings"
                  label="Uses hearing recordings"
                  hint="Judges can upload recordings and get transcripts."
                  checked={values.recordings}
                  onChange={(next) => set("recordings", next)}
                />
              </div>
              {nameLocked ? (
                <p className={`text-sm sm:col-span-2 ${MUTED}`}>
                  Only a super administrator can change the name, the display
                  name, the service, who sees it, or whether it is on. Hearing
                  recordings and screen wording are yours to change.
                </p>
              ) : null}

              {goingLive ? (
                <fieldset className="m-0 min-w-0 border-0 p-0 sm:col-span-2">
                  <legend className="mb-1.5 p-0 text-[13px] font-semibold">
                    Sign-off to go live
                  </legend>
                  <p className={`mb-3 text-sm ${MUTED}`}>
                    Switching it on for everyone needs the service lead’s
                    sign-off.
                  </p>
                  <div className="flex max-w-[420px] flex-col gap-3">
                    <Field
                      id={idFor("signOff")}
                      label="Service lead who signed it off"
                      error={errors.signOff}
                    >
                      {(control) => (
                        <Input
                          {...control}
                          value={values.signOffName}
                          onChange={(event) => {
                            set("signOffName", event.target.value);
                            clear("signOff");
                          }}
                          maxLength={200}
                          autoComplete="off"
                        />
                      )}
                    </Field>
                    <CheckRow
                      id="jurisdiction-sign-off-confirmed"
                      label="The service lead has signed this off"
                      checked={values.signOffConfirmed}
                      onChange={(next) => {
                        set("signOffConfirmed", next);
                        clear("signOff");
                      }}
                    />
                  </div>
                </fieldset>
              ) : null}
            </div>

            <hr className="my-5 border-[color:var(--bn-border,hsl(var(--border)))]" />
            <WordingFieldset
              values={values}
              onChange={setSetting}
              idFor={idFor}
              errors={errors}
              showExample={newSettings}
            />
            <RequiredWordingDetails
              keys={requiredKeys}
              descriptions={wordingKeys}
              wording={values.wording}
              onChange={setWording}
              open={wordingOpen}
              onOpenChange={setWordingOpen}
            />
          </div>
        </div>

        <WordingMapPanel
          code={code}
          wordingKeys={wordingKeys}
          stored={stored.settings?.wording ?? {}}
        />

        <div className="mt-5 flex flex-wrap justify-end gap-3">
          <Button
            type="button"
            variant="outline"
            disabled={saving || !dirty}
            onClick={discard}
          >
            Discard changes
          </Button>
          <Button ref={saveButton} type="submit" disabled={saving}>
            {saving ? (
              <Loader2
                aria-hidden="true"
                className="animate-spin motion-reduce:animate-none"
              />
            ) : null}
            Save
          </Button>
        </div>
        <p role="status" className="sr-only">
          {saving ? `Saving ${code}…` : ""}
        </p>
      </form>

      <ConfirmDialog
        open={confirmDown}
        onOpenChange={setConfirmDown}
        title={down.title}
        description={down.body}
        confirmLabel={down.confirm}
        cancelLabel="Keep it live"
        destructive
        onConfirm={() => save()}
      />

      {canAssign ? (
        <div className="mt-6">
          <RoleHolders
            key={code}
            role={JURISDICTION_ADMINISTRATOR}
            jurisdiction={code}
            headingId={ADMINISTRATORS_HEADING_ID}
            heading={`Administrators of ${code}`}
            caption={`Administrators of ${code}`}
            intro="They add users, give and remove judge and legal text manager roles, approve requests and manage templates. They can’t change these settings or appoint other administrators. You can appoint yourself."
            noun="administrator"
            removeDescription={() =>
              `They’ll no longer be able to manage ${stored.name}.`
            }
            offerSelf
            onChanged={() => {
              // What is still missing (an administrator) changed: read the row again, and take
              // only that, never its version (the edits here started from another).
              void fetchAdminJurisdictions().then(
                (rows) => {
                  const fresh = rows.find((item) => item.code === code);
                  if (fresh) {
                    setStored((current) => ({
                      ...current,
                      problems: fresh.problems,
                      member_count: fresh.member_count,
                    }));
                  }
                },
                () => undefined
              );
            }}
          />
        </div>
      ) : null}

      <JurisdictionHistoryDrawer
        open={historyOpen}
        onClose={() => onHistoryOpenChange(false)}
        jurisdiction={stored}
        version={baseVersion}
        wordingKeys={wordingKeys}
        unsaved={dirty}
        busy={saving}
        returnFocusRef={historyButton}
        onRestored={(restored, number) => {
          adopt(restored);
          setStatus(`${code} is back to version ${number}.`);
        }}
      />
    </>
  );
}

function CheckRow({
  id,
  label,
  hint,
  checked,
  disabled,
  onChange,
}: {
  id: string;
  label: string;
  hint?: string;
  checked: boolean;
  disabled?: boolean;
  onChange: (next: boolean) => void;
}) {
  return (
    <div className="flex items-start gap-2.5">
      <Checkbox
        id={id}
        checked={checked}
        disabled={disabled}
        aria-describedby={hint ? `${id}-hint` : undefined}
        onCheckedChange={(value) => onChange(value === true)}
        className="mt-0 size-6"
      />
      <div>
        <Label htmlFor={id}>{label}</Label>
        {hint ? (
          <p id={`${id}-hint`} className={`text-[12.5px] ${SUBTLE}`}>
            {hint}
          </p>
        ) : null}
      </div>
    </div>
  );
}
