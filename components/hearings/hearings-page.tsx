"use client";

import { Mic, Plus, Search, Upload } from "lucide-react";
import Link from "next/link";
import { usePathname, useRouter, useSearchParams } from "next/navigation";
import { useEffect, useMemo, useRef, useState } from "react";
import BackupRecovery from "@/components/audio/upload/backup-recovery";
import BackupUploader from "@/components/audio/upload/backup-uploader";
import { BulkBar } from "@/components/hearings/bulk-bar";
import {
  DeleteDialog,
  type DeleteDialogClose,
} from "@/components/hearings/delete-dialog";
import { HearingsFilters } from "@/components/hearings/hearings-filters";
import { HearingsPager } from "@/components/hearings/hearings-pager";
import { HearingsTable } from "@/components/hearings/hearings-table";
import { HearingRowActions } from "@/components/hearings/row-actions";
import { SourceNotices } from "@/components/hearings/source-notice";
import { useTranscriptPreview } from "@/components/hearings/use-transcript-preview";
import { TranscriptSheet } from "@/components/meetings-table/transcript-sheet";
import { Button } from "@/components/ui/button";
import { Skeleton } from "@/components/ui/skeleton";
import { useDictationHref } from "@/hooks/use-hearing-href";
import { useNewHearingOn } from "@/hooks/use-new-hearing-on";
import { track } from "@/lib/analytics";
import { announce } from "@/lib/announce";
import {
  bulkMarkIssued,
  bulkMarkMessage,
  deletedCountMessage,
} from "@/lib/hearings/actions";
import { useReferenceLabel } from "@/lib/hearings/labels";
import {
  nextSort,
  parseSourceParam,
  type SortKey,
  type SourceFilter,
  sortAnnouncement,
  withSourceParam,
} from "@/lib/hearings/list-state";
import {
  addRecordingHref,
  HEARING_RECORDINGS_HREF,
  NEW_HEARING_HREF,
} from "@/lib/hearings/routes";
import type { HearingListItem } from "@/lib/hearings/types";
import { useHearingList } from "@/lib/hearings/use-hearing-list";
import { useListState } from "@/lib/hearings/use-list-state";
import type { AudioBackup } from "@/lib/indexeddb-backup";
import { TOAST_DURATION_MS, toast } from "@/lib/toast";
import { useAccess } from "@/providers/access";
import { useJurisdiction } from "@/providers/jurisdiction";
import {
  useDictationEnabled,
  useRedesignFlag,
} from "@/providers/runtime-flags";
import { useTranscripts } from "@/providers/transcripts";

// DIAAT-548a: the Hearings list at /hearings (P:2230-2290 `views.hearings`).
// One list for what is two today: Decisions (dictations) and Recordings.
// Separate rows per source, never merged by case number (D20).
//
// Behind `redesign_hearings` (the layout's gate). Nothing here changes
// `/decisions` or `/recording`.

/** The page reads the clock once a minute: the date chips and "Updated ..." follow it. */
const CLOCK_TICK_MS = 60_000;

function useNowMinute(): Date {
  const [now, setNow] = useState(() => new Date());
  useEffect(() => {
    const id = setInterval(() => setNow(new Date()), CLOCK_TICK_MS);
    return () => clearInterval(id);
  }, []);
  return now;
}

// The skeletons are busy, not a live region: `aria-busy` on a `role="status"`
// element holds its announcements back. The words are in the page's one list
// status region below, which is mounted before the list is.
function LoadingHearings() {
  return (
    <div
      aria-busy="true"
      className="space-y-3 rounded-xl border border-border bg-card p-4 shadow-sm"
    >
      {[0, 1, 2, 3, 4].map((row) => (
        <Skeleton
          key={row}
          aria-hidden="true"
          className="h-12 w-full motion-reduce:animate-none"
        />
      ))}
    </div>
  );
}

export function HearingsPage() {
  const router = useRouter();
  // The workspace's draft with `hearing_workspace` on, else `/record?mode=mic`: no redirect hop.
  const dictationHref = useDictationHref();
  const pathname = usePathname();
  const searchParams = useSearchParams();
  const { can } = useAccess();
  const { current, hasHearingRecordings } = useJurisdiction();
  const dictationEnabled = useDictationEnabled();
  const newHearingOn = useNewHearingOn();
  const addRecordingOn = useRedesignFlag("redesign_add_recording");
  const referenceLabel = useReferenceLabel();

  const now = useNowMinute();
  // Phase 1 (the two live sources) shows four statuses only: "Ready to issue" would always be 0,
  // so its segment is not offered. The summary API (hearings-13, D29) gives the full vocabulary.
  const { items, loading, sources, fullVocabulary, refresh } = useHearingList();
  const typeParam = searchParams?.get("type") ?? null;
  const list = useListState(items, {
    initialSource: parseSourceParam(typeParam),
    now,
  });
  const { openMeeting, sheetProps } = useTranscriptPreview();
  const [retryingBackup, setRetryingBackup] = useState<AudioBackup | null>(
    null
  );

  // The text of the row menu's toasts, on the page too (D24).
  const [actionMessage, setActionMessage] = useState("");
  // Delete… from a row menu or the bulk bar: the confirm (hearings-7) is
  // mounted here, at page level, never inside a row.
  const [deleteRequest, setDeleteRequest] = useState<{
    items: HearingListItem[];
    scope: "row" | "bulk";
  } | null>(null);
  const { refreshMetadata } = useTranscripts();
  const [marking, setMarking] = useState(false);
  const markingRef = useRef(false);

  const h1Ref = useRef<HTMLHeadingElement>(null);
  const tableCardRef = useRef<HTMLDivElement>(null);
  const bulkDeleteRef = useRef<HTMLButtonElement>(null);
  // The row whose menu opened the confirm, to give focus back to its button.
  const deleteOpenerKey = useRef<string | null>(null);

  // Every selected row, whichever page it is on (the selection is cleared when
  // a filter changes, so none of these is hidden by a filter).
  const selectedItems = useMemo(
    () => items.filter((item) => list.selected.has(item.key)),
    [items, list.selected]
  );

  // `/hearings?type=recording` while already here (from the palette or a link)
  // sets the Source select. The ref keeps the effect to address changes, so
  // choosing from the select (which writes the address itself) is not undone.
  const sourceRef = useRef(list.state.source);
  sourceRef.current = list.state.source;
  const setSource = list.setSource;
  useEffect(() => {
    const wanted = parseSourceParam(typeParam);
    if (wanted !== sourceRef.current) setSource(wanted);
  }, [typeParam, setSource]);

  if (retryingBackup) {
    return (
      <BackupUploader
        backup={retryingBackup}
        onClose={() => setRetryingBackup(null)}
        onUploadSuccess={() => setRetryingBackup(null)}
      />
    );
  }

  const jurisdictionName = current?.name ?? null;
  const canDictate = can("dictation.use") && dictationEnabled;
  const canAddRecording = can("recording.own") && hasHearingRecordings;

  const changeSource = (value: SourceFilter) => {
    list.setSource(value);
    const query = withSourceParam(searchParams?.toString() ?? "", value);
    router.replace(`${pathname}${query}`);
  };

  const changePage = (page: number) => {
    list.setPage(page);
    h1Ref.current?.focus();
  };

  const primary = newHearingOn ? (
    <Button asChild>
      <Link href={NEW_HEARING_HREF}>
        <Plus aria-hidden="true" />
        New hearing
      </Link>
    </Button>
  ) : canDictate ? (
    <Button
      type="button"
      onClick={() => {
        track("start_new_recording_clicked", { mode: "mic" });
        router.push(dictationHref);
      }}
    >
      <Mic aria-hidden="true" />
      Dictate a decision
    </Button>
  ) : null;

  // Until Add a recording ships, the live /recording page is the only upload
  // UI: this must not be redirected to /hearings (parity P-19).
  const addRecording = canAddRecording ? (
    <Button asChild variant="outline">
      <Link
        href={addRecordingOn ? addRecordingHref() : HEARING_RECORDINGS_HREF}
      >
        <Upload aria-hidden="true" />
        Add a recording
      </Link>
    </Button>
  ) : null;

  // Copy and action follow what this role can do: no offer of an action it
  // cannot take, and no empty actions row.
  const emptyAction = primary ?? addRecording;
  const emptyCopy =
    primary && addRecording
      ? "Dictate a decision or upload a recording to create your first hearing."
      : primary
        ? "Dictate a decision to create your first hearing."
        : addRecording
          ? "Upload a recording to create your first hearing."
          : "Hearings you create will appear here.";

  const sortWord =
    list.state.sort === "ref" ? referenceLabel.toLowerCase() : list.state.sort;
  const caption = `Your hearings in ${jurisdictionName ?? "your jurisdiction"}, sorted by ${sortWord}`;

  // Sorting says what it did, politely, once, from the click (so nothing is said on first render):
  // aria-sort and the caption are only read on the header or the table.
  function changeSort(key: SortKey) {
    const next = nextSort(list.state, key);
    list.toggleSort(key);
    announce(sortAnnouncement(next.sort, next.dir, referenceLabel));
  }

  const nothingAtAll = list.overall === 0;

  // ── bulk actions and delete (hearings-7) ─────────────────────────────────

  // When the control that was used goes away with the selection, focus would
  // fall to the page; give it to the select-all checkbox instead. Focus that
  // is still somewhere real is left alone.
  const keepFocus = (find: () => HTMLElement | null | undefined) => {
    window.setTimeout(() => {
      const active = document.activeElement;
      if (!active || active === document.body) find()?.focus();
    }, 0);
  };
  const selectAllBox = () =>
    tableCardRef.current?.querySelector<HTMLElement>(
      '[aria-label="Select all hearings on this page"]'
    );

  const say = (text: string, ok: boolean) => {
    if (ok) toast.success(text, { duration: TOAST_DURATION_MS });
    // An error toast stays until it is dismissed (lib/toast, D24).
    else toast.error(text);
    setActionMessage(text);
  };

  const markSelected = async (issued: boolean) => {
    if (markingRef.current) return;
    markingRef.current = true;
    setMarking(true);
    const targets = selectedItems;
    try {
      const result = await bulkMarkIssued(targets, issued);
      try {
        await refreshMetadata();
      } catch (error) {
        console.error("Error refreshing the list:", error);
      }
      const { text, ok } = bulkMarkMessage(result);
      say(text, ok);
      // Rows that worked leave the selection; failed rows stay selected.
      if (result.failed.length === 0) {
        list.clearSelection();
      } else {
        const failed = new Set(result.failed.map((item) => item.key));
        list.deselect(
          targets.filter((item) => !failed.has(item.key)).map((i) => i.key)
        );
      }
    } finally {
      markingRef.current = false;
      setMarking(false);
    }
    keepFocus(selectAllBox);
  };

  const askDelete = (rows: HearingListItem[], scope: "row" | "bulk") => {
    deleteOpenerKey.current = scope === "row" ? (rows[0]?.key ?? null) : null;
    setDeleteRequest({ items: rows, scope });
  };

  const rowActionsButton = (key: string) => {
    const row = [
      ...(tableCardRef.current?.querySelectorAll<HTMLElement>("tr[data-key]") ??
        []),
    ].find((element) => element.dataset.key === key);
    return row?.querySelector<HTMLElement>('button[aria-label^="Actions for"]');
  };

  const firstRowLink = () =>
    tableCardRef.current?.querySelector<HTMLElement>(
      "tbody tr > :nth-child(2) a, tbody tr > :nth-child(2) button"
    ) ?? h1Ref.current;

  const deletedRows = async (rows: readonly HearingListItem[]) => {
    list.deselect(rows.map((row) => row.key));
    await refresh();
  };

  const closeDelete = ({ deleted, failed, total }: DeleteDialogClose) => {
    const openerKey = deleteOpenerKey.current;
    setDeleteRequest(null);
    if (deleted > 0 && failed === 0) {
      say(deletedCountMessage(deleted), true);
    } else if (failed > 0) {
      setActionMessage(
        `Deleted ${deleted} of ${total}. ${failed} couldn't be deleted.`
      );
    }
    // After a delete: the first row's reference, else the heading (P:2950).
    // After a cancel: back to the control that asked.
    window.setTimeout(() => {
      if (deleted > 0) {
        firstRowLink()?.focus();
      } else if (openerKey) {
        (rowActionsButton(openerKey) ?? h1Ref.current)?.focus();
      } else {
        (bulkDeleteRef.current ?? h1Ref.current)?.focus();
      }
    }, 0);
  };

  return (
    <div className="mx-auto w-full max-w-[1280px] px-4 py-8 sm:px-6">
      <TranscriptSheet {...sheetProps} />

      {deleteRequest ? (
        <DeleteDialog
          items={deleteRequest.items}
          scope={deleteRequest.scope}
          onDeleted={deletedRows}
          onClose={closeDelete}
        />
      ) : null}

      <header className="mb-6 flex flex-wrap items-start justify-between gap-4">
        <div className="min-w-0">
          {jurisdictionName ? (
            <p className="mb-1 text-sm font-medium uppercase tracking-wide text-muted-foreground">
              {jurisdictionName}
            </p>
          ) : null}
          <h1
            ref={h1Ref}
            tabIndex={-1}
            className="text-3xl font-bold tracking-tight focus:outline-none"
          >
            Hearings
          </h1>
          <p className="mt-1.5 text-sm text-muted-foreground">
            Every hearing in one place, with its recording, your notes and the
            decision.
          </p>
        </div>
        {primary || addRecording ? (
          <div className="flex flex-wrap items-center gap-2">
            {addRecording}
            {primary}
          </div>
        ) : null}
      </header>

      <SourceNotices
        sources={sources}
        jurisdictionName={jurisdictionName}
        onTryAgain={() => void refresh()}
      />

      {/* Live regions exist before they are filled (WCAG 4.1.3), so they sit
          outside the loading switch: loading, then the count, then the
          selection and the row menu's own words. */}
      <p className="sr-only" role="status" data-testid="list-status">
        {loading ? "Loading your hearings" : list.announcement}
      </p>
      <p className="sr-only" role="status" data-testid="selection-status">
        {list.selectionAnnouncement}
      </p>
      <p className="sr-only" role="status" data-testid="row-action-status">
        {actionMessage}
      </p>

      {loading ? (
        <LoadingHearings />
      ) : (
        <>
          <HearingsFilters
            list={list}
            referenceLabel={referenceLabel}
            fullVocabulary={fullVocabulary === true}
            onSourceChange={changeSource}
          />
          <BulkBar
            selected={selectedItems}
            busy={marking}
            onMark={(issued) => void markSelected(issued)}
            onDelete={() =>
              askDelete(
                selectedItems.filter((item) => item.can.delete),
                "bulk"
              )
            }
            onClear={() => {
              list.clearSelection();
              keepFocus(selectAllBox);
            }}
            deleteRef={bulkDeleteRef}
          />

          <div
            ref={tableCardRef}
            className="rounded-xl border border-border bg-card text-card-foreground shadow-sm"
          >
            {list.pageItems.length > 0 ? (
              <HearingsTable
                items={list.pageItems}
                caption={caption}
                referenceLabel={referenceLabel}
                sort={list.state.sort}
                dir={list.state.dir}
                onSort={changeSort}
                selected={list.selected}
                pageSelection={list.pageSelection}
                onToggle={list.toggleSelected}
                onTogglePage={list.selectPage}
                onOpenSheet={(item: HearingListItem) => {
                  if (item.meeting) void openMeeting(item.meeting);
                }}
                renderActions={(item) => (
                  <HearingRowActions
                    item={item}
                    onOpenSheet={(row) => {
                      if (row.meeting) void openMeeting(row.meeting);
                    }}
                    onDelete={(row) => askDelete([row], "row")}
                    onAnnounce={setActionMessage}
                  />
                )}
                now={now}
              />
            ) : (
              <div className="px-6 py-12 text-center">
                <div
                  className="mx-auto mb-3 flex size-10 items-center justify-center rounded-full bg-muted text-muted-foreground"
                  aria-hidden="true"
                >
                  <Search className="size-5" />
                </div>
                <h2 className="text-base font-semibold">
                  {nothingAtAll ? "No hearings yet" : "No hearings match"}
                </h2>
                <p className="mx-auto mb-4 mt-1.5 max-w-prose text-sm text-muted-foreground">
                  {nothingAtAll
                    ? emptyCopy
                    : "Try a different search, or reset the filters."}
                </p>
                {nothingAtAll ? (
                  emptyAction ? (
                    <div className="flex flex-wrap items-center justify-center gap-2">
                      {emptyAction}
                    </div>
                  ) : null
                ) : (
                  <Button
                    type="button"
                    variant="outline"
                    onClick={list.resetFilters}
                  >
                    Reset filters
                  </Button>
                )}
              </div>
            )}
          </div>

          {list.pageItems.length > 0 ? (
            <HearingsPager
              page={list.page}
              pages={list.pages}
              total={list.total}
              overall={list.overall}
              onPage={changePage}
            />
          ) : null}
        </>
      )}

      {/* The re-upload is a dictation call the API refuses with 403
          `dictation_disabled` while dictation is off, so the list of
          recoverable recordings is offered only while it can work (P-3). */}
      {canDictate ? (
        <div className="mt-10">
          <BackupRecovery onRetryUpload={setRetryingBackup} />
        </div>
      ) : null}
    </div>
  );
}

export default HearingsPage;
