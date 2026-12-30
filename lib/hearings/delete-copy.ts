// D4 (DIAAT-547): what deleting a hearing removes, in words, for every confirm that offers it.
// `DELETE /api/hearing-records/{id}` (and the recording route's cascade after it) removes the
// audio and transcript of every day, the notes, the Details answers, the stored decision and
// every saved version of it, and unlinks the dictations, which are kept as their own entries.
// These sentences are used with `hearing_records` on. With it off the live wording stays, and
// `SAVED_WORK_GOES` follows it: the delete is the same, and there may be work saved while it was on.

/** The things that go with a hearing that has recording days (one or more). */
export const HEARING_DELETES_WITH_AUDIO =
  "the audio, transcript, notes and decision draft";
/** The things that go with a hearing that has no recording day. */
export const HEARING_DELETES_NO_AUDIO = "the notes and decision draft";

/** After the list of things: the saved versions go too. */
export const DECISION_VERSIONS = "every saved version of the decision";

/** Said when the hearing's decision is issued: the issued decision is deleted as well. */
export const ISSUED_DECISION_GOES =
  "Its decision is issued, and the issued decision is permanently deleted too.";

/**
 * Said when the decision is a draft again after "Make a new version" but kept its issued version
 * (DIAAT-542): that issued version is deleted with the hearing too.
 */
export const ISSUED_VERSION_GOES =
  "Its decision was issued before, and the issued version is permanently deleted too.";

/** With `hearing_records` off: the page does not know what was saved while it was on, and it goes too. */
export const SAVED_WORK_GOES =
  "Any notes or decision saved with the hearing are deleted too.";

/** Dictations are unlinked, not deleted. */
export const DICTATIONS_KEPT = "Dictations linked to it are kept.";
