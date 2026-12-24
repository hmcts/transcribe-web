import { Button } from "@/components/ui/button";
import { Notice } from "@/components/ui/notice";

// DIAAT-543 (View): the banner at the top of the document column while an older version is on the
// page. A blue notice is a polite status, so a screen reader hears it when it appears. The way back
// is a button, not a link: the page changes its address without leaving the tab.
//
// TODO(content): the sentence is the spec's.

export function versionBannerText(number: number): string {
  return `Viewing version ${number}. This is read only.`;
}

export function VersionBanner({
  number,
  onBack,
}: {
  number: number;
  onBack: () => void;
}) {
  return (
    <Notice
      variant="blue"
      data-slot="decision-version-banner"
      className="mb-3.5"
      actions={
        <Button type="button" variant="outline" size="sm" onClick={onBack}>
          Back to the current draft
        </Button>
      }
    >
      {versionBannerText(number)}
    </Notice>
  );
}

/** The version is being read: a polite status, like the tab's own loading line. */
export function VersionLoading({ number }: { number: number }) {
  return (
    <div
      role="status"
      aria-busy="true"
      data-slot="decision-version-loading"
      className="py-10 text-center text-sm text-muted-foreground"
    >
      Loading version {number}…
    </div>
  );
}

/**
 * The version could not be read. A 404 (no such number: a shared link to a version that is not there)
 * cannot be fixed by trying again, so only the banner's way back is offered; any other failure has
 * Try again. Nothing else on the page changes (AC-X15).
 * TODO(content): stand-in wording.
 */
export function VersionCouldNotLoad({
  number,
  error,
  onRetry,
}: {
  number: number;
  error: { status: number; code: string; requestId?: string } | null;
  onRetry: () => void;
}) {
  const missing = error?.status === 404;
  return (
    <Notice
      variant="red"
      data-slot="decision-version-failed"
      actions={
        missing ? undefined : (
          <Button type="button" variant="outline" size="sm" onClick={onRetry}>
            Try again
          </Button>
        )
      }
    >
      {missing
        ? `Version ${number} can't be found in this decision. Go back to the current draft.`
        : `Version ${number} couldn't be loaded.`}
      {error?.requestId ? (
        <>
          {" "}
          <span className="whitespace-nowrap">Reference {error.requestId}</span>
        </>
      ) : null}
    </Notice>
  );
}
