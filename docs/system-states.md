# System states (DIAAT-565a)

Every message BenchNotes shows outside the main journeys, how to reach it in the running app, and the unit test that reaches it. `tests/unit/system-states-doc.test.ts` checks this table.

The app shows these screens while the redesign is on (`NEXT_PUBLIC_REDESIGN=true`, or the runtime flag `redesign`). With it off, today's screens show.

## How to run the mock

Mock API: `PORT=8100 node scripts/dev-mock-api.mjs` (ten seeded personas, state in memory, so a restart puts everything back). Web app, with the persona sign-in and the redesign on:

```
NEXT_PUBLIC_DEV_LOGIN=true NEXT_PUBLIC_API_URL=http://127.0.0.1:8100 BACKEND_INTERNAL_URL=http://127.0.0.1:8100 NEXT_PUBLIC_REDESIGN=true node_modules/.bin/next dev -p 3100
```

Then sign in at `/auth/dev-login?persona=<name>`. Personas: `judge-et`, `judge-iac`, `multi`, `jadmin-iac`, `jadmin-et`, `legal-iac`, `many`, `jsuper`, `sysadmin`, `no-role` (`lib/dev-personas.ts`).

## The states

"Test" is the unit test that reaches the state: where the state is drawn from, with which providers or props. It is the documented trigger the 565 criterion asks for, and it runs without a browser.

| State | Component | Role | Page title | How to trigger it | Test |
|---|---|---|---|---|---|
| Loading | `LoadingState` (`components/states/loading.tsx`) | `status` (polite), no heading | Loading | Throttle the network in DevTools (Slow 3G) and reload: the skeleton shows while `me`, the onboarding check or the jurisdiction are asked for. | `tests/unit/states-core.test.tsx` (Loading); `tests/unit/access-provider.test.tsx` ("with redesign_shell on: the screens before a context", loading) |
| Could not load | `CouldNotLoad` | `alert` | Couldn’t load | Stop the mock API and reload (or stop it after the page opens and press Try again). | `tests/unit/states-core.test.tsx` (Could not load); `access-provider.test.tsx` (could not load is an alert with Try again) |
| Signing in | `SigningIn` (deployed: a status line; `local`: an alert with Try again) | `status`; `alert` when `local` | Signing in; Not signed in when `local` | Login off, personas off, and the API answering 401: start the web app without `NEXT_PUBLIC_DEV_LOGIN` (login stays off) and open any page with no session. Deployed, the shared client has already sent the browser to the sign-in page, so only the status line is seen, briefly. | `states-core.test.tsx` (Signing in); `access-provider.test.tsx` (signing in is a status line deployed) |
| No access yet | `NoAccessYet` (with the live request form) | none (a page with one `h1`) | You don’t have access yet | Sign in as `no-role`. | `states-core.test.tsx` (No access yet); `access-provider.test.tsx` (no access yet keeps the request form under the new heading) |
| Account deactivated | `AccountDeactivated` | none | Account deactivated | As `jsuper`, open Admin and deactivate a user (for example the one `judge-iac` signs in as), then sign in as them. The mock answers 403 `user_deactivated`. A restart of the mock reactivates everyone. | `states-core.test.tsx` (Account deactivated); `access-provider.test.tsx` (the account was deactivated) |
| Not available in your role | `NotAvailableInRole` | none | Not available | Sign in as `judge-iac` and open `/admin`. | `states-core.test.tsx` (Not available in your role); `tests/unit/route-guards.test.tsx` ("the refusal with redesign_shell on") |
| Not available in this jurisdiction | `NotAvailableInJurisdiction` | none | Not available | The mock’s only jurisdiction without hearing recordings is SSCS and no persona is a judge there. As `jsuper` open Admin > Jurisdictions and switch "hearing recordings" off for ET (the mock keeps this in memory), then sign in as `judge-et` and open `/recording`. | `states-core.test.tsx` (Not available in this jurisdiction); `tests/unit/jurisdiction-screens.test.tsx` ("an ET judge, with redesign_shell on") |
| Changed in another tab | `ContextChangedNotice` (in `StatusBanners`; today’s bar is `ContextChangedBanner` with the flag off) | `alert` | none (a banner) | Sign in as `multi` in two tabs and open both. Switch jurisdiction or role in one; the other shows the banner on its next call to the API. | `tests/unit/access-provider.test.tsx` (a tab whose context was changed elsewhere); `tests/unit/context-changed-banner.test.tsx` |
| Signed out while working | `SessionEndedBanner` (in `StatusBanners`) | `alert` | none (a banner) | With the flag on, open a page in one tab, sign out in a second tab, then do something in the first that calls the API. | `access-provider.test.tsx` ("with redesign_shell on: signed out while working"); `tests/unit/session-ended.test.tsx` |
| Offline | `OfflineBanner` (in `StatusBanners`) | `status` | none (a banner) | DevTools > Network > Offline, with the flag on. | `tests/unit/offline-banner.test.tsx` (shows the offline banner while offline and removes it on online) |
| Something went wrong | `SomethingWentWrong` (`app/error.tsx` for a page; `app/global-error.tsx`, self-contained, for the root layout) | `alert` | Something went wrong | No address reaches it on purpose. In development, throw an error in any page while it renders. | `tests/unit/something-went-wrong.test.tsx`; `tests/unit/app-error.test.tsx`; `tests/unit/global-error.test.tsx` |
| Signed out page | the page `app/signed-out/page.tsx` | none | You’ve signed out | Open `/signed-out`. It is where sign-out lands once `SIGNED_OUT_PAGE=true`, which needs the address registered with Entra (a person’s step). | `tests/unit/signed-out-page.test.tsx` |
| Not found | `NotFoundState` (`app/not-found.tsx`) | none | Page not found | Open `/dev/nope`. | `tests/unit/not-found.test.tsx` |
| Template no longer offered | in the workspace area (workspace-16-details-form, workspace-17-details-template-change) | `status` | none (a notice on Details) | **Owned by those units.** Not reachable with the mock API: `GET /api/admin/jurisdictions/{code}/templates` serves the admin fixtures (see `scripts/dev-mock-templates.mjs`), and `/api/templates`, which the judge side reads, is not served. Against a real API: take a template out of use while a hearing has a draft started on it, then reopen the draft. | today’s wording: `tests/unit/record-page-templates.test.tsx` (keeps answers for a template no longer offered) |
| Templates couldn’t load | in the workspace area (workspace-16-details-form) | `alert` | none (a notice on Details) | **Owned by that unit.** Not reachable with the mock API. Against a real API make the templates call fail. | today’s wording: `record-page-templates.test.tsx` (says when the templates could not be loaded, and tries again) |
| Dictation switched off | `DictationSwitchedOff` (`components/flags`), placed by workspace-27-notes-banners | `alert` | none (a banner) | **Owned by that unit.** As `sysadmin` turn the `dictation_enabled` flag off in Admin, then open a dictation page as a judge. | `tests/unit/dictation-switched-off.test.tsx` |
| Recording in progress: switch blocked | the jurisdiction control (shell-16-switcher-role), refused while `isRecording` | message (`aria-describedby` and a toast) | none | **Not reachable with the mock API**, which answers dictation with `mock_not_implemented`. Against a real API start a dictation as `judge-iac` and open the jurisdiction control. In tests, set `isRecording` on `TranscriptsProvider` (see `tests/unit/header.test.tsx`). | `tests/unit/jurisdiction-control.test.tsx` ("a live dictation wins over an upload: the action is to pause"; "the keyboard gets the same message") |

## Adding a state

Add a row here and its name to `tests/unit/system-states-doc.test.ts`, and name the test that reaches it.
