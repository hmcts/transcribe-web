// A hearing's case reference as a judge types it (DIAAT-459), checked as the
// API checks it (CaseReferenceRequest in transcribe-api's routes_recording.py).

export const CASE_REFERENCE_MAX_LENGTH = 200;

// Control and format characters, line and paragraph separators, lone surrogates.
const NOT_IN_A_CASE_REFERENCE = /[\p{Cc}\p{Cf}\p{Cs}\p{Zl}\p{Zp}]/u;

export type CaseReferenceCheck =
  | { ok: true; caseReference: string }
  | { ok: false; error: string };

/** The reference less the spaces at its ends, or the message for the user. */
export function checkCaseReference(typed: string): CaseReferenceCheck {
  const caseReference = typed.trim();
  if (caseReference === "") {
    return { ok: false, error: "Enter a case reference" };
  }
  if ([...caseReference].length > CASE_REFERENCE_MAX_LENGTH) {
    return {
      ok: false,
      error: `Case reference must be ${CASE_REFERENCE_MAX_LENGTH} characters or fewer`,
    };
  }
  if (NOT_IN_A_CASE_REFERENCE.test(caseReference)) {
    return {
      ok: false,
      error:
        "Case reference must be one line of text, without tabs or hidden characters",
    };
  }
  return { ok: true, caseReference };
}
