import type { SectionedTranscript } from "@/components/audio/dictation/types";
import {
  copyToClipboard,
  dictationHtml,
  dictationText,
} from "@/lib/dictation-copy";

// DIAAT-539 AC 1.4.1: "Copy all text" on a hearing that has no template. It copies exactly what the
// dock's Copy text copies (`handleCopyText` in `use-dictation.tsx`): every section's entries, then the
// notes, as plain text and as formatted text for pasting into a word processor.
//
// It does not touch the dock's "copied, so you may clear" state: a judge who copies here has not been
// offered "Clear dictation" (Clear dictation is in Notes, DIAAT-333, `workspace-13`).

export interface CopySource {
  transcript: SectionedTranscript;
  notesHtml: string;
}

/** The plain text that is copied (also what a failed copy shows, so the judge can select it). */
export function allText({ transcript, notesHtml }: CopySource): string {
  return dictationText(transcript, notesHtml);
}

/**
 * Copy all the dictation and the notes to the clipboard. Resolves `"copied"`, or `"empty"` when there
 * is nothing to copy (nothing is written, so the clipboard is not emptied by a copy of nothing).
 * Rejects when the browser refuses; the caller shows the text instead.
 */
export async function copyAllText(
  source: CopySource
): Promise<"copied" | "empty"> {
  const text = allText(source);
  if (text.trim() === "") return "empty";
  await copyToClipboard(
    text,
    dictationHtml(source.transcript, source.notesHtml)
  );
  return "copied";
}
