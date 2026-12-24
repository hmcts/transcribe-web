# Hearings parity checklist (DIAAT-548, D18)

The cutover checklist for the Hearings list. The old list code (`components/meetings-list.tsx`, `components/meetings-table/*`, `components/recording/jobs-table/*`, `components/welcome-page.tsx`) is **not** deleted by the cutover. It stays until a person retires the `redesign_hearings` flag, and that needs this table signed off (D18). **Rollback is turning the flag off**: `/decisions` renders its live page again, with no deploy.

This table holds the Hearings area's parity rows (section 4 of `specs/hearings.md`, P-1 to P-20). The other areas keep their own rows, and the full checklist is about 120 rows across all areas.

How to use it: a person ticks a row after checking it against the flagged build (and the "Covered by" column, where there is a test). **No row is ticked by the build.** The "Covered by" column names the test files (or the units that will hold them) where the area's tests are expected to cover the row; this unit verified only P-19 and the C rows. Treat the others as leads, not proof. A ticked row needs a name and a date, which the "Done" cell can carry.

## How the cutover works

| Address | With `redesign_hearings` on | Mechanism |
|---|---|---|
| `/decisions` | goes to `/hearings?type=dictation`, other query and hash kept, Back does not return | page redirect (`LegacyRedirect` in `app/decisions/page.tsx`), row in `lib/routes/redirects.ts` |
| `/recording` | **stays on the live page** until `redesign_add_recording` is on (hearings-11) | the Hearings page's "Add a recording" button links here in Phase 1 (P-19) |
| `/record`, `/recording/jobs/<id>` | not redirected by this cutover | workspace area (`hearing_workspace`) |
| `/upload` | not redirected by this cutover | P-17: the dictation upload is not replaced |

## Parity rows

| Done | # | Live behaviour that must not regress | Where it lives today | What to check on the flagged build | Covered by |
|---|---|---|---|---|---|
| [ ] | P-1 | Decisions list controls: search over title, date terms (dd/MM/yyyy, "today", weekdays), hearing types; type filter; date chips Today / Last 7 days / exact date; Reset filters; 5 per page; screen-reader live count | `components/meetings-table/data-table.tsx`, `toolbar.tsx` | Every search term and control works on `/hearings?type=dictation` | `hearings-4`, `tests/unit/hearings-list-state.test.ts` |
| [ ] | P-2 | Recordings list controls: search by case reference and file name, status filter, sorts, per-hearing day notes ("N of M days complete", "N failed"), progress of in-flight rows | `components/recording/jobs-table/*`, `lib/recording/hearing-rows.ts` | File-name search; day notes under the badge; metadata and days popovers live only on the hearing page (to confirm with workspace) | `hearings-4`, `hearings-5` tests |
| [ ] | P-3 | Interrupted dictation backups ("Recover recordings") and their re-upload below the list, only while dictation is on | `components/audio/upload/backup-recovery.tsx`, `backup-uploader.tsx` | Backups show on `/hearings`; "Retry upload" opens the uploader; nothing shows with dictation off | `hearings-page` tests |
| [ ] | P-4 | Start new recording button and its analytics event `start_new_recording_clicked {mode:"mic"}` | `components/ui/start-new-recording-button.tsx` | "Dictate a decision" fires the same event and goes to `/record?mode=mic` | `hearings-page` tests |
| [ ] | P-5 | Bulk delete and Mark as done must report partial failure (the live `deleteTranscription` and `addTagToTranscription` swallow errors) | `lib/database.ts`, `components/meetings-list.tsx` | A failed call in a bulk action is reported, not toasted as success | `hearings-actions`, `hearings-bulk` tests |
| [ ] | P-6 | Dictation switched off (403 `dictation_disabled`): list and Today degrade to recordings with a notice, never an error | `providers/runtime-flags.tsx`, `lib/access/refusals.ts`, `app/decisions/layout.tsx` | Turn `dictation_enabled` off: list shows recordings only, Dictate hidden | `hearings-page`, `hearings-use-hearing-list` tests |
| [ ] | P-7 | Jurisdictions without recordings (DIAAT-330) and roles without `recording.own` or `dictation.use` (DIAAT-373) | `components/jurisdiction/hearing-recordings-only.tsx`, `lib/access/routes.ts` | Each role and jurisdiction sees only the sources it may use | `hearings-page` tests |
| [ ] | P-8 | Jurisdiction switch must not lose work (refused while uploading, DIAAT-332; stale tab gets 409) | `lib/jurisdiction-switch.ts` | Switch jurisdiction mid-upload on Add a recording; lists refetch after a switch | `hearings-11` tests |
| [ ] | P-9 | Upload behaviour: raw `application/octet-stream` body, 1 GB backstop, API recording limit, ZIP detection, upload reference, follow-up, leave guard | `lib/recording/upload-*.ts`, `components/recording/audio-upload/*` | The existing upload tests and `upload-errors.spec.ts` pass unchanged | `hearings-11`, existing 460 tests |
| [ ] | P-10 | The Done tag doubles as a hearing type tag: the type filter must keep excluding it | `components/meetings-table/types.ts` | The type filter never lists "Done" | `hearings-list-model` tests |
| [ ] | P-11 | Welcome page: Decisions / Recordings / Admin buttons by permission, admin-only users sent to `/admin`, onboarding status call | `components/welcome-page.tsx`, `components/main-component.tsx` | Flag off: all of it unchanged. Flag on: redirect and call kept | `hearings-8` and the shell tests |
| [ ] | P-12 | Dictation rename, download of the generated document (fresh SAS URL through `/api/download`), `opened_existing_transcript` preview sheet | `providers/transcripts.tsx`, `lib/download.ts`, `meetings-table/transcript-sheet.tsx` | Rename, download and preview from the new list | `hearings-transcript-preview` tests |
| [ ] | P-13 | Deleting a recording hearing removes every day; a 502 means some days remain and the delete can be repeated | `app/api/hearings/[hearingId]/route.ts` | Partial-failure message shown; Try again retries | `hearings-delete` tests |
| [ ] | P-14 | Polling: recordings every 5 s only while something is in flight; dictations every 5 s for the first minute on the list path; no polling for everyone on Today | `app/recording/page.tsx`, `providers/transcripts.tsx` | The transcripts provider path check includes `/hearings` | `hearings-use-hearing-list` tests |
| [ ] | P-15 | Per-jurisdiction wording keys (`records.column_title` etc.) edited by administrators | `lib/jurisdiction-wording.ts` | The reference label follows the key; no key stopped being served | `hearings-list-model` tests |
| [ ] | P-16 | Page titles, focus and announcements of the live pages | `RequireRoute`, layouts | Unique title on `/hearings`; focus lands on main after the `/decisions` redirect | `use-legacy-redirect`, `decisions-page` tests |
| [ ] | P-17 | `/upload` is the unlinked dictation upload (a different pipeline from recording jobs) | `app/upload/page.tsx` | Untouched by this cutover. A person must confirm before any routes unit retires it | `redirects.test.ts` |
| [ ] | P-18 | Front Door WAF lets only `application/octet-stream` bodies through on several paths | `lib/live-draft-api.ts`, `lib/templates-api.ts`, `lib/recording/upload-contract.ts` | Any new POST/PUT in this area sends JSON as `application/octet-stream` | per-unit tests |
| [ ] | P-19 | In Phase 1 "Add a recording" leads to the live `/recording` page, the only upload UI | `components/hearings/hearings-page.tsx`, `lib/routes/redirects.ts` | With `redesign_hearings` only on, `/recording` still renders and the button does not loop | `tests/unit/hearings-cutover.test.ts`, `hearings-page.test.tsx` |
| [ ] | P-20 | One upload reference per choice of details lets a retry be safe; it must include the target hearing | `components/recording/audio-upload/audio-upload.tsx` | A retry to a different hearing never reuses a reference | `hearings-17` tests |

## Cutover rows (added by this unit)

| Done | # | Check | Covered by |
|---|---|---|---|
| [ ] | C-1 | Flag off: `/decisions` renders the live page exactly as before | `tests/unit/decisions-page.test.tsx` |
| [ ] | C-2 | Flag on: `/decisions` replaces the address with `/hearings?type=dictation`; query and hash kept; Back does not trap | `tests/unit/decisions-page.test.tsx` |
| [ ] | C-3 | Nothing of the old page (list, backup recovery) mounts while redirecting, so no dictation state is lost (AC-X15) | `tests/unit/decisions-page.test.tsx` |
| [ ] | C-4 | `/recording`, `/record` and `/recording/jobs/<id>` are not redirected by `redesign_hearings` alone | `tests/unit/hearings-cutover.test.ts` |
| [ ] | C-5 | Turn the flag off while a page is open: the live page comes back, no deploy | `tests/unit/decisions-page.test.tsx` |
| [ ] | C-6 | Deep links in GOV.UK Notify emails go to `/admin?tab=approvals...`, which this cutover does not touch | `tests/unit/redirects.test.ts` |
| [ ] | C-7 | Sign-off: name, date, and a person's decision to retire the old list code | person |
