"use client";

import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";
import type { HearingSources } from "@/lib/hearings/list-model";

// DIAAT-548a, spec 2.3.3: when one source of the list is not available the
// list shows the other with a notice that says why. It never errors.
//   - off (a switch is off, or the jurisdiction does not use recordings): a fact,
//     in amber, with an icon, so it is not colour alone;
//   - error (a fetch failed): red, `role="alert"`, with Try again.
// A role without the permission for a source has no notice (a permission is
// not a setting): that source is "unused", which says nothing.
//
// The live `DictationSwitchedOff` banner ("What you have already typed or
// dictated stays on this page...") is about a dictation page; it is not reused.
//
// Both are the kit's `Notice`: the fact is amber (`role="status"`), the failure
// red (`role="alert"`), each with its icon, so neither is colour alone.

export function SourceNotices({
  sources,
  jurisdictionName,
  onTryAgain,
}: {
  sources: HearingSources;
  jurisdictionName: string | null;
  onTryAgain: () => void;
}) {
  const facts: string[] = [];
  if (sources.dictation === "off") {
    facts.push("Dictations aren't shown because dictation is switched off.");
  }
  if (sources.recording === "off") {
    facts.push(
      `Recordings aren't used in ${jurisdictionName ?? "this jurisdiction"}.`
    );
  }
  const failed: string[] = [];
  if (sources.dictation === "error") failed.push("dictations");
  if (sources.recording === "error") failed.push("recordings");

  if (facts.length === 0 && failed.length === 0) return null;

  return (
    <div className="mb-4 space-y-2" data-testid="source-notices">
      {facts.map((text) => (
        <Notice key={text} variant="amber">
          {text}
        </Notice>
      ))}
      {failed.length > 0 ? (
        <Notice
          variant="red"
          actions={
            <Button
              type="button"
              variant="outline"
              size="sm"
              onClick={onTryAgain}
            >
              Try again
            </Button>
          }
        >
          <span className="font-medium">
            We couldn&apos;t load your {failed.join(" and ")}. Try again.
          </span>
        </Notice>
      ) : null}
    </div>
  );
}
