# Route map and legacy redirects (DIAAT-553, D18)

The human record of `lib/routes/redirects.ts` (`LEGACY_ROUTES`, `KEPT_ROUTES`). The code is the source: `tests/unit/redirects.test.ts` holds the table below to it. The addresses of the new pages are in `lib/routes.ts` (`ROUTES`).

## How a redirect runs

- **`via: "proxy"`**: `proxy.ts` answers with a **307**, after the login gate (a signed-out visitor signs in, and `returnTo` brings them back to the old address, which then redirects) and before the dictation-flag check. Only rows with no flag are applied there: the proxy reads flags only for the pages of its dictation check (dictation, and whether `/decisions` goes to the redesigned Hearings list, which its own page then does) and a runtime flag per row would be a second flag reader on the request path. The query is kept. Prefetch requests are not seen by the proxy (matcher).
- **`via: "page"`**: the page calls `useLegacyRedirect({ to, when })` (`hooks/use-legacy-redirect.ts`), or wraps itself in `<LegacyRedirect to when>` (`components/shell/legacy-redirect.tsx`). It does nothing until the runtime flags have been read, then, if the flag is on, `router.replace` (Back does not return to the old address) keeping the query and hash, renders nothing meanwhile and moves focus to the new page's main content. **Rollback is turning the flag off**: no deploy, and nothing is cached by the browser.
- **307 now, 308 later.** Browsers cache 301 and 308, which would defeat a rollback while the migration runs. Switching the proxy rows to 308 after cutover is a person's call (delivery lead, D18 sign-off).

## Table

| From | To | When (flag) | Via | Owner |
|---|---|---|---|---|
| `/support` | `/help` | none | proxy | shell-17 (page deleted) |
| `/unauthorised` | `/` | none | proxy | shell-17 (page deleted) |
| `/speech-demo` | `/` | none | proxy | shell-17 (page deleted) |
| `/upload` | `/hearings/add-recording` | `redesign_add_recording` | page (`app/upload/page.tsx`) | shell-23, ships with hearings-11. **Not applied yet**: the page has no redirect until `/hearings/add-recording` exists. **Needs a person's yes first**: it is the dictation-from-a-file upload (BD-shell-23-3) |
| `/decisions` | `/hearings?type=dictation` | `redesign_hearings` | page (`app/decisions/layout.tsx`, ahead of the route guard and the dictation banner) | hearings-10 |
| `/recording` | `/hearings?type=recording` | `redesign_add_recording` (the hearings spec's flag, not `redesign_hearings`: BD-shell-23-2) | page | hearings-10 / hearings-11 |
| `/record` | `/hearing/current/notes` (only `mode=mic` or no mode; `mode=screen` and `mode=upload` stay) | `hearing_workspace` | page | workspace-23 (in-flight drafts finish on the old flow) |
| `/recording/jobs/<id>` | `/hearing/<id>/transcript` | `hearing_workspace` | page | workspace-23 |
| `/admin`, `/admin?tab=<t>`, `/admin?tab=approvals&request=<id>` | `/manage/...` by `manageHrefFor(search)` | `redesign_manage` | page (`app/admin/page.tsx`, once the context and the flags are known) | manageother-3 |
| `/request-access` | `/account` | none | page (`redirect("/account")`) | content-8 |
| `/coming-soon` | kept | none | kept | shell-18 |
| `/`, `/help`, `/cookies`, `/privacy`, `/your-details` | unchanged | none | kept | content |

## Never removed

`/admin` stays for the life of the service. The approvers' email link `{APP_URL}/admin?tab=approvals&request=<id>` (GOV.UK Notify, built by the API in every email already sent) goes through `/admin`: a signed-in user with no context chooses one first (`landingAfterSwitch` keeps the path and query), then `app/admin/page.tsx` redirects to `/manage/requests/<id>`. The proxy does not touch it.

## Adding or switching on a row

1. The unit that ships the destination edits the row (`to`, `when`) in `lib/routes/redirects.ts`, calls the helper from the legacy page (`LegacyRedirect`), and adds its flag to `REDESIGN_FLAGS` if it is new.
2. Update this table and `tests/unit/redirects.test.ts` (the table is asserted row by row).
3. A page that is deleted must leave a row here first (an old address redirects, never 404s) and is removed from `lib/page-routes.ts`.
