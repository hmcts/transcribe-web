"use client";

import { Copy } from "lucide-react";
import { useCallback, useRef, type WheelEvent } from "react";
import { PreferredNamePrompt } from "@/components/account/preferred-name-prompt";
import { SpeechDemo } from "@/components/audio/dictation";
import RecordAlertBanner from "@/components/audio/recording/record-alert-banner";
import SimpleEditor from "@/components/editor/tiptap-editor";
import { Button } from "@/components/ui/button";
import { Tabs, TabsContent, TabsList, TabsTrigger } from "@/components/ui/tabs";
import { useDockHeight } from "@/lib/shell/dock-height";
import cn from "@/lib/utils";
import { RecordingControl, SectionTabs } from "./dictation-controls";
import type { Dictation } from "./use-dictation";

const RECORD_NOTES_EDITOR_ID = "record-notes-editor";
const RECORD_TRANSCRIPT_TAB_ID = "record-transcript-tab";
const RECORD_NOTES_TAB_ID = "record-notes-tab";
const RECORD_TRANSCRIPT_PANEL_ID = "record-transcript-panel";
const RECORD_NOTES_PANEL_ID = "record-notes-panel";

/**
 * Today's `/record` page, drawn from the dictation state (`useDictation`): the footer with the
 * record control and Copy text or Submit hearing, the hearing form beside the transcript and
 * notes, and the three mobile views. Unchanged by the move out of `app/record/page.tsx`.
 */
export function LegacyDictationLayout({ dictation }: { dictation: Dictation }) {
  const {
    isRecordingActive,
    activeSection,
    setActiveSection,
    activeView,
    layoutMode,
    handleWorkspaceViewChange,
    handleNotesTabKeyDown,
    dictationSections,
    hasSectionChoice,
    hasHearingForm,
    hearingForm,
    recordAlert,
    dismissRecordAlert,
    recordingModeDescription,
    speechDemoKey,
    restoredTranscript,
    setSectionedTranscript,
    setSpeechReport,
    notesEditorKey,
    editorContent,
    setEditorContent,
    handleCitationClick,
    handleSubmitHearing,
    handleCopyText,
    isSubmitting,
  } = dictation;
  const formScrollContainerRef = useRef<HTMLDivElement | null>(null);
  // The footer holds the record/stop control and Copy/Submit, at the bottom of a page that fills
  // the screen. Its height is published as --dock-h so the toasts (every toast, with the shell on or
  // off), and the status banners and app footer under redesign_shell, fixed to the bottom, stack
  // above it instead of covering Start/Pause, Copy and Submit. Always on: with the shell off the
  // only things that read it are the toasts and the scroll padding.
  const footerRef = useRef<HTMLElement | null>(null);
  useDockHeight(footerRef, true);

  const handleFormGutterWheel = useCallback(
    (event: WheelEvent<HTMLDivElement>) => {
      const formContainer = formScrollContainerRef.current;
      if (!formContainer) return;

      const deltaMultiplier =
        event.deltaMode === 1
          ? 16
          : event.deltaMode === 2
            ? formContainer.clientHeight
            : 1;
      const nextTop = event.deltaY * deltaMultiplier;
      if (nextTop === 0) return;

      formContainer.scrollBy({ top: nextTop, behavior: "auto" });
    },
    []
  );

  const sectionTabs = <SectionTabs dictation={dictation} />;
  const recordingControl = <RecordingControl dictation={dictation} />;

  const workspaceToggleTabs = (
    <div
      role="tablist"
      aria-label="Workspace panel"
      className="inline-flex h-10 overflow-hidden rounded-md border border-border bg-muted p-1"
    >
      <button
        id={RECORD_TRANSCRIPT_TAB_ID}
        type="button"
        role="tab"
        aria-selected={activeView === "transcript"}
        aria-controls={RECORD_TRANSCRIPT_PANEL_ID}
        onClick={() => handleWorkspaceViewChange("transcript")}
        className={cn(
          "relative z-0 inline-flex h-full min-w-[80px] items-center justify-center whitespace-nowrap rounded-sm px-3 text-sm font-medium transition-all focus-visible:z-10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring focus-visible:ring-offset-0",
          activeView === "transcript"
            ? "bg-background text-neutral-950 shadow-sm dark:bg-neutral-950 dark:text-neutral-50"
            : "text-neutral-800 hover:bg-neutral-200 hover:text-neutral-950 dark:text-neutral-100 dark:hover:bg-neutral-800 dark:hover:text-neutral-50"
        )}
      >
        Transcript
      </button>
      <button
        id={RECORD_NOTES_TAB_ID}
        type="button"
        role="tab"
        aria-selected={activeView === "tiptap"}
        aria-controls={RECORD_NOTES_PANEL_ID}
        onClick={() => handleWorkspaceViewChange("tiptap")}
        onKeyDown={handleNotesTabKeyDown}
        className={cn(
          "relative z-0 inline-flex h-full min-w-[80px] items-center justify-center whitespace-nowrap rounded-sm px-3 text-sm font-medium transition-all focus-visible:z-10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-inset focus-visible:ring-ring focus-visible:ring-offset-0",
          activeView === "tiptap"
            ? "bg-background text-neutral-950 shadow-sm dark:bg-neutral-950 dark:text-neutral-50"
            : "text-neutral-800 hover:bg-neutral-200 hover:text-neutral-950 dark:text-neutral-100 dark:hover:bg-neutral-800 dark:hover:text-neutral-50"
        )}
      >
        Notes
      </button>
    </div>
  );

  return (
    <div className="fixed inset-0 top-[var(--chrome-top)] bg-background">
      {/* The first time they record: how their name appears (never mid-recording). */}
      {!isRecordingActive && <PreferredNamePrompt />}
      <div className="flex h-full flex-col">
        {/* First child of the page shell and outside every scroll container,
            so it is always on screen while something is wrong. */}
        <RecordAlertBanner
          alert={recordAlert}
          onDismiss={dismissRecordAlert}
          className="shrink-0"
        />
        <footer
          ref={footerRef}
          className="order-last border-t border-border bg-background"
        >
          <div className="mx-auto flex w-full max-w-[1280px] flex-wrap items-center justify-between gap-3 px-4 py-3 sm:px-6">
            <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2">
              {recordingControl}

              {layoutMode !== "mobile" && hasSectionChoice && (
                <div className="max-w-full shrink-0">{sectionTabs}</div>
              )}

              {layoutMode === "mobile" && (
                <Tabs
                  value={activeView}
                  onValueChange={handleWorkspaceViewChange}
                >
                  <TabsList className="inline-flex h-10 rounded-md border border-border bg-background">
                    {hasHearingForm && (
                      <TabsTrigger
                        value="form"
                        className="px-3 text-xs sm:text-sm"
                      >
                        Form
                      </TabsTrigger>
                    )}
                    <TabsTrigger
                      value="tiptap"
                      className="px-3 text-xs sm:text-sm"
                      onKeyDown={handleNotesTabKeyDown}
                    >
                      Editor
                    </TabsTrigger>
                    <TabsTrigger
                      value="transcript"
                      className="px-3 text-xs sm:text-sm"
                    >
                      Transcript
                    </TabsTrigger>
                  </TabsList>
                </Tabs>
              )}

              {layoutMode === "mobile" &&
                activeView === "transcript" &&
                hasSectionChoice && (
                  <div className="max-w-full shrink-0">{sectionTabs}</div>
                )}
            </div>

            <div className="flex items-center gap-2">
              {hasHearingForm ? (
                <Button
                  onClick={handleSubmitHearing}
                  disabled={isSubmitting}
                  size="sm"
                >
                  {isSubmitting ? "Submitting..." : "Submit hearing"}
                </Button>
              ) : (
                <Button onClick={handleCopyText} size="sm">
                  <Copy className="size-4" />
                  Copy text
                </Button>
              )}
            </div>
          </div>
        </footer>
        <div className="relative min-h-0 min-w-0 flex-1 bg-background">
          <div className="flex h-full w-full justify-center overflow-hidden">
            <div className="h-full w-full max-w-[1280px] min-w-0">
              {layoutMode === "wide" && (
                <div
                  className={cn(
                    "grid h-full min-h-0 min-w-0",
                    hasHearingForm
                      ? "grid-cols-[360px_minmax(0,1fr)] xl:grid-cols-[420px_minmax(0,1fr)] 2xl:grid-cols-[480px_minmax(0,1fr)]"
                      : "grid-cols-1"
                  )}
                >
                  {hasHearingForm && (
                    <aside className="relative h-full min-h-0 bg-muted/40">
                      <div
                        aria-hidden="true"
                        className="absolute inset-y-0 right-full w-[100vw] bg-muted/40"
                        onWheel={handleFormGutterWheel}
                      />
                      <div className="flex h-full w-full flex-col px-4 py-6 sm:px-6">
                        <div
                          ref={formScrollContainerRef}
                          className="min-h-0 flex-1 overflow-y-auto px-1"
                        >
                          {hearingForm}
                        </div>
                      </div>
                    </aside>
                  )}

                  <section className="relative h-full min-h-0 min-w-0 bg-background">
                    <Tabs
                      value={activeView === "form" ? "transcript" : activeView}
                      onValueChange={handleWorkspaceViewChange}
                      className="flex h-full min-h-0 flex-col"
                    >
                      <div className="mb-2 flex justify-end px-4 pt-6 sm:px-6">
                        {workspaceToggleTabs}
                      </div>
                      <TabsContent
                        forceMount
                        value="tiptap"
                        id={RECORD_NOTES_PANEL_ID}
                        aria-labelledby={RECORD_NOTES_TAB_ID}
                        className={cn(
                          "mt-0 min-h-0 flex-1",
                          activeView === "tiptap" ? "block" : "hidden"
                        )}
                      >
                        <div className="h-full overflow-y-auto px-4 pb-6 sm:px-6">
                          <SimpleEditor
                            key={notesEditorKey}
                            initialContent={editorContent}
                            onContentChange={setEditorContent}
                            isEditing
                            onCitationClick={handleCitationClick}
                            editorId={RECORD_NOTES_EDITOR_ID}
                            editorAriaLabel="Notes editor"
                            toolbarAriaLabel="Notes formatting toolbar"
                          />
                        </div>
                      </TabsContent>
                      <TabsContent
                        forceMount
                        value="transcript"
                        id={RECORD_TRANSCRIPT_PANEL_ID}
                        aria-labelledby={RECORD_TRANSCRIPT_TAB_ID}
                        tabIndex={-1}
                        className={cn(
                          "mt-0 min-h-0 flex-1",
                          activeView === "transcript" ? "block" : "hidden"
                        )}
                      >
                        <div className="flex h-full min-h-0 flex-col overflow-hidden px-4 pb-6 sm:px-6">
                          <p className="mb-2 text-xs text-muted-foreground">
                            Your transcript, hearing details and notes are saved
                            automatically and can be restored within 24 hours if
                            you leave this page.
                          </p>
                          <div className="flex h-full min-h-0 flex-col overflow-hidden">
                            <SpeechDemo
                              key={speechDemoKey}
                              initialTranscript={[]}
                              initialSectionedTranscript={restoredTranscript}
                              headerSubtitle={recordingModeDescription}
                              recordingActive={isRecordingActive}
                              activeSection={activeSection}
                              onActiveSectionChange={setActiveSection}
                              onTranscriptChange={setSectionedTranscript}
                              onSpeechSessionChange={setSpeechReport}
                              showRecordingControls={false}
                              showSectionTabs={false}
                              showSectionNames={hasSectionChoice}
                              sections={dictationSections}
                              embedded
                              className="min-h-0 flex-1"
                            />
                          </div>
                        </div>
                      </TabsContent>
                    </Tabs>
                  </section>
                </div>
              )}

              {layoutMode === "mobile" && (
                <div className="h-full min-w-0">
                  {hasHearingForm && (
                    <section
                      className={
                        activeView === "form" ? "h-full" : "hidden h-full"
                      }
                    >
                      <div className="h-full overflow-y-auto px-4 py-6">
                        {hearingForm}
                      </div>
                    </section>
                  )}

                  <section
                    className={
                      activeView === "tiptap" ? "h-full" : "hidden h-full"
                    }
                  >
                    <div className="h-full overflow-y-auto px-4 py-6">
                      <SimpleEditor
                        key={notesEditorKey}
                        initialContent={editorContent}
                        onContentChange={setEditorContent}
                        isEditing
                        onCitationClick={handleCitationClick}
                        editorId={RECORD_NOTES_EDITOR_ID}
                        editorAriaLabel="Notes editor"
                        toolbarAriaLabel="Notes formatting toolbar"
                      />
                    </div>
                  </section>

                  <section
                    className={
                      activeView === "transcript" ? "h-full" : "hidden h-full"
                    }
                  >
                    <div className="flex h-full min-h-0 flex-col overflow-hidden px-4 py-6">
                      <p className="mb-2 text-xs text-muted-foreground">
                        Your transcript, hearing details and notes are saved
                        automatically and can be restored within 24 hours if you
                        leave this page.
                      </p>
                      <SpeechDemo
                        key={speechDemoKey}
                        initialTranscript={[]}
                        initialSectionedTranscript={restoredTranscript}
                        headerSubtitle={recordingModeDescription}
                        recordingActive={isRecordingActive}
                        activeSection={activeSection}
                        onActiveSectionChange={setActiveSection}
                        onTranscriptChange={setSectionedTranscript}
                        onSpeechSessionChange={setSpeechReport}
                        showRecordingControls={false}
                        showSectionTabs={false}
                        showSectionNames={hasSectionChoice}
                        sections={dictationSections}
                        embedded
                        className="min-h-0 flex-1"
                      />
                    </div>
                  </section>
                </div>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
