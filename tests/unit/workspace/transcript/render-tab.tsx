import { TranscriptHandleProvider } from "@/components/workspace/transcript/transcript-handle";
import { TranscriptTab } from "@/components/workspace/transcript/transcript-tab";
import { HearingWorkspaceProvider } from "@/components/workspace/workspace-context";
import type { Hearing } from "@/lib/recording/types";

// Radix's radio group (the Rename speaker dialog of a passage) measures its items; jsdom has no
// observer. Every suite renders the tab through this module, so the stub is set once here.
class ResizeObserverStub {
  observe() {
    // No-op for jsdom.
  }
  unobserve() {
    // No-op for jsdom.
  }
  disconnect() {
    // No-op for jsdom.
  }
}
globalThis.ResizeObserver ??= ResizeObserverStub;
Element.prototype.hasPointerCapture ??= () => false;
Element.prototype.releasePointerCapture ??= () => undefined;
Element.prototype.setPointerCapture ??= () => undefined;

/**
 * The Transcript tab as the workspace mounts it: inside the provider that holds the hearing.
 * The retargeted suites of the old hearing view render this where they rendered the view.
 */
export function TranscriptTabInWorkspace({
  initialHearing,
}: {
  initialHearing: Hearing;
}) {
  return (
    <HearingWorkspaceProvider
      hearingId={initialHearing.id}
      initialHearing={initialHearing}
    >
      <TranscriptHandleProvider>
        <TranscriptTab />
      </TranscriptHandleProvider>
    </HearingWorkspaceProvider>
  );
}
