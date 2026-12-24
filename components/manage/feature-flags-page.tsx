"use client";

import { Loader2 } from "lucide-react";
import { useCallback, useEffect, useState } from "react";
import { Button } from "@/components/ui/button";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";
import { Notice } from "@/components/ui/notice";
import { Switch } from "@/components/ui/switch";
import {
  MANAGE_FLAGS_HREF,
  useAfterRedesignSaved,
} from "@/hooks/use-redesign-switch";
import {
  type FeatureFlag,
  fetchFeatureFlags,
  setFeatureFlag,
} from "@/lib/admin-feature-flags-api";
import { errorMessage } from "@/lib/admin-request";
import { REDESIGN_FLAG } from "@/lib/flags/redesign-flags";
import {
  dependencyNote,
  flagChangeMessage,
  flagConfirmText,
  flagLabel,
  REDESIGN_DESCRIPTION,
} from "@/lib/manage/flag-names";
import { takeFlash } from "@/lib/manage/flash";
import { toast } from "@/lib/toast";
import { useRuntimeFlags } from "@/providers/runtime-flags";

/**
 * Manage > Feature flags (DIAAT-564 M-13, S-6.13; P:4262-4272). The re-skin of the live Admin
 * panel (`components/admin/feature-flags-panel.tsx`, DIAAT-392, kept as it is while the
 * redesign_manage flag is off): the same API calls and rules, with a readable name beside
 * the key, the API's description, when it last changed, a dependency notice (DIAAT-433), and
 * a confirm before a switch changes, because it changes BenchNotes for every user.
 *
 * DIAAT-547: the one redesign switch (`redesign`) comes first, in its own "Redesign" section, then the other
 * flags in "Other feature flags". There is no row, state word or note about any individual piece of the
 * redesign: the pieces follow the switch. An API from before the switch sends no such flag and gets the one
 * list it had. Turning the switch off takes the person to the Feature flags tab of the live Admin page
 * (the Manage pages exist only while the redesign is on), with a message that it is off
 * (hooks/use-redesign-switch.ts).
 *
 * The page's `h1` ("Feature flags") belongs to `ManageSectionPage`. With the Redesign section the sections'
 * names are `h2` and each flag's name `h3`; with one list each flag's name is an `h2`.
 */

function formatTime(timestamp: string): string {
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

/** "Last changed 5 Nov 2026, 12:00 by someone", or "Never changed" when the API has no change. */
function lastChanged(flag: FeatureFlag): string {
  if (!flag.updated_at) return "Never changed";
  return `Last changed ${formatTime(flag.updated_at)}${
    flag.updated_by ? ` by ${flag.updated_by}` : ""
  }`;
}

interface RowProps {
  flag: FeatureFlag;
  flags: FeatureFlag[];
  saving: boolean;
  headingLevel: 2 | 3;
  onChange: (key: string, value: boolean) => void;
}

function FlagRow({ flag, flags, saving, headingLevel, onChange }: RowProps) {
  const Heading = headingLevel === 2 ? "h2" : "h3";
  const labelId = `flag-${flag.name}`;
  const descId = `${labelId}-description`;
  const noteId = `${labelId}-note`;
  const note = dependencyNote(flag, flags);
  const description =
    flag.description ||
    (flag.name === REDESIGN_FLAG ? REDESIGN_DESCRIPTION : "");
  const describedBy = [descId, note ? noteId : null].filter(Boolean).join(" ");
  return (
    <li
      data-flag={flag.name}
      className="flex items-start justify-between gap-4 p-4"
    >
      <div className="min-w-0 space-y-1">
        <div className="flex flex-wrap items-baseline gap-x-3 gap-y-1">
          <Heading id={labelId} className="text-[15px] font-semibold">
            {flagLabel(flag.name)}
          </Heading>
          <span className="font-mono text-xs text-muted-foreground">
            {flag.name}
          </span>
        </div>
        <p id={descId} className="text-sm text-muted-foreground">
          {description}
        </p>
        {note ? (
          <Notice
            id={noteId}
            variant="amber"
            className="px-2.5 py-2 forced-colors:border forced-colors:border-[CanvasText]"
          >
            {note}
          </Notice>
        ) : null}
        <p className="text-xs text-muted-foreground">{lastChanged(flag)}</p>
      </div>
      <div className="flex shrink-0 items-center gap-2">
        <span className="text-sm" aria-hidden="true">
          {flag.value ? "On" : "Off"}
        </span>
        {/* The switch is the confirm's trigger, so focus returns to it. */}
        <ConfirmDialog
          title={`Turn ${flag.value ? "off" : "on"} “${flagLabel(flag.name)}”?`}
          description={flagConfirmText(flag.name, !flag.value)}
          confirmLabel={flag.value ? "Turn off" : "Turn on"}
          destructive={flag.value}
          onConfirm={() => onChange(flag.name, !flag.value)}
          trigger={
            <Switch
              aria-labelledby={labelId}
              aria-describedby={describedBy}
              checked={flag.value}
              disabled={saving}
            />
          }
        />
      </div>
    </li>
  );
}

const LIST_CLASS = "divide-y rounded-lg border bg-card";

/** The redesign switch first in its own "Redesign" section, then every other flag; one list without it. */
function FlagGroups({
  flags,
  saving,
  onChange,
}: {
  flags: FeatureFlag[];
  saving: boolean;
  onChange: (key: string, value: boolean) => void;
}) {
  const redesign = flags.find((flag) => flag.name === REDESIGN_FLAG);
  if (!redesign) {
    return (
      <ul aria-label="Feature flags" className={LIST_CLASS}>
        {flags.map((flag) => (
          <FlagRow
            key={flag.name}
            flag={flag}
            flags={flags}
            saving={saving}
            headingLevel={2}
            onChange={onChange}
          />
        ))}
      </ul>
    );
  }
  const others = flags.filter((flag) => flag !== redesign);
  return (
    <>
      <section aria-labelledby="flag-group-redesign" className="space-y-2">
        <h2 id="flag-group-redesign" className="text-base font-semibold">
          Redesign
        </h2>
        <ul aria-label="Redesign" className={LIST_CLASS}>
          <FlagRow
            flag={redesign}
            flags={flags}
            saving={saving}
            headingLevel={3}
            onChange={onChange}
          />
        </ul>
      </section>
      {others.length > 0 ? (
        <section aria-labelledby="flag-group-other" className="space-y-2">
          <h2 id="flag-group-other" className="text-base font-semibold">
            Other feature flags
          </h2>
          <ul aria-label="Other feature flags" className={LIST_CLASS}>
            {others.map((flag) => (
              <FlagRow
                key={flag.name}
                flag={flag}
                flags={flags}
                saving={saving}
                headingLevel={3}
                onChange={onChange}
              />
            ))}
          </ul>
        </section>
      ) : null}
    </>
  );
}

export function FeatureFlagsPage() {
  const [flags, setFlags] = useState<FeatureFlag[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [status, setStatus] = useState("");
  const { reload } = useRuntimeFlags();
  const afterRedesignSaved = useAfterRedesignSaved();

  // A message left by the page that sent us here (the redesign was turned on in Admin).
  useEffect(() => {
    const arrived = takeFlash(MANAGE_FLAGS_HREF);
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

  async function change(key: string, value: boolean) {
    const label = flagLabel(key);
    setSaving(true);
    setStatus("");
    try {
      setFlags(await setFeatureFlag(key, value));
    } catch (err) {
      // Nothing was saved: stay on the page, with the switch where the API has it, and say why.
      const message = errorMessage(err);
      setStatus(message);
      toast.error(message);
      setSaving(false);
      return;
    }
    const message = flagChangeMessage(key, label, value);
    setStatus(message);
    toast.success(message);
    if (key === REDESIGN_FLAG) afterRedesignSaved(value);
    else void reload();
    setSaving(false);
  }

  return (
    <div className="max-w-3xl space-y-4">
      <p className="text-sm text-muted-foreground">
        Switches for the whole service. Changes apply without a release, the
        next time someone loads a page.
      </p>
      <p role="status" className="min-h-5 text-sm">
        {status}
      </p>
      {error ? (
        <div role="alert" className="py-4 text-destructive">
          <p>{error}</p>
          <Button
            variant="outline"
            size="sm"
            className="mt-2"
            onClick={() => void load()}
          >
            Retry
          </Button>
        </div>
      ) : flags === null ? (
        <div className="flex justify-center py-8" role="status">
          <Loader2
            className="h-6 w-6 animate-spin text-muted-foreground motion-reduce:animate-none"
            aria-hidden
          />
          <span className="sr-only">Loading flags</span>
        </div>
      ) : flags.length === 0 ? (
        <p className="py-4 text-sm text-muted-foreground">
          There are no flags.
        </p>
      ) : (
        <FlagGroups
          flags={flags}
          saving={saving}
          onChange={(key, value) => change(key, value)}
        />
      )}
    </div>
  );
}
