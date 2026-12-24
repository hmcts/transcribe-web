/**
 * The decision part of the local API stand-in (scripts/dev-mock-api.mjs). DEVELOPMENT ONLY, like
 * the rest of it: in-memory, trusts what the token says, never deployed.
 *
 * It serves what the first Decision screens read, from tests/fixtures/decision-documents.json (the
 * same documents as tests/fixtures/decision-document.ts, which the unit tests use), so the screens can be driven in a
 * browser before the real routes exist:
 *
 *   POST /api/decisions/preview     a stateless document from {template_id, values, ...}
 *   GET  /api/decisions/{h}         the document of one of the fixture hearings
 *
 * Every other /api/decisions route answers 404 `mock_not_implemented` (the writes, the versions,
 * the quotes and the Word file are added with the unit that first needs them).
 *
 * Built to the contract of specs/decision-ask.md 2.2, as the real routes are: permission
 * `hearing.own` (Judge), 404 `decision_tab_off` while the `decision_tab` flag is off (the mock's
 * flag is on only with MOCK_DECISION_TAB=true while the redesign is on, as for the real API), a body of
 * `application/octet-stream` or `application/json` only (415 otherwise), and a hearing that is not
 * one of the fixtures is a 404.
 *
 * It is NOT an implementation of the decision logic. The preview picks a fixture: no answer for
 * "Appellant" gives the incomplete document (a gap of each kind); an answer gives the complete one
 * with that answer in the appellant's box, so typing shows on the page.
 */
import { readFileSync } from "node:fs";

// tests/fixtures/decision-documents.json is made from tests/fixtures/decision-document.ts, and
// tests/unit/decision/fixtures.test.ts fails when the two differ (UPDATE_DECISION_FIXTURE=1 rewrites it).
// A JSON file, not the .ts, so this script runs on plain `node` as the rest of the mock does.
const FIXTURES = JSON.parse(readFileSync(new URL("../tests/fixtures/decision-documents.json", import.meta.url), "utf8"));
const FIXTURE_HEARING_IDS = FIXTURES.hearing_ids;
const FIXTURE_TEMPLATE_ID = FIXTURES.template_id;
const copy = (value) => structuredClone(value);
const completeDocument = () => copy(FIXTURES.complete);
const incompleteDocument = () => copy(FIXTURES.incomplete);
const issuedDocument = () => copy(FIXTURES.issued);
const twoDayDocument = () => copy(FIXTURES.two_day);

const MAX_BODY_BYTES = 1024 * 1024;

const HEARINGS = new Map([
  [FIXTURE_HEARING_IDS.complete, completeDocument],
  [FIXTURE_HEARING_IDS.incomplete, incompleteDocument],
  [FIXTURE_HEARING_IDS.issued, issuedDocument],
  [FIXTURE_HEARING_IDS.twoDay, twoDayDocument],
]);

/** The hearing ids this mock knows, for the startup log. */
export const DECISION_MOCK_HEARINGS = { ...FIXTURE_HEARING_IDS };

async function readText(req) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > MAX_BODY_BYTES) return null;
    chunks.push(chunk);
  }
  return Buffer.concat(chunks).toString();
}

const isText = (value) => typeof value === "string" && value.trim() !== "";

export function createDecisionMock({ send, refuse, flagOn }) {
  /** True when the request was a decision route and has been answered. */
  async function handle({ req, res, method, path, need }) {
    if (path !== "/api/decisions" && !path.startsWith("/api/decisions/")) return false;
    const preview = method === "POST" && path === "/api/decisions/preview";
    const read = /^\/api\/decisions\/([^/]+)$/.exec(path);
    const one = method === "GET" && read && read[1] !== "preview" && read[1] !== "document";
    if (!preview && !one) return false;

    // The gates in the API's order: permission, flag, then the body.
    if (!need("hearing.own")) return true;
    if (!flagOn("decision_tab")) {
      refuse(res, 404, "decision_tab_off", "The decision tab is not available.");
      return true;
    }

    if (one) {
      const build = HEARINGS.get(decodeURIComponent(read[1]));
      if (!build) {
        refuse(res, 404, "hearing_not_found", "Hearing not found.");
        return true;
      }
      send(res, 200, build());
      return true;
    }

    const type = String(req.headers["content-type"] ?? "").split(";")[0].trim().toLowerCase();
    if (type !== "application/octet-stream" && type !== "application/json") {
      refuse(res, 415, "unsupported_media_type", "Send the body as application/octet-stream.");
      return true;
    }
    const text = await readText(req);
    if (text === null) {
      refuse(res, 413, "too_large", "The request is too large.");
      return true;
    }
    let body;
    try {
      body = JSON.parse(text);
    } catch {
      body = null;
    }
    if (!body || typeof body !== "object" || Array.isArray(body) || typeof body.template_id !== "string") {
      refuse(res, 422, "invalid_body", "The request needs a template_id.");
      return true;
    }
    if (body.template_id !== FIXTURE_TEMPLATE_ID) {
      refuse(res, 404, "template_not_available", "This template is not available in this jurisdiction.");
      return true;
    }
    const values = body.values ?? {};
    if (typeof values !== "object" || Array.isArray(values)) {
      refuse(res, 400, "template_values_invalid", "The answers are not in the right form.");
      return true;
    }
    if (!isText(values.Appellant)) {
      send(res, 200, incompleteDocument());
      return true;
    }
    const doc = completeDocument();
    doc.blocks.Appellant.paragraphs = [{ text: values.Appellant.trim() }];
    send(res, 200, doc);
    return true;
  }
  return { handle };
}
