// DA-3: every decision route is under `/api/decisions`, never `/api/hearings/<id>/decision`.
// Caddy sends `/api/hearings/*` and `/api/jobs/*` to the Next BFF, which has no decision routes,
// so a browser call there would 404 once deployed (specs/decision-ask.md 2.0.4 item 3).
// `tests/unit/decision/paths.test.ts` reads the Caddyfile and fails if any path built here
// matches its Next list.
//
// These are endpoints for `apiClient.request`, which puts `/api` in front.

const ROOT = "/decisions";
// A segment of only dots would be read as "this" or "up" by the browser and the proxy, so its dots are encoded too.
const enc = (segment: string) =>
  encodeURIComponent(segment).replace(/^\.+$/, (dots) =>
    "%2E".repeat(dots.length)
  );

export const decisionPaths = {
  preview: () => `${ROOT}/preview`,
  document: () => `${ROOT}/document`,
  hearing: (hearingId: string) => `${ROOT}/${enc(hearingId)}`,
  hearingDocument: (hearingId: string) => `${ROOT}/${enc(hearingId)}/document`,
  status: (hearingId: string) => `${ROOT}/${enc(hearingId)}/status`,
  block: (hearingId: string, tag: string) =>
    `${ROOT}/${enc(hearingId)}/blocks/${enc(tag)}`,
  blockEdit: (hearingId: string, tag: string) =>
    `${ROOT}/${enc(hearingId)}/blocks/${enc(tag)}/edit`,
  versions: (hearingId: string) => `${ROOT}/${enc(hearingId)}/versions`,
  version: (hearingId: string, number: number) =>
    `${ROOT}/${enc(hearingId)}/versions/${enc(String(number))}`,
  restore: (hearingId: string, number: number) =>
    `${ROOT}/${enc(hearingId)}/versions/${enc(String(number))}/restore`,
  quotes: (hearingId: string) => `${ROOT}/${enc(hearingId)}/quotes`,
  quote: (hearingId: string, quoteId: string) =>
    `${ROOT}/${enc(hearingId)}/quotes/${enc(quoteId)}`,
} as const;
