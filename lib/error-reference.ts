import { PRODUCT_NAME } from "@/lib/product";

/**
 * The words of the "Something went wrong" page, shared by `app/error.tsx` (through
 * `components/states/something-went-wrong.tsx`) and `app/global-error.tsx`, which cannot use
 * that component because it has no stylesheet, tokens or providers (shell-27, S-0.5).
 */
export const WENT_WRONG_TITLE = "Something went wrong";
export const REFERENCE_INTRO = `Tell the ${PRODUCT_NAME} team this reference:`;
export const NO_REFERENCE = "No reference was recorded for this error.";
export const REFERENCE_COPIED = "Reference copied";
export const REFERENCE_NOT_COPIED =
  "Your browser would not copy it. Select the reference and copy it yourself.";

/**
 * The reference a person can quote to support: Next's `error.digest`, which is also on the
 * server-side error in Application Insights (instrumentation.ts). It is a hash, so it holds
 * nothing personal, and it is shown exactly as it is (no shortening: it has to stay
 * searchable). Never the error's message or anything else about the person.
 *
 * `undefined` when there is none: an error thrown in the browser has no digest, and a value
 * that is not an `Error` (a client component can throw anything) may not have the property.
 */
export function errorReference(error: unknown): string | undefined {
  if (typeof error !== "object" || error === null) return undefined;
  const digest = (error as { digest?: unknown }).digest;
  return typeof digest === "string" && digest.trim() !== ""
    ? digest
    : undefined;
}
