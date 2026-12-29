import { saveBlob } from "@/lib/download";
import { createDecision, fetchDecisionFile } from "./api";
import type { DecisionDocument, DecisionSource, DecisionState } from "./types";

// DIAAT-544 (decision-15): Download Word. Saves the decision's Word file.
//
// - A stored hearing: when no decision is stored yet (`state: "none"`) the draft is stored first
//   (`PUT /{h}`, idempotent), so the file is made from the stored decision and the page and the file
//   cannot differ; then `GET /{h}/document`.
// - `/hearing/current` (a draft's inputs): nothing can be stored there, so `POST /document` with the
//   inputs (stateless).
// - The name is the API's (`Content-Disposition`, DA-9: the case reference, with "(draft)" while
//   incomplete). `lib/download.ts`'s `downloadTranscriptDocument` is not touched.
// - Nothing is written to disk unless the whole file came: a failure throws before `saveBlob`
//   (AC 6.1.4).
// - Nothing here logs, tracks or reports (DIAAT-298): no file name, case reference or text leaves the page.

export const FALLBACK_FILE_NAME = "decision.docx";

/** Control characters and the characters that reorder text (a name that reads backwards on screen). */
function isUnsafe(char: string): boolean {
  const code = char.charCodeAt(0);
  return (
    code <= 0x1f ||
    code === 0x7f ||
    code === 0x200e ||
    code === 0x200f ||
    (code >= 0x202a && code <= 0x202e) ||
    (code >= 0x2066 && code <= 0x2069)
  );
}

/** A name a browser may be given: no path, no control or direction characters; "" when nothing is left. */
function safeName(raw: string): string {
  const clean = Array.from(raw)
    .filter((char) => !isUnsafe(char))
    .join("");
  const base = clean.split(/[\\/]/).pop() ?? "";
  return base.trim().replace(/^\.+/, "");
}

function decodeExtended(value: string): string | null {
  // RFC 5987: charset'language'percent-encoded. Only UTF-8 and ISO-8859-1 are decoded.
  const match = /^([^']*)'[^']*'(.*)$/.exec(value);
  const charset = (match?.[1] ?? "UTF-8").toLowerCase();
  const encoded = match ? match[2] : value;
  try {
    if (charset === "utf-8" || charset === "") {
      return decodeURIComponent(encoded);
    }
    if (charset === "iso-8859-1") {
      return encoded.replace(/%([0-9a-f]{2})/gi, (_all, hex: string) =>
        String.fromCharCode(Number.parseInt(hex, 16))
      );
    }
  } catch {
    // A bad escape: the plain `filename=` is tried next.
  }
  return null;
}

/** The value of one parameter of a `Content-Disposition` header: quoted (with `\\` escapes) or a token. */
function parameter(header: string, name: string): string | null {
  const match = new RegExp(
    `(?:^|[;\\s])${name}\\s*=\\s*(?:"((?:[^"\\\\]|\\\\.)*)"|([^;\\s]+))`,
    "i"
  ).exec(header);
  if (!match) return null;
  return match[1] !== undefined
    ? match[1].replace(/\\(.)/g, "$1")
    : (match[2] ?? null);
}

/**
 * The file name a `Content-Disposition` header gives: `filename*=` (RFC 5987), then `filename=`, then
 * `decision.docx`. A name with spaces and brackets ("IA-1 (draft).docx") comes back as it was sent.
 */
export function fileNameFrom(header: string | null | undefined): string {
  if (header) {
    const extended = parameter(header, "filename\\*");
    const fromExtended = extended ? decodeExtended(extended) : null;
    const first = fromExtended ? safeName(fromExtended) : "";
    if (first) return first;
    const plain = parameter(header, "filename");
    const second = plain ? safeName(plain) : "";
    if (second) return second;
  }
  return FALLBACK_FILE_NAME;
}

export interface DownloadOptions {
  /**
   * The document's state as the page holds it. A stored hearing with `none` is stored first. The
   * default `none` is the safe one: storing is idempotent.
   */
  state?: DecisionState;
  /** Told the stored decision as soon as it was made, so the page can take it (it is no longer "none"). */
  onStored?: (document: DecisionDocument) => void;
}

/**
 * Makes and saves the Word file. Resolves with the name it was saved under; throws a `DecisionError`
 * when anything failed, having saved nothing.
 */
export async function downloadDecision(
  source: DecisionSource,
  { state = "none", onStored }: DownloadOptions = {}
): Promise<string> {
  if (source.kind === "hearing" && state === "none") {
    const stored = await createDecision(source.hearingId);
    onStored?.(stored);
  }
  const { blob, contentDisposition } = await fetchDecisionFile(source);
  const name = fileNameFrom(contentDisposition);
  saveBlob(blob, name);
  return name;
}
