// DIAAT-548a, D5: one case reference, written however a judge likes.
//
// Trim, fold case, drop whitespace and punctuation: `PA/01234/2026`,
// `pa_01234_2026` and ` PA 01234 2026 ` are the same reference. This one
// function serves search matching, the smart match and duplicate hints.
//
// It is deliberately stricter than `normalizeSearchValue` in
// components/meetings-table/data-table.tsx, which keeps the spaces between
// words so a text search still means something. Do not merge them.

const SPACE_OR_PUNCTUATION = /[\s\p{Z}\p{P}]+/gu;

export function normaliseCaseReference(
  reference: string | null | undefined
): string {
  if (!reference) return "";
  return reference
    .normalize("NFKC")
    .trim()
    .toLowerCase()
    .replace(SPACE_OR_PUNCTUATION, "");
}

/** True when both are non-empty and are the same reference once normalised. */
export function sameCaseReference(
  a: string | null | undefined,
  b: string | null | undefined
): boolean {
  const first = normaliseCaseReference(a);
  return first !== "" && first === normaliseCaseReference(b);
}
