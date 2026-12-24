"use client";

import { Field } from "@/components/ui/field";
import { Textarea } from "@/components/ui/textarea";

/**
 * "Still required until the screens move" (BD-22-10; spec section 3, risk 11): the old screen
 * wording keys the API still wants before a jurisdiction can leave Draft (`REQUIRED_WORDING_KEYS`
 * in the API's `domain/jurisdictions.py`, less the case reference name, which has its own field).
 * Until manageother-23 removes them they can be set nowhere else, and without this a Draft made
 * through Manage Add could never be moved to Test.
 *
 * A collapsed `details` that opens by itself while the API lists a problem for them (or when a
 * checklist link points here). Plain text fields with the API's own description as the label.
 * Nothing here blocks a save: the API says what is missing when the stage moves.
 */

const MUTED = "text-[color:var(--bn-text-2,hsl(var(--muted-foreground)))]";

export const requiredWordingId = (key: string) => `jurisdiction-wording-${key}`;

export function RequiredWordingDetails({
  keys,
  descriptions,
  wording,
  onChange,
  open,
  onOpenChange,
}: {
  /** The old keys to offer (`requiredWordingKeys`). Nothing is rendered for none. */
  keys: readonly string[];
  /** `GET /admin/jurisdictions/wording-keys`: key to description. */
  descriptions: Record<string, string>;
  wording: Record<string, string>;
  onChange: (key: string, value: string) => void;
  open: boolean;
  onOpenChange: (open: boolean) => void;
}) {
  if (keys.length === 0) return null;
  return (
    <details
      data-slot="required-wording"
      className="mt-5"
      open={open}
      onToggle={(event) => onOpenChange(event.currentTarget.open)}
    >
      <summary className="min-h-6 cursor-pointer font-semibold">
        Still required until the screens move
      </summary>
      <p className={`mb-4 mt-2 max-w-[660px] text-sm ${MUTED}`}>
        These screen texts are still read by the screens that have not moved to
        the settings above, and a jurisdiction needs them before it can leave
        Draft. They go away once every screen has moved.
      </p>
      <div className="grid gap-4">
        {keys.map((key) => (
          <Field
            key={key}
            id={requiredWordingId(key)}
            label={descriptions[key] ?? key}
            hint={<span className="font-mono text-xs">{key}</span>}
          >
            {(control) => (
              <Textarea
                {...control}
                value={wording[key] ?? ""}
                onChange={(event) => onChange(key, event.target.value)}
                maxLength={500}
                rows={2}
              />
            )}
          </Field>
        ))}
      </div>
    </details>
  );
}
