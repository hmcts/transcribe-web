"use client";

import SimpleEditor from "@/components/editor/tiptap-editor";

export const NOTES_EDITOR_ID = "record-notes-editor";

/**
 * "My notes" (DIAAT-547, workspace-13): the judge's own notes, in the rich-text editor the
 * dictation page has always had (undo, redo, bold, italic, lists, heading). The live names stay:
 * the toolbar is "Notes formatting toolbar" and the text box "Notes editor". Printed after the
 * last dictated section (SD-6), so nothing here says they are private.
 */
export function MyNotes({
  editorKey,
  content,
  onChange,
  onCitationClick,
}: {
  /** A new key starts the editor again (the dictation was discarded). */
  editorKey: number;
  content: string;
  onChange: (content: string) => void;
  onCitationClick: (index: number) => void;
}) {
  return (
    <div className="flex flex-col gap-3 rounded-xl border bg-background p-4 shadow-sm sm:p-6">
      <h2 className="text-lg font-semibold">My notes</h2>
      <SimpleEditor
        key={editorKey}
        initialContent={content}
        onContentChange={onChange}
        isEditing
        onCitationClick={onCitationClick}
        editorId={NOTES_EDITOR_ID}
        editorAriaLabel="Notes editor"
        toolbarAriaLabel="Notes formatting toolbar"
      />
    </div>
  );
}
