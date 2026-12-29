# Naming: what a person must check outside the code

DIAAT-553b retired old product names from the web source, and
`tests/unit/naming.test.ts` keeps them out. Some of the old names live in data
that is not in this repository. Nobody can fix those from a code change, so a
person has to look at each environment.

## The rule

- The product is **BenchNotes**, one word (D19).
- These names are retired in anything a person reads: "ET Hearing", "Batch
  Audio Transcription", "Subtitle ET", "Judicial Transcribe" (two words),
  "Bench Notes" (two words), a "NEW" label and a "Beta" pill or title.
- **Kept on purpose** (D25): the cookie name `judicial-transcribe-cookie-preferences`
  (renaming it would reset every user's cookie choices), and the support
  address `JudicialTranscribe@justice.gov.uk` while it is the configured
  contact (it has no space, so it is not the retired name).
- The web defaults in `lib/jurisdiction-wording.ts` are already neutral. Only
  stored values can bring an old name back.

## 1. Per-jurisdiction wording (in each environment's database)

Who: a jurisdiction super administrator, through Admin (Wording). Check every
jurisdiction in every environment (local, preview, staging, production).

| Key | Where it shows | Look for |
|---|---|---|
| `help.subtitle` | Help page subtitle | "Subtitle ET", "Bench Notes", "Judicial Transcribe" |
| `nav.recordings` | Header link, home page, the recordings page heading | "ET Hearing", "Batch Audio Transcription", "Judicial Transcribe". It is the heading of `/recording`, so it should be a short sentence-case label |
| `home.intro` | Home page intro | any retired name |
| `records.*` (13 keys: column titles, search and filter text, "Open", "No saved transcript was found" and so on) | Recordings and decisions lists | any retired name |
| `autosave.record_name`, `alerts.speech_lost_guidance` | Dictation messages | any retired name |

Known case: the API's own drift check (`jurisdiction_settings_drift.py` in
transcribe-api) holds the Immigration and Asylum Chamber value
"Getting started with Bench Notes for the First-tier Tribunal Immigration and
Asylum Chamber" for `help.subtitle`. It uses the two-word spelling. This
repository's fixture `tests/fixtures/iac-jurisdiction.json` copies it.
Correct them together with the stored value.

## 2. GOV.UK Notify email templates

Who: whoever owns the Notify service. The API refers to the templates by id in
its settings, so the wording is not in any repository:

- `GOV_NOTIFY_TEMPLATE_ACCESS_REQUEST` (an access request has been made)
- `GOV_NOTIFY_TEMPLATE_ACCESS_DECIDED` (a request was approved or refused)

Check subject, body and sender name for a retired name. The link in the
approver email, `{APP_URL}/admin?tab=approvals&request=<id>`, must keep working
(D18); do not change it when editing wording.

## 3. The support contact

Who: the service owner (D21). One contact for the whole service, set by
`NEXT_PUBLIC_SUPPORT_CONTACT`: an email address, or an https link such as a Halo
route (DIAAT-353). It must be monitored. Until the owner chooses, the default
in `lib/support-contact.ts` shows (TODO(service owner)). Also check that no
Notify template, wording value or help text in data names a different address.

## 4. How to record the check

For each environment and each item above, write who looked and the date in
`docs/content-review.md`. A build never fills that in.
