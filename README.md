# transcribe-web

[![Unit test coverage](https://raw.githubusercontent.com/hmcts/transcribe-web/badges/unit-coverage.svg)](https://github.com/hmcts/transcribe-web/actions/workflows/unit-tests.yml?query=branch%3Amaster)
[![Mutation score](https://raw.githubusercontent.com/hmcts/transcribe-web/badges/mutation-score.svg)](https://github.com/hmcts/transcribe-web/actions/workflows/mutation-tests.yml)

The single HMCTS Transcribe frontend — one CNP component (`product: transcribe`,
`component: web`) merging the two upstream Next.js applications.

Per the merged-frontend decision: https://tools.hmcts.net/confluence/pages/viewpage.action?pageId=2004000371 (section 13)

## Provenance

Imported from the upstream `main` branches, never edited in place:

| Upstream | Branch / commit |
|---|---|
| `hmcts/courtstranscribe` (frontend) | `main` @ 2d73b43 — the base |
| `hmcts/batch-audio-transcription` (frontend) | `main` @ 988d797 — namespaced |

```bash
./scripts-import.sh <dir-containing-both-clones>
node scripts-rewrite-imports.mjs
```

## Layout

Dictation is the base (larger surface, newer shadcn, richer provider stack).
Recording is namespaced so the two feature areas stay separable — a condition of
the merged decision, and what keeps federating available as a fallback.

```
app/
├── (dictation routes at root)   /  /record  /upload  /admin  /help  ...
├── recording/                   /recording  /recording/jobs/[jobId]
│   └── layout.tsx               route-group metadata
└── api/                         recording's BFF route handlers
components/recording/            recording's components (incl. its own shadcn ui)
lib/recording/                   recording's api-client, auth-utils, helpers
tests/recording/                 recording's suite (+ e2e/ for Playwright)
```

## Routes

27 in total. Both areas are reachable from one nav in one session.

## Branches and environments

- Branch from `master` and open the PR into `master`. Each PR gets its own preview at `transcribe-web-pr-<n>.preview.platform.hmcts.net` (HMCTS VPN needed). Add the `enable_keep_helm` label to keep the preview running after the build.
- Merging to `master` deploys to AAT, then prod.
- Demo (`benchnotes.demo.platform.hmcts.net`) runs the images promoted to prod, through its image policies in cnp-flux-config ([cnp-flux-config#48971](https://github.com/hmcts/cnp-flux-config/pull/48971)). Demo-only settings go in cnp-flux-config `apps/transcribe/transcribe-web/demo.yaml`.
- A feature that needs a schema change waits until its additive migration is on transcribe-api `master`.

## Local development

```bash
docker-compose up -d              # in ../transcribe-api — postgres + azurite
cd ../transcribe-api && ./run-local.sh
cd ../transcribe-web
cp .env.example .env.local
yarn install && yarn build && yarn start
```

The backend serves both surfaces: `/api/*` (dictation) and `/api/v1/*` (recording).

## Preview environments

Every PR build deploys a preview to the CFT preview cluster at `https://transcribe-web-pr-<n>.preview.platform.hmcts.net` (HMCTS VPN needed).

- Keeping it: CNP uninstalls the release at the end of each build. Add the GitHub label `enable_keep_helm` to keep it running after the build. Labels are read when the build starts, so rebuild after adding one.
- Deleting it: hmcts/cnp-pr-cleanup-aks deletes the release when the PR is closed or merged. Removing the label uninstalls it at the end of the next build.
- API: the preview brings its own transcribe-api, deployed in the same Helm release (the `transcribe-api` chart dependency, on only in `values.preview.template.yaml`) with no ingress of its own. Web reaches it through its in-cluster Service.
  - By default it runs `transcribe/api:latest`, the last `master` build of transcribe-api. The image is pulled again on every build, so a kept preview picks up a newer api on its next build.
  - To test against a transcribe-api PR, add the label `api-pr:<n>` (its PR number) and rebuild. That runs the api PR's `pr-<n>` image, but still this repo's pinned api chart version. The api PR must have built at least once. Once it closes, its image is untagged and the preview's api stops starting: remove the label and rebuild.
- Sign-in: automatic, as the api's preview user. Per-PR hostnames cannot be Entra redirect URIs, so web runs with `AUTH_ENABLED=false` and `PREVIEW_USER_SIGN_IN=true`. A browser with no session is sent to `/auth/preview-login`, which calls the api's sign-in with no Authorization header. The api runs with `ENVIRONMENT=preview` and `AUTH_PREVIEW_USER_ENABLED=true`, so that sign-in is a fixed preview user, given every role (super administrator, and administrator, so also judge and legal text manager, in every jurisdiction, plus system administrator). It then holds a BenchNotes token like anyone else (every other api call still needs one), so the chooser asks where and as what to work, and the header switches. `PREVIEW_USER_SIGN_IN` is refused when `AUTH_ENABLED=true` and is set nowhere but the preview values.
- Data is throwaway: Postgres, Azurite and the api's Speech stub run in the release; the stub answers the api's Azure Speech calls with fixed transcripts. The preview cluster shuts down every night, which wipes them. Postgres and Azurite otherwise survive pushes, except that changing the api image (adding or removing `api-pr:<n>`) recreates Azurite: blobs go while database rows stay.

## Sign-in

On CNP there is no App Service Easy Auth, so this app runs the Entra ID login
itself — the CNP pattern for internal users (DARTS does the same):

- `app/auth/login` and `app/auth/callback` run an OIDC authorization-code flow
  with PKCE against the MoJ tenant app registration, as a confidential client.
- Tokens are kept in a server-side session in Redis (`lib/auth`). The browser
  only ever holds an opaque, httpOnly `transcribe_session` cookie.
- At sign-in the API turns the Entra ID token into a short-lived BenchNotes
  access token (`POST /api/auth/session`), kept in the session next to it and
  minted again near expiry. That token, not the Entra one, is what every backend
  call carries. The user's chosen jurisdiction and role, and what they may do,
  come from the API (`GET /api/me/permissions`); the UI shows only what those
  permissions allow. See [docs/authz-web.md](docs/authz-web.md).
- Caddy attaches the session's bearer token to every backend `/api/*` call via
  `forward_auth` (`/auth/forward`), after discarding any `Authorization` or
  Easy Auth header the client sent. The recording area's own `/api/*` route
  handlers attach it themselves (`lib/recording/auth-utils.ts`).
- `proxy.ts` sends anyone without a session to the login. The API verifies
  the token on every call; the cookie check is only a routing hint.

Locally, leave `AUTH_ENABLED=false`: nothing is gated. To work as one of the
API's seeded personas (`ENVIRONMENT=local`), set `NEXT_PUBLIC_DEV_LOGIN=true`
and run `yarn dev`: a persona picker appears, `/auth/dev-login?persona=<name>`
signs in, and `/api/*` goes through a dev-only proxy that attaches the session's
token. Both are refused when `AUTH_ENABLED=true` or in a production build
(`yarn build && yarn start`). `node scripts/dev-mock-api.mjs` is a stand-in for
the API when the real one is not running. Details in
[docs/authz-web.md](docs/authz-web.md).

## Live translation (local)

`/translation` shows live captions of a hearing in English and the other
language, next to the interpreter (epic DIAAT-573). It needs the runtime flag
`live_translation` (Admin > Feature flags) and the `translation.use` permission
(Judge). The page asks the API for a ticket (`POST /api/translation/sessions`),
then streams the microphone as 16 kHz PCM over a WebSocket to the translation
service and shows what it sends back. Nothing is saved.

Deployed, the socket is this origin's `/translation/ws`: Caddy proxies
`/translation/*` to `TRANSLATION_INTERNAL_URL` with no `forward_auth` (the
ticket is the auth). Locally there is no Caddy, so the browser connects to the
service's own port, set by `NEXT_PUBLIC_TRANSLATION_WS_URL` in `.env.local`
(see `.env.example`).

Against the real API, run transcribe-api's translation app on 8001 (its
simulated backend needs no Azure Speech) and turn the flag on in Admin. Without
the API, run the two mocks:

```bash
node scripts/dev-mock-api.mjs            # API on :8000, live_translation on
node scripts/dev-mock-translation.mjs    # translation service on :8001, scripted captions
cp .env.example .env.local               # NEXT_PUBLIC_DEV_LOGIN=true, NEXT_PUBLIC_TRANSLATION_WS_URL=ws://127.0.0.1:8001/translation/ws
yarn dev
```

Then sign in as a judge at
`http://localhost:3000/auth/dev-login?persona=judge-iac&returnTo=/translation`.
The browser asks for the microphone; `localhost` counts as a secure context, so
no HTTPS is needed. The audio worklet is served from
`public/worklets/translation-pcm.js`.

## Recording upload limits (DIAAT-408)

Two values decide what the upload page accepts. Both live in transcribe-api; this app reads them as follows.

| What | Where it comes from | Must match |
|---|---|---|
| Longest recording (the "Recordings up to N hours" hint on the upload page) | `GET /api/flags` `max_recording_seconds`, read at runtime by `providers/runtime-flags.tsx` (4 hours until it has loaded, and for an API that does not send it) | Nothing to set: it is the API's effective limit, which follows the system feature flags `async_upload_preparation` and `long_recordings_enabled` and the API's `MAX_AUDIO_DURATION_SECONDS`. |
| Largest file (413 above it, before any of the body is read; the recording page also refuses a larger file when it is chosen, before sending any of it, using `GET /api/upload`) | The `MAX_UPLOAD_BYTES` environment variable of the web pod, read per request in `app/api/upload/route.ts` (default 1073741824, 1 GiB; not a `NEXT_PUBLIC_` value) | **The API's `MAX_UPLOAD_BYTES` setting: set both to the same number.** 1 GiB is the agreed limit for now; a larger one would also need the API's setting and an upload in blocks that can resume (not built, no follow-up planned). |

### Long recordings and the web app (DIAAT-408)

Two system feature flags in transcribe-api (admin > Feature flags; no web deploy) decide how long a recording may be and how an
upload is handled: `async_upload_preparation` (the API stores the original and answers at once; its worker converts it) and
`long_recordings_enabled` (recordings over 4 hours, up to 20 hours by default, which the worker cuts into parts; it takes effect only with the
first). Both are off by default and the web behaves as before. What the web does with them:

- The upload page's length hint is `max_recording_seconds` from `GET /api/flags` (4 hours until it has loaded, or for an API that
  does not send it; 20 hours by default with both flags on). Nothing to configure.
- `MAX_UPLOAD_BYTES` (web pod environment variable, default 1 GiB) **must equal the API's `MAX_UPLOAD_BYTES` setting**: a longer
  recording is bigger, and the web refuses a declared size over its own before reading any of it. See above.
- While the worker prepares a recording its job is `PENDING`: the job page says "Your recording is being prepared for
  transcription", shows no audio player and asks for no audio (there is none yet); the jobs table shows "Pending". No new status
  exists. A recording that cannot be prepared becomes a `FAILED` job whose message (`errorMessage`) is the sentence the upload would
  have given.
- A recording in parts has speakers labelled by part (`Part 1 · Speaker 0`, `Part 2 · Speaker 0`). The existing speaker editor
  ("Replace one" / "Replace all") renames them; giving the labels of several parts the same name makes them one speaker.
  The same person is a separate speaker in each part until then.
- Rollout order, rollback, settings and the AAT checklist are in transcribe-api's README ("Long recordings: rollout, rollback and
  operation").

## Tests

```bash
yarn test:unit       # vitest
yarn test:coverage   # vitest with coverage, as the pipeline runs it
yarn test:e2e        # playwright: every browser journey
yarn type-check
```

### Badges

The badges at the top show master's figures: unit coverage (lines) from the "Unit tests" workflow on each push to
master, and the mutation score from the nightly "Mutation tests" run. Each links to its workflow's runs. They are whole
percentages, rounded down, green at or above the target (90% coverage, 70% mutation score) and amber below.
`scripts/coverage-badges.mjs` draws them, and the workflows commit them to the `badges` branch, which holds nothing
else. GitHub can show a badge up to about five minutes after it changes.

### Test coverage

`yarn test:coverage` measures the app source: `app/`, `components/`, `hooks/`, `lib/` and `providers/`.
It writes HTML, Istanbul JSON, a JSON summary and lcov to `coverage/unit/`; Sonar reads the lcov, and the pipeline
keeps the HTML report with each build. The "Unit tests" GitHub Actions workflow runs it too, on each pull request and
push to master, for the badge.

The thresholds in `vitest.config.ts` fail the build when coverage drops below them. Lines are held at the 90% target
(DIAAT-409); statements, branches and functions sit about two points under the measured figures.

Not measured:
- `src/api/generated/`: the API client generated from transcribe-api's OpenAPI document (`yarn generate-api`).
- The tests themselves.

### Mutation testing

`yarn test:mutation` runs StrykerJS over the same source. It changes the code in small ways (mutants) and checks that
a unit test fails for each one; the score is the share of mutants the tests catch. The HTML and JSON reports go to
`reports/mutation/`.

The "Mutation tests" GitHub Actions workflow runs it on weekday nights, or by hand. A full run takes about three hours
on a fast laptop, so six jobs share the source (`scripts/mutation-shards.mjs`), and a last job adds them up
(`scripts/mutation-score.mjs`). The workflow fails when the score is below `MUTATION_SCORE_FLOOR` in the workflow, or
when a job's report is missing. The floor is raised as tests are added, up to 70% (DIAAT-409). The job summary shows
each job's score, and each job keeps its report.

To run one job's share: `MUTATION_SHARD=app yarn test:mutation`. To try a few files:
`yarn test:mutation --mutate lib/utils.ts`. A unit test checks that every source file is in exactly one share.

Not mutated:
- Static mutants (`ignoreStatic`): code that runs when a module loads. Each one reruns the whole suite, so together
  they would take most of the run time.
- Tailwind classes (`scripts/stryker-style-ignorer.mjs`): `className` values and the arguments of `cn()`, `cva()`,
  `clsx()`, `classNames()` and `twMerge()`. Unit tests do not assert styling.

Tests that read source files as text skip themselves under Stryker (`tests/mutation-testing.ts`), which runs them
against instrumented copies of the source.

A surviving mutant that no test can kill, because it changes nothing a user or caller could see, is marked where it is,
with the reason: `// Stryker disable next-line <mutator>: <reason>`.

There is no Stryker dashboard reporter: reports stay with the workflow run.

### Browser journeys

The Playwright journeys in `tests/e2e` and `tests/recording/e2e` run in the pipeline against
each PR's preview, after every deploy, signed in as the API's preview user (`/auth/preview-login`):

- `yarn test:smoke`, in the smoke stage: `tests/e2e/smoke.spec.ts`, read-only and quick.
- `yarn test:functional`, in the functional stage: every journey. A failed journey fails the build.

Both install Playwright's Chromium first, and write JUnit and an HTML report to `smoke-output/` or
`functional-output/`, which the pipeline keeps with the build. They test `TEST_URL`, which the
pipeline sets (`PLAYWRIGHT_BASE_URL` wins if set; `http://localhost:3000` otherwise).

Before the journeys, two set-up steps (`tests/e2e/setup`) sign the preview user in, working as a
judge, and upload a 30-second recording for each spec that needs one, then wait for the
transcripts. A preview transcribes every recording to the same fixed transcript, so the specs know
what to expect. Where the preview user's sign-in is not offered (AAT signs in through Entra only),
the journeys that need it skip themselves.

From your machine, against a PR preview (HMCTS VPN needed):

```bash
TEST_URL=https://transcribe-web-pr-<n>.preview.platform.hmcts.net yarn test:functional
```

## Outstanding

- **Design-system convergence.** Done: recording's own copy of the kit was deleted and
  every screen uses `components/ui` (DIAAT-550d). `tests/unit/no-second-kit.test.ts` keeps it gone.
- **Feature flags.** The merged decision makes flags, trunk-based development and
  per-directory CODEOWNERS conditions of accepting the C1 breach. None are in
  place yet.
- **Product title** is "BenchNotes" in all user-facing text (D19). The retired
  names ("ET Hearing", "Batch Audio Transcription", "Subtitle ET", "Judicial
  Transcribe", "Bench Notes", "Beta") do not appear in source: `tests/unit/naming.test.ts`
  fails if one comes back. One identifier keeps the old name on purpose: the
  `judicial-transcribe-cookie-preferences` cookie, so nobody's cookie choices are
  reset (D25).
- **One support contact** (D21). Every page that offers a way to get help reads
  it from `supportContact()` (`lib/support-contact.ts`), set by
  `NEXT_PUBLIC_SUPPORT_CONTACT` (an email address, or an https link such as a Halo
  route). Unset, it shows the default `JudicialTranscribe@justice.gov.uk` until the
  service owner chooses and monitors the real one. Do not write another address
  in source; the naming test fails on a second one.
- Wording and email templates that live outside this repo (per-jurisdiction
  wording in each database, GOV.UK Notify templates) are listed in
  `docs/naming-data-checklist.md`.
- The recording area's nav link is in the header but only renders behind
  dictation's AccessGate, so it has not been visually confirmed in an
  authenticated session.
