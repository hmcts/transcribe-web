import { apiClient } from "@/lib/api-client";
import { DecisionError, DOCUMENT_CODES, fallbackMessage } from "./errors";
import { decisionPaths } from "./paths";
import type {
  DecisionDocument,
  DecisionInputs,
  DecisionSource,
  DecisionStatusTarget,
  DecisionVersionPage,
  DecisionVersionSummary,
  QuoteTarget,
} from "./types";

// DIAAT-562, DIAAT-539, DIAAT-544, DIAAT-543, DIAAT-545: the typed client of the decision routes
// (specs/decision-ask.md 2.2). Every call goes through `apiClient.request`, which adds the
// jurisdiction header and handles a signed-out session.
//
// DA-3 / DIAAT-322: **every write sends `JSON.stringify(body)` with `Content-Type:
// application/octet-stream`**, as `saveTemplate` does. Front Door's WAF reads a JSON body and
// blocks a judge's text when it looks like code. A request with no body (a create, a delete)
// carries the same type, so no write of this area is ever labelled `application/json`.
//
// Nothing here logs, tracks or reports: no judge text goes to `console`, `track()` or
// telemetry (DIAAT-298). A failed call throws a `DecisionError`; it never changes anything the
// caller holds (AC-X15): the caller's state is only replaced by an answer it chose to apply.

export const DECISION_CONTENT_TYPE = "application/octet-stream";

/** How long one call may take before it is abandoned (as `LIVE_DRAFT_SAVE_TIMEOUT_MS`). */
export const DECISION_REQUEST_TIMEOUT_MS = 15_000;

/** The version list's page size (`decision-7`). */
export const VERSIONS_PAGE_SIZE = 50;

interface CallOptions {
  method?: "GET" | "POST" | "PUT" | "DELETE";
  body?: unknown;
  as?: "json" | "blob";
  timeoutMs?: number;
  /** A refusal that says the decision is not as expected carries the decision as it is now: read for this hearing. */
  conflictFor?: string;
}

/** What a call answered: the body, and for a file the header that names it. */
interface CallResult<T> {
  data: T | undefined;
  contentDisposition?: string;
}

async function callFull<T>(
  endpoint: string,
  {
    method = "GET",
    body,
    as = "json",
    timeoutMs = DECISION_REQUEST_TIMEOUT_MS,
    conflictFor,
  }: CallOptions = {}
): Promise<CallResult<T>> {
  const controller = new AbortController();
  let timedOut = false;
  const timer = setTimeout(() => {
    timedOut = true;
    controller.abort();
  }, timeoutMs);
  try {
    const init: RequestInit = { method, signal: controller.signal };
    if (body !== undefined) init.body = JSON.stringify(body);
    if (method !== "GET") {
      init.headers = { "Content-Type": DECISION_CONTENT_TYPE };
    }
    const response = await apiClient.request<T>(endpoint, init, { as });
    if (response.error === undefined) {
      return {
        data: response.data,
        contentDisposition: response.contentDisposition,
      };
    }

    const status = response.status ?? 0;
    const code =
      response.code ??
      (status === 0 ? (timedOut ? "timeout" : "network") : "unknown");
    // The API's own sentence when it gave one; a transport failure's message is the browser's, not ours.
    const message =
      status === 0 || !response.error ? fallbackMessage(0) : response.error;
    let current: DecisionDocument | undefined;
    if (status === 409 && conflictFor && DOCUMENT_CODES.includes(code)) {
      current = await readCurrent(conflictFor);
    }
    throw new DecisionError({
      status,
      code,
      message,
      problems: response.problems,
      document: current,
      requestId: response.requestId,
    });
  } finally {
    clearTimeout(timer);
  }
}

async function call<T>(
  endpoint: string,
  options?: CallOptions
): Promise<T | undefined> {
  return (await callFull<T>(endpoint, options)).data;
}

/**
 * The decision as it is now, for a refusal that has to hand it to the caller. `apiClient.request`
 * keeps only the refusal's code, message and problems from the body, so the document comes from
 * one more read. A read that fails leaves it out; the refusal is still thrown.
 */
async function readCurrent(
  hearingId: string
): Promise<DecisionDocument | undefined> {
  try {
    return await call<DecisionDocument>(decisionPaths.hearing(hearingId));
  } catch {
    return undefined;
  }
}

async function documentCall(
  endpoint: string,
  options?: CallOptions
): Promise<DecisionDocument> {
  const data = await call<DecisionDocument>(endpoint, options);
  if (data === undefined) {
    throw new DecisionError({
      status: 0,
      code: "unknown",
      message: "The decision service sent no answer.",
    });
  }
  return data;
}

/** A delete answers with the document, or with nothing (204): then it is read. */
async function documentOrRead(
  hearingId: string,
  endpoint: string,
  options: CallOptions
): Promise<DecisionDocument> {
  const data = await call<DecisionDocument>(endpoint, options);
  return data ?? documentCall(decisionPaths.hearing(hearingId));
}

/** The decision a draft's inputs make (`state: "none"`, nothing stored). */
export function previewDecision(
  inputs: DecisionInputs
): Promise<DecisionDocument> {
  return documentCall(decisionPaths.preview(), {
    method: "POST",
    body: inputs,
  });
}

/**
 * A hearing's decision: the stored one, or, when none is stored, the one the hearing's own
 * answers and dictation make (`state: "none"`). Reading never stores anything (DA-7).
 */
export function getDecision(hearingId: string): Promise<DecisionDocument> {
  return documentCall(decisionPaths.hearing(hearingId));
}

/** Store the draft (idempotent); needs the hearing's template. */
export function createDecision(hearingId: string): Promise<DecisionDocument> {
  return documentCall(decisionPaths.hearing(hearingId), {
    method: "PUT",
    conflictFor: hearingId,
  });
}

/**
 * Mark as ready or issued, or go back to draft (`draft` from `issued` makes a new version).
 * `version` is the document's, the concurrency token: a stale one is a 409 `decision_changed`.
 */
export function setDecisionStatus(
  hearingId: string,
  to: DecisionStatusTarget,
  version: number | null
): Promise<DecisionDocument> {
  return documentCall(decisionPaths.status(hearingId), {
    method: "POST",
    body: { to, version },
    conflictFor: hearingId,
  });
}

/** Save one box's paragraphs (plain text). The first edit creates the stored decision (`version: null`). */
export function saveBlock(
  hearingId: string,
  tag: string,
  paragraphs: string[],
  version: number | null
): Promise<DecisionDocument> {
  return documentCall(decisionPaths.block(hearingId, tag), {
    method: "PUT",
    body: { paragraphs, version },
    conflictFor: hearingId,
  });
}

/** Take a box's edit away: it follows the filled-in text again. */
export function resetBlock(
  hearingId: string,
  tag: string,
  version?: number | null
): Promise<DecisionDocument> {
  const query =
    version === undefined || version === null ? "" : `?version=${version}`;
  return documentOrRead(
    hearingId,
    `${decisionPaths.blockEdit(hearingId, tag)}${query}`,
    { method: "DELETE", conflictFor: hearingId }
  );
}

function pageOf(raw: unknown, limit: number): DecisionVersionPage {
  const list = Array.isArray(raw)
    ? raw
    : ((raw as { versions?: unknown; items?: unknown } | null)?.versions ??
      (raw as { items?: unknown } | null)?.items);
  const versions = (
    Array.isArray(list) ? list : []
  ) as DecisionVersionSummary[];
  const next = (raw as { next_before?: unknown } | null)?.next_before;
  const nextBefore =
    typeof next === "number"
      ? next
      : next === null
        ? null
        : versions.length >= limit
          ? (versions[versions.length - 1]?.number ?? null)
          : null;
  return { versions, nextBefore };
}

/** The versions, newest first, `limit` (50) at a time; pass `before` (a version number) for the next page. */
export async function listVersions(
  hearingId: string,
  {
    before,
    limit = VERSIONS_PAGE_SIZE,
  }: { before?: number; limit?: number } = {}
): Promise<DecisionVersionPage> {
  const query = new URLSearchParams({ limit: String(limit) });
  if (before !== undefined) query.set("before", String(before));
  const raw = await call<unknown>(
    `${decisionPaths.versions(hearingId)}?${query.toString()}`
  );
  return pageOf(raw, limit);
}

/** An older version, read only (`view` is set on the document). */
export function getVersion(
  hearingId: string,
  number: number
): Promise<DecisionDocument> {
  return documentCall(decisionPaths.version(hearingId, number));
}

/** A restore's answer: the decision as it now stands, and the Details answers it changed. */
export interface RestoredDecision {
  document: DecisionDocument;
  /** Tag to answer; `null` is an answer the restore cleared. Empty when Details did not change. */
  restoredAnswers: Record<string, unknown>;
}

/**
 * Put back a version's text and answers (DIAAT-543 AC 5.1.3): the answers in Details as they were,
 * and the version's words in its boxes; never the notes. The server has stored the answers too: the
 * page shows them in Details (`restoredAnswers`). `version` is the current document's.
 */
export async function restoreVersion(
  hearingId: string,
  number: number,
  version: number | null
): Promise<RestoredDecision> {
  const answer = await documentCall(decisionPaths.restore(hearingId, number), {
    method: "POST",
    body: { version },
    conflictFor: hearingId,
  });
  const { restored_answers: raw, ...document } = answer as DecisionDocument & {
    restored_answers?: unknown;
  };
  const restoredAnswers =
    raw && typeof raw === "object" && !Array.isArray(raw)
      ? (raw as Record<string, unknown>)
      : {};
  return { document: document as DecisionDocument, restoredAnswers };
}

/** "Create version"'s answer: the decision, the version now kept, and whether this call kept it. */
export interface CreatedVersion {
  document: DecisionDocument;
  /** The number of the version the judge now has. */
  number: number;
  /** False when nothing had changed since that version, so nothing was written. */
  created: boolean;
}

/**
 * "Create version" (agreed 2026-12-31): saving never makes a version; this keeps the decision as it
 * now stands as a version, and later saves go into a new one.
 */
export async function createVersion(
  hearingId: string
): Promise<CreatedVersion> {
  const answer = await documentCall(decisionPaths.versions(hearingId), {
    method: "POST",
  });
  const {
    version_number: number,
    created,
    ...document
  } = answer as DecisionDocument & {
    version_number?: unknown;
    created?: unknown;
  };
  return {
    document: document as DecisionDocument,
    number: typeof number === "number" ? number : 0,
    created: created === true,
  };
}

/** Quote a passage: ids only; the server reads the segment (DA-15). */
export function addQuote(
  hearingId: string,
  target: QuoteTarget
): Promise<DecisionDocument> {
  return documentCall(decisionPaths.quotes(hearingId), {
    method: "POST",
    body: { job_id: target.job_id, segment_id: target.segment_id },
    conflictFor: hearingId,
  });
}

export function removeQuote(
  hearingId: string,
  quoteId: string
): Promise<DecisionDocument> {
  return documentOrRead(hearingId, decisionPaths.quote(hearingId, quoteId), {
    method: "DELETE",
    conflictFor: hearingId,
  });
}

/** The Word file and the header that names it (`Content-Disposition`, DA-9). */
export interface DecisionFile {
  blob: Blob;
  contentDisposition: string | undefined;
}

/**
 * The Word file (decision-15): of a hearing (stored, or built live), or of a draft's inputs.
 * `contentDisposition` is the API's name for the file (DA-9); `lib/decision/download.ts` saves it.
 */
export async function fetchDecisionFile(
  source: DecisionSource
): Promise<DecisionFile> {
  const { data, contentDisposition } =
    source.kind === "hearing"
      ? await callFull<Blob>(decisionPaths.hearingDocument(source.hearingId), {
          as: "blob",
        })
      : await callFull<Blob>(decisionPaths.document(), {
          method: "POST",
          body: source.inputs,
          as: "blob",
        });
  if (data === undefined) {
    throw new DecisionError({
      status: 0,
      code: "unknown",
      message: "The decision service sent no file.",
    });
  }
  return { blob: data, contentDisposition };
}

/** The file's bytes only; the page saves it with `downloadDecision` of `lib/decision/download.ts`. */
export async function downloadDecision(source: DecisionSource): Promise<Blob> {
  return (await fetchDecisionFile(source)).blob;
}
