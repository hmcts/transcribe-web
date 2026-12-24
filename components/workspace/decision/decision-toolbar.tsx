import { History } from "lucide-react";
import type { ReactNode } from "react";
import { Button } from "@/components/ui/button";
import {
  type DecisionDownload,
  DownloadButton,
  DownloadFeedback,
  useDecisionDownload,
} from "@/components/workspace/decision/download-button";
import {
  SaveFailureAlert,
  SaveStatus,
  type SaveView,
} from "@/components/workspace/decision/save-status";
import { ShowAnswersToggle } from "@/components/workspace/decision/show-answers-toggle";
import { SAVED_LINE_ID } from "@/components/workspace/decision/use-decision-state";
import { useDecisionAutosave } from "@/lib/decision/autosave-context";
import type { DecisionDocument, DecisionSource } from "@/lib/decision/types";

// DIAAT-539 AC 1.3.1 (P:2876-2877): "Built from <template name> (version n) · <state>", and the
// buttons for what the later units build. While an older version is on the page (`viewing`) Download
// Word is not offered. The version is left out when the template has none: a
// number is never invented. The line wraps below 1100 px with the buttons.

/** What each later unit puts in its place; none given, an inert stand-in shows where it goes. */
export interface ToolbarActions {
  /** Show answers from Details; the toggle of `decision-12` unless one is given. */
  showAnswers?: ReactNode;
  /** `decision-18`: the Versions button with its drawer (`VersionsControl`). Never on `/hearing/current`, which has no stored decision. */
  versions?: ReactNode;
}

/**
 * A stand-in for a button whose unit has not landed (the tab is behind `decision_tab`, off by
 * default). It does nothing, says so to assistive technology (`aria-disabled`) and is replaced by the
 * unit's own button through `ToolbarActions`.
 */
function Placeholder({
  unit,
  icon,
  children,
}: {
  unit: string;
  icon: ReactNode;
  children: ReactNode;
}) {
  return (
    <Button
      type="button"
      variant="outline"
      size="sm"
      aria-disabled="true"
      data-placeholder={unit}
      onClick={(event) => event.preventDefault()}
    >
      {icon}
      {children}
    </Button>
  );
}

export function DecisionToolbar({
  document: doc,
  showVersions,
  actions,
  source,
  onStored,
  download: sharedDownload,
  save,
  viewing = false,
}: {
  document: DecisionDocument;
  /** Where the Word file comes from (`decision-15`): the button is in every state. */
  source: DecisionSource;
  /** Told the decision the download stored first, so the page takes it. */
  onStored?: (document: DecisionDocument) => void;
  /**
   * The download the workspace holds (`decision-14`: the header's Download decision is the same one, so
   * two files are never made at once and the status line below is the one place that says so).
   */
  download?: DecisionDownload;
  /** False on `/hearing/current`: no stored decision, so no versions (2.0.4 item 6). */
  showVersions: boolean;
  actions?: ToolbarActions;
  /** The autosave's failure and its retry (`decision-17`): "Not saved" with Try again and the alert. */
  save?: SaveView;
  /**
   * An older version is on the page (`?version=n`, `decision-18`): the Word file is of the current
   * decision, so it is not offered while one is being read (DIAAT-543).
   */
  viewing?: boolean;
}) {
  const { template } = doc;
  const autosave = useDecisionAutosave();
  const own = useDecisionDownload({
    source,
    documentState: doc.state,
    onStored,
    flush: autosave?.flush,
  });
  const download = sharedDownload ?? own;
  return (
    <div className="decision-tools" data-slot="decision-toolbar">
      {/* The saved line: focus goes here after Make a new version (`decision-14`). */}
      <p
        id={SAVED_LINE_ID}
        tabIndex={-1}
        className="text-sm text-muted-foreground focus-visible:outline-2 focus-visible:outline-offset-2"
      >
        Built from{" "}
        <b className="font-semibold text-foreground">{template.name}</b>
        {template.version_number === null
          ? ""
          : ` (version ${template.version_number})`}
        {" · "}
        <SaveStatus document={doc} save={save} />
      </p>
      <div
        role="group"
        aria-label="Decision actions"
        className="flex flex-wrap items-center gap-2"
      >
        {actions?.showAnswers ?? <ShowAnswersToggle />}
        {showVersions
          ? (actions?.versions ?? (
              // The tab always gives the real button (`VersionsControl`); this stands in where the
              // toolbar is drawn on its own.
              <Placeholder
                unit="decision-18"
                icon={<History aria-hidden="true" />}
              >
                Versions
              </Placeholder>
            ))
          : null}
        {viewing ? null : <DownloadButton download={download} />}
      </div>
      <SaveFailureAlert save={save} />
      {viewing ? null : <DownloadFeedback download={download} />}
    </div>
  );
}
