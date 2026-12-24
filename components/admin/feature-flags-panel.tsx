"use client";

import { Loader2, TriangleAlert } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Switch } from "@/components/ui/switch";
import { ADMIN_FLAGS_HREF, useAfterRedesignSaved } from "@/hooks/use-redesign-switch";
import {
  type FeatureFlag,
  fetchFeatureFlags,
  setFeatureFlag,
} from "@/lib/admin-feature-flags-api";
import { errorMessage } from "@/lib/admin-request";
import { REDESIGN_FLAG } from "@/lib/flags/redesign-flags";
import { takeFlash } from "@/lib/manage/flash";
import {
  flagChangeMessage,
  flagConfirmText,
  flagLabel,
  REDESIGN_DESCRIPTION,
} from "@/lib/manage/flag-names";
import { toast } from "@/lib/toast";
import { useRuntimeFlags } from "@/providers/runtime-flags";

/**
 * Admin > Feature flags (DIAAT-392; `feature_flags.manage`): the system-wide
 * switches, each with what it does. A change is stored and audited by the API,
 * and reaches everyone's screens the next time they load the flags, with no
 * redeploy.
 *
 * DIAAT-547: when the API lists the redesign switch (`redesign`), a "Redesign" section comes first
 * with that one switch (its readable name, like the Manage page), then "Other feature flags" with the
 * rest under their keys as before. There is nothing about the individual pieces of the redesign: they
 * follow the switch. Every change to the redesign switch asks first, and turning it ON takes the person
 * to the Feature flags page of Manage, where the switch now is (hooks/use-redesign-switch.ts). An API
 * without the switch gets the one flat list it had.
 */

function formatTime(timestamp: string | null): string {
  if (!timestamp) return "";
  const parsed = new Date(timestamp);
  return Number.isNaN(parsed.getTime())
    ? timestamp
    : parsed.toLocaleString("en-GB", {
        day: "numeric",
        month: "short",
        year: "numeric",
        hour: "2-digit",
        minute: "2-digit",
      });
}

/** Why a flag that is on does nothing, or null when it takes effect (or the API does not say). */
function noEffectNote(flag: FeatureFlag, flags: FeatureFlag[]): string | null {
  if (!flag.value || flag.in_effect !== false) return null;
  const off = (flag.requires ?? []).filter(
    (name) => !flags.some((other) => other.name === name && other.value)
  );
  if (off.length === 0) return "No effect: a flag it depends on is off.";
  const names = off.join(" and ");
  return `No effect until ${names} ${off.length === 1 ? "is" : "are"} turned on.`;
}

interface RowProps {
  flag: FeatureFlag;
  flags: FeatureFlag[];
  busy: boolean;
  /** In the "Redesign" section the readable name leads and the key follows; other rows show the key alone. */
  readable: boolean;
  onToggle: (flag: FeatureFlag, value: boolean) => void;
}

function FlagRow({ flag, flags, busy, readable, onToggle }: RowProps) {
  const labelId = `flag-${flag.name}`;
  const descId = `${labelId}-description`;
  const note = noEffectNote(flag, flags);
  const noteId = `flag-${flag.name}-note`;
  const isRedesign = flag.name === REDESIGN_FLAG;
  const description =
    flag.description || (isRedesign ? REDESIGN_DESCRIPTION : "");
  const describedBy =
    [readable ? descId : null, note ? noteId : null].filter(Boolean).join(" ") ||
    undefined;
  const sw = (
    <Switch
      aria-labelledby={labelId}
      aria-describedby={describedBy}
      checked={flag.value}
      disabled={busy}
      onCheckedChange={isRedesign ? undefined : (value) => onToggle(flag, value)}
    />
  );
  return (
    <li data-flag={flag.name} className="flex items-start justify-between gap-4 p-4">
      <div className="space-y-1">
        {readable ? (
          <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
            <h4 id={labelId} className="font-medium">
              {flagLabel(flag.name)}
            </h4>
            <span className="font-mono text-xs text-muted-foreground">{flag.name}</span>
          </div>
        ) : (
          <p id={labelId} className="font-medium">
            {flag.name}
          </p>
        )}
        <p id={readable ? descId : undefined} className="text-sm text-muted-foreground">
          {description}
        </p>
        {flag.updated_at && (
          <p className="text-xs text-muted-foreground">
            Last changed {formatTime(flag.updated_at)}
            {flag.updated_by ? ` by ${flag.updated_by}` : ""}
          </p>
        )}
        {note && (
          <p id={noteId} className="flex items-center gap-1 text-sm text-amber-800 dark:text-amber-300">
            <TriangleAlert className="size-4 shrink-0" aria-hidden />
            {note}
          </p>
        )}
      </div>
      <div className="flex items-center gap-2">
        <span className="text-sm">{flag.value ? "On" : "Off"}</span>
        {isRedesign ? (
          // The redesign changes what everyone sees, so it asks first; focus returns to the switch.
          <ConfirmDialog
            title={`Turn ${flag.value ? "off" : "on"} “${flagLabel(flag.name)}”?`}
            description={flagConfirmText(flag.name, !flag.value)}
            confirmLabel={flag.value ? "Turn off" : "Turn on"}
            destructive={flag.value}
            onConfirm={() => onToggle(flag, !flag.value)}
            trigger={sw}
          />
        ) : (
          sw
        )}
      </div>
    </li>
  );
}

export function FeatureFlagsPanel() {
  const [flags, setFlags] = useState<FeatureFlag[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState<string | null>(null);
  const [status, setStatus] = useState("");
  const { reload } = useRuntimeFlags();
  const afterRedesignSaved = useAfterRedesignSaved();

  // A message left by the page that sent us here (the redesign was turned off on Manage).
  useEffect(() => {
    const arrived = takeFlash(ADMIN_FLAGS_HREF);
    if (arrived) setStatus(arrived);
  }, []);

  const load = useCallback(async () => {
    setError(null);
    try {
      setFlags(await fetchFeatureFlags());
    } catch (err) {
      setError(errorMessage(err));
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function toggle(flag: FeatureFlag, value: boolean) {
    setSaving(flag.name);
    try {
      setFlags(await setFeatureFlag(flag.name, value));
    } catch (err) {
      // Nothing was saved: stay here, with the switch where the API has it, and say why.
      const message = errorMessage(err);
      setStatus(message);
      toast.error(message);
      setSaving(null);
      return;
    }
    // The redesign switch is named in words; every other flag keeps its key, as it always has.
    const message = flagChangeMessage(
      flag.name,
      flag.name === REDESIGN_FLAG ? flagLabel(flag.name) : flag.name,
      value
    );
    setStatus(message);
    toast.success(message);
    if (flag.name === REDESIGN_FLAG) afterRedesignSaved(value);
    else void reload();
    setSaving(null);
  }

  const redesign = flags?.find((flag) => flag.name === REDESIGN_FLAG);
  const row = (flag: FeatureFlag, readable: boolean) => (
    <FlagRow
      key={flag.name}
      flag={flag}
      flags={flags ?? []}
      busy={saving !== null}
      readable={readable}
      onToggle={(f, value) => void toggle(f, value)}
    />
  );

  return (
    <div className="mx-auto max-w-3xl space-y-4">
      <div>
        <h2 className="text-xl font-semibold">Feature flags</h2>
        <p className="text-sm text-muted-foreground">
          Switches for the whole service. A change applies without a new release,
          and reaches people the next time their page loads.
        </p>
      </div>
      <p role="status" className="min-h-5 text-sm">
        {status}
      </p>
      {error ? (
        <div role="alert" className="py-4 text-destructive">
          <p>{error}</p>
          <Button variant="outline" size="sm" className="mt-2" onClick={() => void load()}>
            Retry
          </Button>
        </div>
      ) : flags === null ? (
        <div className="flex justify-center py-8" role="status">
          <Loader2 className="h-6 w-6 animate-spin text-muted-foreground" aria-hidden />
          <span className="sr-only">Loading flags</span>
        </div>
      ) : flags.length === 0 ? (
        <p className="py-4 text-sm text-muted-foreground">There are no flags.</p>
      ) : !redesign ? (
        <ul className="divide-y rounded-md border">{flags.map((flag) => row(flag, false))}</ul>
      ) : (
        <>
          <section aria-labelledby="flag-group-redesign" className="space-y-2">
            <h3 id="flag-group-redesign" className="text-base font-semibold">
              Redesign
            </h3>
            <ul aria-label="Redesign" className="divide-y rounded-md border">
              {row(redesign, true)}
            </ul>
          </section>
          {flags.length > 1 ? (
            <section aria-labelledby="flag-group-other" className="space-y-2">
              <h3 id="flag-group-other" className="text-base font-semibold">
                Other feature flags
              </h3>
              <ul aria-label="Other feature flags" className="divide-y rounded-md border">
                {flags.filter((flag) => flag !== redesign).map((flag) => row(flag, false))}
              </ul>
            </section>
          ) : null}
        </>
      )}
    </div>
  );
}
