/**
 * Where each of today's 16 screen-wording keys went (DIAAT-564, M-8, S-6.12, D36), for the
 * "What happened to “Screen wording”?" panel on Manage > Jurisdictions > Edit.
 *
 * `WORDING_MAP` is the prototype's `MAP` (P:4056-4065), copied exactly: the first word is the
 * badge and the second is the one-line explanation (blank for some). The explanations describe
 * the end state, so the panel carries a leading note until each screen has moved
 * (`SETTINGS_CUTOVER_SHIPPED`).
 *
 * The rows themselves come from the API's key list (`GET /admin/jurisdictions/wording-keys`),
 * so a key the API has dropped or added is not invented here.
 */

export type WordingFate =
  | "Fixed text"
  | "Generated"
  | "Removed"
  | "Case reference"
  | "What to do if dictation stops";

export const WORDING_MAP: Readonly<
  Record<string, readonly [WordingFate, string]>
> = {
  "home.intro": ["Fixed text", "Today has the same introduction everywhere"],
  "help.subtitle": [
    "Fixed text",
    "Help is shared. This is where “Subtitle ET” came from",
  ],
  "nav.recordings": [
    "Removed",
    "Navigation is the same everywhere: Hearings, Transcript",
  ],
  "records.column_title": [
    "Case reference",
    "The list’s column is the case reference setting",
  ],
  "records.column_type": ["Removed", "The list shows each hearing’s template"],
  "records.search_placeholder": [
    "Generated",
    "“Search by {case reference} or party”",
  ],
  "records.search_hint": [
    "Fixed text",
    "Text only screen readers hear shouldn’t be editable, so it can be tested",
  ],
  "records.filter_label": ["Fixed text", "Same reason, screen readers only"],
  "records.filter_placeholder": ["Fixed text", ""],
  "records.filter_all": ["Fixed text", "“All hearing types”"],
  "records.no_match": ["Fixed text", ""],
  "records.open": ["Fixed text", "“Open”"],
  "records.rename_hint": ["Fixed text", ""],
  "records.no_transcript": ["Fixed text", ""],
  "autosave.record_name": [
    "Generated",
    "Save messages name the hearing by its case reference",
  ],
  "alerts.speech_lost_guidance": [
    "What to do if dictation stops",
    "Now a named setting",
  ],
};

/**
 * True once manageother-23 (the cutover) has shipped in the environment: every screen reads the
 * new settings, so the panel's leading note goes. manageother-23 flips this and then removes
 * the note with it (spec: "the mapping-panel note").
 */
export const SETTINGS_CUTOVER_SHIPPED = false;

/** The note above the table until then. */
export const CUTOVER_NOTE =
  "These changes take effect as each screen moves to the new settings.";

/** The badge look for a fate: Removed is plain, Fixed text an outline, the rest blue (P:4186). */
export function fateVariant(fate: WordingFate): "neutral" | "outline" | "blue" {
  if (fate === "Removed") return "neutral";
  if (fate === "Fixed text") return "outline";
  return "blue";
}
