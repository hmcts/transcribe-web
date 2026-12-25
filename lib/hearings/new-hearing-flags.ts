// DIAAT-560a: New hearing needs all three of its flags. `redesign_new_hearing` is the page;
// `hearing_records` is the API that makes the hearing (404 `hearing_records_off` without it, so a
// create would fail with the generic message); `hearing_workspace` is where the hearing opens (the
// workspace's notes, which the old recording page cannot show for a hearing with no recording).
// Every place that offers New hearing, and the page's own gate, asks this one rule; when it is not
// met the live Dictate and Upload actions stay.

/** The flags New hearing needs, by API name. */
export const NEW_HEARING_FLAGS = [
  "redesign_new_hearing",
  "hearing_records",
  "hearing_workspace",
] as const;

/** Whether New hearing is on, given a flag reader (`useRedesignFlag`, or the palette's `flag`). */
export function newHearingOn(flag: (name: string) => boolean): boolean {
  return NEW_HEARING_FLAGS.every((name) => flag(name));
}
