/**
 * The product's name as it appears in page titles and the header (D19: one word, BenchNotes).
 * The prototype says "Bench Notes"; DIAAT-400 and the live header say BenchNotes, and the
 * decision log follows the latter.
 */
export const PRODUCT_NAME = "BenchNotes";

/** `"<page> – BenchNotes"`, or `"Error: <page> – BenchNotes"` while the page shows an error (GOV.UK). */
export function pageTitle(page: string, error = false): string {
  return `${error ? "Error: " : ""}${page} \u2013 ${PRODUCT_NAME}`;
}
