"use client";

import { Loader2 } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import type React from "react";
import { useCallback, useEffect, useState } from "react";
import {
  JURISDICTIONS_HREF,
  jurisdictionHref,
} from "@/components/manage/jurisdictions/jurisdictions-list-page";
import { WordingFieldset } from "@/components/manage/jurisdictions/wording-fieldset";
import { LoadingState } from "@/components/states";
import { Button } from "@/components/ui/button";
import { Checkbox } from "@/components/ui/checkbox";
import { ErrorSummary } from "@/components/ui/error-summary";
import { Field } from "@/components/ui/field";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Notice } from "@/components/ui/notice";
import { useFieldErrors } from "@/hooks/use-field-errors";
import { useJurisdictionSwitchGuard } from "@/hooks/use-jurisdiction-switch-guard";
import { useLeaveGuard } from "@/hooks/use-leave-guard";
import { usePageTitle } from "@/hooks/use-page-title";
import { describeRefusal } from "@/lib/access/refusal-messages";
import {
  type AdminJurisdiction,
  fetchAdminJurisdictions,
  saveJurisdiction,
} from "@/lib/admin-jurisdictions-api";
import { setFlash } from "@/lib/manage/flash";
import {
  EMPTY_SETTINGS,
  listSettingsSupported,
  type SettingsField,
  type SettingsValues,
  settingsToSend,
  validateSettings,
} from "@/lib/manage/jurisdiction-settings";
import {
  addedMessage,
  type NewJurisdictionField,
  stagesSupported,
  validateNewJurisdiction,
} from "@/lib/manage/jurisdictions";
import { toast } from "@/lib/toast";
import { useAccess } from "@/providers/access";

/**
 * Manage > Jurisdictions > Add a jurisdiction (M-6, S-6.12; P:4099-4151). The re-skin of the
 * live panel's add form, with the same call: `PUT /admin/jurisdictions/<CODE>` with an empty
 * `version`, which the API refuses (409) if the code exists. A new jurisdiction is a Draft
 * and enabled (the API's `put_jurisdiction`), whatever the page sends.
 *
 * The "Wording" fieldset (manageother-22: what a case reference is called, an example, what to
 * do if dictation stops) sits after the about fields. The case reference name is required
 * here, as a blocking error (P:4127); the other two are optional. The settings are sent as the
 * new keys to an API that has them and as the old wording keys they replace to one that has
 * not (`listSettingsSupported`).
 *
 * Not here:
 * - party names and Welsh are not offered (D11, D12, D36);
 * - the prototype's decision-template choice: the live API retired it (`RETIRED_SETTINGS`);
 * - the page's `h1` and the page title are this page's own, not the section's
 *   (`ManageSectionPage` does not draw its heading for this page).
 *
 * Validation is on submit (AC-X7): an error summary that takes focus, one inline error per
 * field, and "Error: " in the tab title. The button is never disabled to stop a submit.
 *
 * On success it goes to the new jurisdiction's Edit page, whose `h1` takes focus
 * (`RouteFocus`), and says "{CODE} added as a Draft. Appoint its administrators next." in a
 * toast and in the page's status line (`setFlash`, `FlashStatus`).
 */

type Field_ = NewJurisdictionField | SettingsField;
const ORDER: readonly Field_[] = [
  "code",
  "name",
  "caseReferenceName",
  "caseReferenceExample",
  "dictationStopGuidance",
];

const LEAVE_MESSAGE =
  "Leave without adding the jurisdiction? What you typed will be lost.";

const MUTED = "text-[color:var(--bn-text-2,hsl(var(--muted-foreground)))]";

function Breadcrumb() {
  return (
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
  );
}

export function JurisdictionAddPage() {
  const { can } = useAccess();
  const canCreate = can("jurisdiction.create");
  const router = useRouter();
  const [existing, setExisting] = useState<AdminJurisdiction[] | null>(null);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [formErrors, setFormErrors] = useState(false);

  const load = useCallback(async () => {
    setLoadError(null);
    try {
      setExisting(await fetchAdminJurisdictions());
    } catch (err) {
      setLoadError(describeRefusal(err));
    }
  }, []);

  useEffect(() => {
    if (canCreate) void load();
  }, [canCreate, load]);

  // One Shell for every state, so the `h1` is the same node while the list loads, fails and
  // arrives: `RouteFocus` focuses the first `h1` once, on arrival, and a root that changed type
  // would replace it and drop focus to the body (WCAG 2.4.3).
  let body: React.ReactNode;
  if (!canCreate) {
    body = <NotAllowedBody />;
  } else if (loadError) {
    body = (
      <div role="alert" className="space-y-2 text-destructive">
        <p>{loadError}</p>
        <Button type="button" variant="outline" onClick={() => void load()}>
          Try again
        </Button>
      </div>
    );
  } else if (existing === null) {
    body = <LoadingState label="Loading…" lines={4} />;
  } else {
    body = (
      <AddForm
        existing={existing}
        onExisting={setExisting}
        onErrors={setFormErrors}
        goTo={(code) => router.push(jurisdictionHref(code))}
      />
    );
  }
  return <Shell error={formErrors}>{body}</Shell>;
}

/** The heading block (and the tab title, "Error: " in front while the form shows errors), so every state has the same top of page and the same `h1` node. */
function Shell({
  children,
  error = false,
}: {
  children: React.ReactNode;
  error?: boolean;
}) {
  usePageTitle("Add a jurisdiction", { error });
  return (
    <div className="max-w-[860px]">
      <Breadcrumb />
      <h1
        tabIndex={-1}
        className="text-2xl font-semibold tracking-tight focus:outline-none"
      >
        Add a jurisdiction
      </h1>
      <div className="mt-5">{children}</div>
    </div>
  );
}

function NotAllowedBody() {
  return (
    <>
      <Notice variant="amber">
        You don’t have permission to add a jurisdiction.
      </Notice>
      <p className="mt-4">
        <Button asChild variant="outline">
          <Link href={JURISDICTIONS_HREF}>Back to Jurisdictions</Link>
        </Button>
      </p>
    </>
  );
}

function AddForm({
  existing,
  onExisting,
  onErrors,
  goTo,
}: {
  existing: AdminJurisdiction[];
  onExisting: (list: AdminJurisdiction[]) => void;
  /** Whether the form shows errors, for the tab title the Shell sets. */
  onErrors: (hasErrors: boolean) => void;
  goTo: (code: string) => void;
}) {
  const staged = stagesSupported(existing);
  const newSettings = listSettingsSupported(existing);
  const [code, setCode] = useState("");
  const [name, setName] = useState("");
  const [displayName, setDisplayName] = useState("");
  const [service, setService] = useState("");
  const [recordings, setRecordings] = useState(false);
  const [settings, setSettings] = useState<SettingsValues>(EMPTY_SETTINGS);
  const [saving, setSaving] = useState(false);
  const [done, setDone] = useState(false);
  const [problem, setProblem] = useState<string | null>(null);
  const { errors, idFor, show, clear, summary, attempt, hasErrors } =
    useFieldErrors<Field_>(ORDER);
  useEffect(() => {
    onErrors(hasErrors);
    return () => onErrors(false);
  }, [hasErrors, onErrors]);

  // Typed work nothing would bring back: ask before a link, a reload or closing the tab
  // takes it away, and stop a jurisdiction switch (which reloads the tab) as the live form did.
  const dirty = Boolean(
    code ||
      name ||
      displayName ||
      service ||
      recordings ||
      settings.caseReferenceName ||
      settings.caseReferenceExample ||
      settings.dictationStopGuidance
  );
  const unsaved = dirty && !done;
  useLeaveGuard(unsaved, LEAVE_MESSAGE, { beforeUnload: true, history: false });
  useJurisdictionSwitchGuard({ busy: saving, unsaved });

  async function submit(event: React.FormEvent) {
    event.preventDefault();
    if (saving) return;
    setProblem(null);
    const found: Partial<Record<Field_, string>> = {
      ...validateNewJurisdiction({ code, name }, existing),
      ...validateSettings(settings, { requireName: true }),
    };
    show(found);
    if (Object.keys(found).length > 0) return;

    const upper = code.trim().toUpperCase();
    setSaving(true);
    try {
      const saved = await saveJurisdiction(upper, {
        name: name.trim(),
        // Only to an API that knows them: an older one would ignore them, and "Draft" would
        // not be true (it is live for its members as soon as it is enabled).
        ...(staged
          ? {
              display_name: displayName.trim(),
              service: service.trim(),
              stage: "draft" as const,
            }
          : {}),
        enabled: true,
        settings: {
          ...settingsToSend(settings, {}, newSettings),
          features: { hearing_recordings: recordings },
        },
        version: "",
      });
      const message = addedMessage(saved.code);
      setFlash(message, jurisdictionHref(saved.code));
      toast.success(message);
      setDone(true);
      goTo(saved.code);
    } catch (err) {
      const status = (err as { status?: number } | null)?.status;
      const text = describeRefusal(err, { savingJurisdiction: true });
      if (status === 409 && /already exists/i.test(text)) {
        // The API is the authority on codes: someone added it since the list was read.
        show({ code: `${upper} is already used by another jurisdiction` });
        void fetchAdminJurisdictions().then(onExisting, () => undefined);
      } else {
        setProblem(text);
        toast.error(text);
      }
    } finally {
      setSaving(false);
    }
  }

  return (
    <>
      <p className={`mb-5 max-w-[660px] ${MUTED}`}>
        {staged
          ? "It starts as a Draft, so only its administrators see it. Appoint them next, then move it to Test and Live when it’s ready."
          : "Give it a code and a name. It is live for its members as soon as it is enabled."}
      </p>
      <ErrorSummary errors={summary} focusKey={attempt} />
      {problem ? (
        <Notice variant="red" className="mb-4">
          {problem}
        </Notice>
      ) : null}
      <form
        noValidate
        onSubmit={(event) => void submit(event)}
        className="rounded-[var(--bn-r-lg,0.75rem)] border border-[color:var(--bn-border,hsl(var(--border)))] bg-[color:var(--bn-surface,hsl(var(--background)))] p-6"
      >
        <fieldset className="m-0 min-w-0 border-0 p-0">
          <legend className="mb-3 p-0">
            <h2 className="text-[17px] font-semibold">
              About the jurisdiction
            </h2>
          </legend>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field
              id={idFor("code")}
              label="Code"
              hint="Up to 16 letters or numbers, for example SSCS. You can’t change it later."
              error={errors.code}
            >
              {(control) => (
                <Input
                  {...control}
                  value={code}
                  onChange={(event) => {
                    setCode(event.target.value.toUpperCase());
                    clear("code");
                  }}
                  maxLength={16}
                  autoComplete="off"
                  spellCheck={false}
                />
              )}
            </Field>
            <Field
              id={idFor("name")}
              label="Name"
              hint="The full name, for example Social Security and Child Support"
              error={errors.name}
            >
              {(control) => (
                <Input
                  {...control}
                  value={name}
                  onChange={(event) => {
                    setName(event.target.value);
                    clear("name");
                  }}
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
                      value={displayName}
                      onChange={(event) => setDisplayName(event.target.value)}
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
                      value={service}
                      onChange={(event) => setService(event.target.value)}
                      maxLength={200}
                      autoComplete="off"
                    />
                  )}
                </Field>
              </>
            ) : null}
            <p className={`text-sm sm:col-span-2 ${MUTED}`}>
              Its decisions come from the Word templates its administrators
              upload, and its wording from its own content lists. Until it has a
              template, judges dictate one general section and copy the text
              out.
            </p>
            <div className="flex items-start gap-2.5 sm:col-span-2">
              <Checkbox
                id="add-jurisdiction-recordings"
                checked={recordings}
                onCheckedChange={(value) => setRecordings(value === true)}
                aria-describedby="add-jurisdiction-recordings-hint"
                className="mt-0 size-6"
              />
              <div>
                <Label htmlFor="add-jurisdiction-recordings">
                  Uses hearing recordings
                </Label>
                <p
                  id="add-jurisdiction-recordings-hint"
                  className="text-[12.5px] text-[color:var(--bn-text-3,hsl(var(--muted-foreground)))]"
                >
                  Judges can upload recordings and get transcripts.
                </p>
              </div>
            </div>
          </div>
        </fieldset>

        <hr className="my-6 border-[color:var(--bn-border,hsl(var(--border)))]" />
        <WordingFieldset
          values={settings}
          onChange={(field, value) => {
            setSettings((current) => ({ ...current, [field]: value }));
            clear(field);
          }}
          idFor={idFor}
          errors={errors}
          showExample={newSettings}
        />

        {staged ? (
          <Notice variant="blue" className="mt-6">
            It will be added as a <b>Draft</b> and <b>enabled</b>. Going Live
            needs an administrator, a case reference name and the service lead’s
            sign-off.
          </Notice>
        ) : null}

        <div className="mt-6 flex flex-wrap justify-end gap-3">
          <Button asChild variant="outline">
            <Link href={JURISDICTIONS_HREF}>Cancel</Link>
          </Button>
          <Button type="submit" disabled={saving}>
            {saving ? (
              <Loader2
                aria-hidden="true"
                className="animate-spin motion-reduce:animate-none"
              />
            ) : null}
            Add jurisdiction
          </Button>
        </div>
        <p role="status" className="sr-only">
          {saving ? "Adding the jurisdiction…" : ""}
        </p>
      </form>
    </>
  );
}
