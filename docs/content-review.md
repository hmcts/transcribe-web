# Content review log

One row per page that carries wording a person must approve (DIAAT-567: a named
reviewer and a date for each). Nothing here is filled in by a build: a row stays
`TODO(reviewer)` / `TODO(date)` until the person who reviewed the wording
writes their name and the date. Do not mark a page reviewed on someone else's
behalf.

| Page | Route | Copy owner | Reviewer | Reviewed on | Status |
|---|---|---|---|---|---|
| Help | `/help` | TODO(owner) | TODO(reviewer) | TODO(date) | Not reviewed. Rebuilt as topics (content-3); every statement is tagged L, V or S in `components/help/help-topics.tsx`, and the O statements below are not shown |
| Privacy notice | `/privacy` | TODO(DPO) | TODO(reviewer) | TODO(date) | Not reviewed. Every section of the new notice is a `TODO(DPO)` placeholder; the legacy text shows until `PRIVACY_NOTICE` is set (D17) |
| Cookies | `/cookies` | TODO(owner) | TODO(reviewer) | TODO(date) | Not reviewed |
| Your details | `/your-details` | TODO(owner) | TODO(reviewer) | TODO(date) | Not reviewed |
| Your access | `/account` | TODO(owner) | TODO(reviewer) | TODO(date) | Not reviewed. Built (roles table, ask for access, waiting, earlier requests); Leave a jurisdiction follows in content-9 |
| Accessibility statement | `/accessibility` | TODO(accessibility lead) | TODO(reviewer) | TODO(date) | Not reviewed. Built as a draft (`lib/content/accessibility-statement.ts`): every gap is a typed placeholder and `statementComplete()` is false while any is left, so `ACCESSIBILITY_STATEMENT=published` still shows the draft (D16). Hidden (404, no footer link) until `ACCESSIBILITY_STATEMENT` is `preview` or `published`. Approval by the accessibility lead is not recorded |
| Support contact setting | `NEXT_PUBLIC_SUPPORT_CONTACT` (D21) | TODO(service owner) | TODO(reviewer) | TODO(date) | Not reviewed. The value, and whether it is monitored, is for the service owner to confirm |

## Pages open before sign-in

`/privacy`, `/cookies` and `/accessibility` open without a session (D26); the
list is `lib/public-pages.ts`. `/help` does not. Anyone who can read the first
two reads what they say today, so wording that needs the data protection
officer's approval is reviewed before it is made the default.

## Open wording items

Wording that needs a person to confirm before it can say more. Nothing here is
a claim the service has verified (D39).

| Where | Item | Needs | Status |
|---|---|---|---|
| Help contact card (`components/help/contact-card.tsx`) | Response time. The prototype says "We usually reply within a working day"; the card says nothing about reply times. | TODO(service owner): confirm a response time the support route can meet, then add it. | Open |
| Support contact (`lib/support-contact.ts`, `NEXT_PUBLIC_SUPPORT_CONTACT`) | Which address or Halo route is the real contact, and who monitors it (D21). | TODO(service owner): choose the value and confirm it is monitored. Default for now is `JudicialTranscribe@justice.gov.uk`. | Open |
| Help, Privacy topic (`components/help/help-topics.tsx`, `HELD_BACK`) | The live sentences "private to you", "audio is processed and then deleted" and "processed within secure Ministry of Justice infrastructure" are removed (D39; DIAAT-397 found no purge job on 5 Nov). | TODO(DPO): information governance confirms or supplies the wording. Restoring it is a one-line change. | Open |
| Help, Decisions topic | "Documents are available to download for 24 hours after they're made." is not shown. | TODO(product owner): decide with the Decision unit (D10, D38). | Open |
| Help, Transcription troubleshooting | "Corrections help us improve." is not shown. | TODO(product owner): confirm that corrections are used. | Open |
| Help, Online training link | The Articulate Share link is not on Help (absent on origin/master and from the prototype's Help). | TODO(training owner): does it return, and where? | Open |


## Privacy notice: what the data protection officer supplies (D17)

`/privacy` shows today's (legacy) notice while `PRIVACY_NOTICE` is unset. The new
structure (`lib/content/privacy-notice.ts`, `components/privacy/privacy-notice.tsx`)
has eight sections and every one is a `TODO(DPO)` placeholder: no controller, no
contact, no lawful basis, no retention period and no transfer wording is written
by the build. `privacyNoticeComplete()` is false until every placeholder block
is replaced by text the officer has supplied, and `published` behaves as
`preview` (a draft, not indexed) until then.

| Section | The officer supplies | Also to cover (the legacy notice does not) |
|---|---|---|
| Who we are and why we use your data | Data controller, purposes, lawful basis, basis for sensitive personal data | |
| The data we use | The personal data the service uses | Screen and voice feedback recordings (up to five minutes, stored as feedback reports); dictation audio and transcripts; notes and decision drafts if they become durable (D30, D38); names of parties; Ask conversations if D14 is ever lifted |
| Who we share it with | Recipients and processors | |
| How long we keep it | A retention period per kind of data | Waits for the retention rule (D38, DIAAT-397) |
| Your rights | The rights people have | |
| International transfers | Whether data leaves the UK and the protection that applies | |
| How to complain | How to make a complaint | |
| Contact details | Controller and data protection officer contact | The notice must not use the support contact setting for this: it is legal text |

Also for the officer: the legacy text names the Cabinet Office as controller and
describes minute-taking for Cabinet meetings. It was seen on the deployed AAT
page; production is not confirmed. While the legacy page shows, `/privacy` is
open before sign-in (D26), so anyone can read it.
