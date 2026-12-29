"use client";

import { DetailsTab } from "@/components/workspace/details/details-tab";
import type { WorkspaceTab } from "@/lib/workspace/tabs";
import { NotesTab } from "./notes-tab";
import type { Dictation } from "./use-dictation";

/**
 * The Notes and Details tabs on `/hearing/current`: the Notes tab body (workspace-13) and the
 * hearing form, one under the other, each tab showing its own part. The record control is the
 * floating dock (`dock.tsx`, workspace-14), drawn by `DictationWorkspace` beside this. Submit hearing
 * is the header's one primary action (`extras.primaryAction`): it is not drawn here (AC-X16).
 *
 * Both parts stay mounted and a tab only hides the other (as the live page keeps its form, editor
 * and transcript mounted at once), so the speech session, the editor's content and the form's
 * answers survive a move between Notes and Details (SD-22).
 */
export function DictationPanels({
  dictation,
  tab,
  section,
}: {
  dictation: Dictation;
  tab: WorkspaceTab;
  /** The Notes section named in the address (`/notes/<section>`). */
  section?: string;
}) {
  return (
    <div
      className="flex flex-col gap-6 px-4 py-6 sm:px-6"
      // Another tab on show (a hearing entity's Transcript): nothing of this is drawn or takes
      // room, but it stays mounted, so the session and what was typed survive (SD-22).
      hidden={tab !== "notes" && tab !== "details"}
    >
      <section
        aria-labelledby="dictation-notes-heading"
        data-slot="workspace-notes"
        data-section={section}
        hidden={tab !== "notes"}
        className="flex flex-col gap-4"
      >
        <h2 id="dictation-notes-heading" className="sr-only">
          Notes
        </h2>
        <NotesTab
          dictation={dictation}
          section={section}
          visible={tab === "notes"}
        />
      </section>

      <DetailsTab dictation={dictation} active={tab === "details"} />
    </div>
  );
}
