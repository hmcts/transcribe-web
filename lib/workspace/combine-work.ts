/** A hearing's work as saved: the dictated sections, and the notes, the template and its answers. */
export interface SavedWork<Transcript = unknown, FormData = unknown> {
  transcript: Transcript;
  form_data: FormData;
}

type Fields = Record<string, unknown>;

const isFields = (value: unknown): value is Fields =>
  typeof value === "object" && value !== null && !Array.isArray(value);

/** Text that is equal for equal content: the API stores JSON, so its keys come back in its own order. */
export function contentOf(value: unknown): string {
  return (
    JSON.stringify(value, (_key, part) =>
      isFields(part)
        ? Object.fromEntries(
            Object.entries(part).sort(([a], [b]) => (a < b ? -1 : 1))
          )
        : part
    ) ?? ""
  );
}

const same = (a: unknown, b: unknown) => contentOf(a) === contentOf(b);

/** Nothing in it: what a page that has only just been opened sends for a part nobody has filled in. */
const isBlank = (value: unknown) =>
  value === undefined ||
  value === null ||
  value === "" ||
  value === "<p></p>" ||
  (Array.isArray(value) && value.length === 0);

function combinePart(before: unknown, mine: unknown, theirs: unknown): unknown {
  if (same(mine, before) || (before === undefined && isBlank(mine))) {
    return theirs;
  }
  if (same(theirs, before) || same(mine, theirs)) return mine;
  if (!isFields(mine) || !isFields(theirs)) return mine;
  // Answers belong to their template: never one template with the answers of another.
  if ("id" in mine && mine.id !== theirs.id) return mine;
  const from = isFields(before) ? before : {};
  const combined: Fields = {};
  for (const key of new Set([...Object.keys(theirs), ...Object.keys(mine)])) {
    const part = combinePart(from[key], mine[key], theirs[key]);
    if (part !== undefined) combined[key] = part;
  }
  return combined;
}

/**
 * One hearing open in two windows: this window's changes put on top of what the other one saved.
 * Section by section, answer by answer, a part this window has not changed keeps what is stored, so
 * neither window undoes the other's work. A part both changed is this window's: the last save wins,
 * as it does for the live draft.
 *
 * `before` is what this window held when it last knew what was stored; null when nothing was.
 */
export function combineWork<Transcript, FormData>(
  before: SavedWork<Transcript, FormData> | null,
  mine: SavedWork<Transcript, FormData>,
  theirs: SavedWork<Transcript, FormData>
): SavedWork<Transcript, FormData> {
  const part = (key: keyof SavedWork) =>
    combinePart(before?.[key], mine[key], theirs[key]) ?? {};
  return {
    transcript: part("transcript") as Transcript,
    form_data: part("form_data") as FormData,
  };
}
