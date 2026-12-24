"use client";

import { Copy } from "lucide-react";
import Link from "next/link";
import { useState } from "react";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { Notice } from "@/components/ui/notice";
import { allText, type CopySource, copyAllText } from "@/lib/decision/copy-all";
import { toast } from "@/lib/toast";
import { tabHref } from "@/lib/workspace/tabs";

// DIAAT-539 AC 1.4.1 (P:2862): a hearing with no template has no document. The dictation is not lost:
// "Copy all text" copies every section and the notes, and "Choose a template" goes to Details. The same
// two actions follow the notice when the template a hearing was started with is no longer available
// (DIAAT-538 Q7, open), so the judge's words are never stuck.

type CopyState = "idle" | "copied" | "empty" | "failed";

const COPIED = "Copied all sections to the clipboard";

export function NoTemplate({
  hearingId,
  copySource,
  unavailable = false,
  offer = null,
}: {
  hearingId: string;
  /** What the dictation holds; absent where the workspace holds none (nothing to copy). */
  copySource: CopySource | null;
  /** The template the hearing was started with is no longer available (amber notice above). */
  unavailable?: boolean;
  /**
   * The template Details shows for a hearing that has none saved (one made by an upload): using it
   * here gives it to the hearing, so the decision can be made before any question is answered.
   */
  offer?: { name: string; onUse: () => Promise<void> } | null;
}) {
  const [copy, setCopy] = useState<CopyState>("idle");
  const [using, setUsing] = useState<"idle" | "busy" | "failed">("idle");

  const onUse = async () => {
    if (!offer || using === "busy") return;
    setUsing("busy");
    try {
      await offer.onUse();
      setUsing("idle");
    } catch {
      setUsing("failed");
    }
  };

  const onCopy = async () => {
    if (!copySource) return;
    try {
      const result = await copyAllText(copySource);
      setCopy(result);
      // The status line below is the announcement on the page; the toast is the usual one (D24).
      if (result === "copied") toast.success(COPIED);
    } catch {
      setCopy("failed");
    }
  };

  return (
    <div data-slot="decision-no-template" className="flex flex-col gap-4">
      {unavailable ? (
        <Notice variant="amber">
          The template this hearing was started with is no longer available, so
          its decision can&apos;t be shown.
        </Notice>
      ) : null}
      <EmptyState
        icon={<Copy />}
        title="This hearing has no template"
        description="Your dictation isn't turned into a document. Copy it into your own document, or choose a template to have BenchNotes fill one in."
        action={
          <div className="flex flex-wrap items-center justify-center gap-2">
            {offer ? (
              <Button
                type="button"
                aria-disabled={using === "busy"}
                onClick={() => void onUse()}
              >
                Use “{offer.name}”
              </Button>
            ) : null}
            {copySource ? (
              <Button
                type="button"
                variant={offer ? "outline" : undefined}
                onClick={() => void onCopy()}
              >
                <Copy aria-hidden="true" />
                Copy all text
              </Button>
            ) : null}
            <Button asChild variant="outline">
              <Link href={tabHref(hearingId, "details")}>
                Choose a template
              </Link>
            </Button>
          </div>
        }
      />
      {using === "failed" && offer ? (
        <p
          role="alert"
          data-slot="decision-use-template-failed"
          className="text-center text-sm font-medium"
        >
          The hearing could not be given “{offer.name}”. Try again.
        </p>
      ) : null}
      {/* Always on the page, so the first thing said in it is announced. */}
      <p
        role="status"
        data-slot="decision-copy-status"
        className="text-center text-sm text-muted-foreground"
      >
        {copy === "copied" ? COPIED : null}
        {copy === "empty" ? "There is nothing to copy yet." : null}
      </p>
      {copy === "failed" && copySource ? (
        // A copy the browser refused is said on the page and stays (D24); the text is there to select.
        <div
          role="alert"
          data-slot="decision-copy-failed"
          className="mx-auto flex w-full max-w-prose flex-col gap-2"
        >
          <p className="text-sm font-medium">
            The text could not be copied. Select it below and copy it yourself.
          </p>
          <textarea
            readOnly
            rows={8}
            aria-label="All the dictated text and your notes"
            defaultValue={allText(copySource)}
            className="w-full rounded-md border bg-background p-2 text-sm"
          />
        </div>
      ) : null}
    </div>
  );
}
