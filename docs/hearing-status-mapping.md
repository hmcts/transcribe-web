# Hearing status mapping

DIAAT-549a (the documented mapping) and DIAAT-549b (the shared module). The code is `lib/hearings/status.ts`; the types are `lib/hearings/types.ts`; the tests are `tests/unit/hearings-status.test.ts`. The Hearings list, Today, the header and the command palette all import that one module, so a status is decided in one place.

## The seven words

Always these exact strings, in sentence case, in this order (the order is also the sort order, `STATUS_SORT_RANK`):

| Key | Label |
|---|---|
| `draft` | Draft |
| `transcribing` | Transcribing |
| `review` | Needs review |
| `drafting` | Drafting decision |
| `ready` | Ready to issue |
| `issued` | Issued |
| `attention` | Needs attention |

The old words ("Done", "To review", "Pending", "Processing", "Processing…", "Completed", "Failed") are not in this module's labels and must not appear in the new list, Today or the badge. The live `JobStatusBadge` and the Transcripts and Recordings tables keep them until the cutover removes those components.

## Precedence (D3)

Show the first that applies:

1. **Issued** (so an old failed job never hides an issued decision).
2. **Needs attention** (a current failure or save problem).
3. **Ready to issue** (an explicit judge action, never inferred from completeness).
4. **Drafting decision**.
5. **Needs review** (transcript complete and words to check greater than 0).
6. **Transcribing** (pending or processing; several days use the existing roll-up).
7. **Draft**.

## Documented mapping from every live input (Phase 1)

| # | Row source | Live input | Shows | Why |
|---|---|---|---|---|
| 1 | Dictation | tag `Done` present (`isDoneMeeting`, `DONE_MEETING_TAG` in `components/meetings-table/types.ts`) | **Issued** | D28: Phase 1 is a relabel of today's Done tag. Mark as issued / not issued behaves exactly as Mark as done / not done does today (reversible, bulk, no readiness check, no lock). |
| 2 | Dictation | no `Done` tag | **Draft** | D3. Today "To review". |
| 3 | Recording | single day, job `PENDING` | **Transcribing** | The job is queued or being prepared. |
| 4 | Recording | single day, job `PROCESSING` | **Transcribing** | |
| 5 | Recording | single day, job `COMPLETED` | **Draft** | D3: a completed recording with no decision shows Draft in Phase 1. Becomes Needs review / Drafting decision / Ready to issue / Issued from Phase 2 (D29). |
| 6 | Recording | single day, job `FAILED` | **Needs attention** | D3 rank 2. `failureNote` is the job's `errorMessage` when present. |
| 7 | Recording | several days, any day `FAILED` (hearing status `partial` or `failed`, or a failed day beside one still running) | **Needs attention** | D3 rank 2 ("a current failure"). **Proposal that needs sign-off**, see below. |
| 8 | Recording | several days, no day failed, any day `PENDING` or `PROCESSING` | **Transcribing** | The live roll-up (`severalDaysStatus`: processing wins over pending). The existing "2 of 3 days complete" note (`dayStatusNotes`) stays under the badge. |
| 9 | Recording | several days, all `COMPLETED` | **Draft** | As row 5. |
| 10 | Recording | status value the web does not know | **Transcribing** | Parity: the live code does `STATUS_MAP[day.status] ?? "PENDING"`. Never blank, never "—". Logged once with `console.warn`. |
| 11 | Recording | hearing with no days | not listed | Live filter `days.length > 0` in `app/recording/page.tsx`. The mapping is never asked about it. |
| 12 | Either | recording failed **and** dictation Done | n/a in Phase 1 (separate rows, D20) | Rows are per source, so one row never holds both. This matters again when rows merge (after `hearing_id`), and is why Issued ranks above Needs attention. |

### Row 7, the open sign-off

For hearing status `partial` (some days failed, others usable) today's Transcripts list shows `COMPLETED` with a red note "N failed" (`transcriptRow` and `dayStatusNotes` in `lib/recording/hearing-rows.ts`), because the transcript of the other days is usable. For hearing status `failed` (every day failed) `severalDaysStatus` already gives `FAILED`, so only the `partial` case changes. A hearing with one failed day and another still running is `PROCESSING` today (processing wins in `severalDaysStatus`); here the failure wins (D3: a current failure ranks above Transcribing). The note and the openable transcript are kept. If product prefers parity, show Draft plus the red note instead: it is one line in `statusOfRecording`.

### The `statusLabel` override

`HearingRow.statusLabel` ("2 of 3 days complete") is set **only** by `transcriptRow()`, for the Transcripts table, where a several-day hearing is `COMPLETED` for filtering but says how many days are done on its badge. `hearingRow()` does not set it, and the Hearings list does not call `transcriptRow()`. This module therefore ignores it. The "{k} of {m} days complete" and "N failed" text is a separate note line under the badge, built from `dayStatusNotes(row)`; the badge itself only ever shows one of the seven words. For a failed day, `statusOfRecording` returns the same "N days failed" wording as `failureNote`.

### Row 1: the Done tag also marks a hearing type

`extractHearingTypes` filters the `Done` tag out of the hearing types, so Issued and the type filter never overlap.

## Inputs by phase

**Phase 1** has two live sources and uses two adapters:

- `statusOfDictation({ tags })`: rows 1 and 2.
- `statusOfRecording({ status, days, errorMessage })`: rows 3 to 10. It takes the shape `hearingRow()` produces (`status`, optional `days[].status`; a one-day hearing has no `days`). For several days it looks at the days for a failed one before the roll-up status.

Phase 1 can only return `draft`, `transcribing`, `attention` and `issued` (a test asserts it).

**Phase 2** inputs come from the summary API (D29): `decision.state` (`none|draft|ready|issued`), `recording.state` (`none|processing|ready|failed`), `recording.reviewCount`, and a current save or transcription failure. `statusOf` implements the full order:

- `issued` if `decision` is `issued` or the issued flag is set;
- else `attention` if failed or `recording` is `failed`;
- else `ready` if `decision` is `ready`;
- else `drafting` if `decision` is `draft`;
- else `review` if `recording` is `ready` and `reviewCount` is greater than 0;
- else `transcribing` if `recording` is `processing`;
- else `draft`.

Cases this settles: a ready recording with words to check **and** a decision draft shows **Drafting decision**; a ready recording with words to check, no notes and no decision shows **Needs review**; a failed recording with notes shows **Needs attention**; a decision ready while a new day transcribes shows **Ready to issue**; a decision draft while a recording still transcribes shows **Drafting decision** (the order decides).

## Glossary note

The hearing status "Draft" is not the decision state "draft". In code the types differ (`HearingStatus` and `DecisionState`) and the badge's accessible name is "Status: Draft".

## What changes in Phase 2

- The list reads the summary endpoint (D29) instead of two live sources, and the server computes the status inputs; rows 5 and 9 stop meaning Draft when a decision or a words-to-check count exists.
- **Needs review**, **Drafting decision** and **Ready to issue** become reachable.
- Rows 1 and 2 are replaced by the decision state: "Issued" is no longer a relabelled tag, and the lock and what issuing triggers are specified in DIAAT-542 (Phase 3).
- Rows may merge once a dictation and a recording share a `hearing_id` (row 12 applies, Issued over Needs attention).
- "Words" or "passages" to check: the prototype and D3 say words; the live API metric counts passages. The copy changes, the rule does not.

## Open sign-off

- **Row 7** (a several-day hearing with a failed day shows Needs attention, instead of today's Completed with a red note): product and design to sign off before release. Does not block the build.
- **D28, what "Issued" means** (provisional): product owner, with a judicial lead, to confirm that a judge's casual "Done" now reads as "Issued" in Phase 1. Does not block the build.
