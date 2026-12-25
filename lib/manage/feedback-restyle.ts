/**
 * Whether Manage > Feedback shows the restyled table (`components/manage/feedback-table.tsx`)
 * or the live panel unchanged (`components/admin/feedback-panel.tsx`).
 *
 * TODO(D13): PLACEHOLDER, deliberately `false`. D13 says the F-2 re-skin waits until
 * information governance confirms who may read feedback recordings (they can show case data),
 * and someone checks production's `feedback_reports` flag and who holds `feedback.read`.
 * Nobody has confirmed that yet. The restyle is built and tested but not mounted; until a
 * person records the answer, `/manage/feedback` keeps showing the unchanged live panel, so
 * nothing about who can see recordings, or how, changes.
 *
 * To turn it on once D13 is answered: set this to `true` (a one-line change; setting it back
 * is the rollback). It is a code constant, not a runtime flag, because a runtime flag would
 * need an API change and the answer is a one-off decision, not a per-environment switch.
 */
export const FEEDBACK_RESTYLE_CONFIRMED: boolean = false;
