"use client";

import {
  ChevronDown,
  ChevronsUpDown,
  ChevronUp,
  FileAudio,
} from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { FileName } from "@/components/recording/file-name";
import { JobProgress } from "@/components/recording/job-status/job-progress";
import { JobStatusBadge } from "@/components/recording/job-status/job-status-badge";
import { DeleteJobButton } from "@/components/recording/jobs-table/delete-job-button";
import {
  HearingDaysPopover,
  hasRunMetadata,
  JobMetadataPopover,
} from "@/components/recording/jobs-table/job-metadata-popover";
import { useHearingHref } from "@/hooks/use-hearing-href";
import {
  formatHearingDate,
  formatHearingDates,
} from "@/lib/recording/hearing-date";
import { dayStatusNotes, type HearingRow } from "@/lib/recording/hearing-rows";
import { countUnit, startTime } from "@/lib/recording/recording-label";
import type { JobStatus } from "@/lib/recording/types";

const TRANSCRIPT_LINK_LABEL: Record<JobStatus, string> = {
  COMPLETED: "View transcript →",
  FAILED: "View details →",
  PENDING: "View status →",
  PROCESSING: "View status →",
};

export type JobsSortKey =
  | "caseReference"
  | "hearingDate"
  | "uploadedAt"
  | "status";
export type SortDirection = "asc" | "desc";

interface JobsTableProps {
  jobs: HearingRow[];
  sortKey?: JobsSortKey;
  sortDirection?: SortDirection;
  onSortChange?: (key: JobsSortKey) => void;
  onDelete?: (jobId: string) => void;
}

// A pending row has nothing to show but its status unless the API says what
// stage it is at (DIAAT-435).
function showsProgress(row: HearingRow): boolean {
  if (row.status === "PROCESSING") return true;
  return row.status === "PENDING" && !!(row.inFlightDay ?? row).progress;
}

function HearingDateCell({ row }: { row: HearingRow }) {
  if (row.days) {
    const first = row.days[0];
    const last = row.days[row.days.length - 1];
    return (
      <>{formatHearingDates(first.hearingDate, last.hearingDate, "short")}</>
    );
  }
  if (!row.hearingDate) return null;
  const started = startTime(
    {
      hearingDate: row.hearingDate,
      recordingStartedAt: row.recordingStartedAt,
    },
    "short"
  );
  return (
    <div className="flex flex-col">
      <span>{formatHearingDate(row.hearingDate, "short")}</span>
      {started && <span className="text-xs">started {started}</span>}
    </div>
  );
}

function SortableHeader({
  label,
  sortKeyId,
  activeSortKey,
  sortDirection,
  onSortChange,
}: {
  label: string;
  sortKeyId: JobsSortKey;
  activeSortKey?: JobsSortKey;
  sortDirection?: SortDirection;
  onSortChange?: (key: JobsSortKey) => void;
}) {
  if (!onSortChange) {
    return <th className="px-4 py-3 text-left font-semibold">{label}</th>;
  }

  const isActive = activeSortKey === sortKeyId;
  const Icon = isActive
    ? sortDirection === "asc"
      ? ChevronUp
      : ChevronDown
    : ChevronsUpDown;

  return (
    <th className="px-4 py-3 text-left font-semibold">
      <button
        type="button"
        onClick={() => onSortChange(sortKeyId)}
        className={`flex items-center gap-1 text-left hover:text-foreground ${
          isActive ? "text-foreground" : "text-muted-foreground"
        }`}
      >
        {label}
        <Icon className="size-3.5" />
      </button>
    </th>
  );
}

export function JobsTable({
  jobs,
  sortKey,
  sortDirection,
  onSortChange,
  onDelete,
}: JobsTableProps) {
  const router = useRouter();
  // DIAAT-556: the workspace with `hearing_workspace` on, else the old page.
  const hearingHref = useHearingHref();

  if (jobs.length === 0) {
    return (
      <p className="text-center text-muted-foreground py-8">
        No transcription jobs yet. Upload an audio file to get started.
      </p>
    );
  }

  return (
    <div className="overflow-x-auto rounded-lg border border-border">
      <table className="w-full text-sm">
        <thead className="bg-muted/50">
          <tr>
            <SortableHeader
              label="Case reference"
              sortKeyId="caseReference"
              activeSortKey={sortKey}
              sortDirection={sortDirection}
              onSortChange={onSortChange}
            />
            <th className="px-4 py-3 text-left font-semibold">File</th>
            <SortableHeader
              label="Hearing date"
              sortKeyId="hearingDate"
              activeSortKey={sortKey}
              sortDirection={sortDirection}
              onSortChange={onSortChange}
            />
            <SortableHeader
              label="Uploaded"
              sortKeyId="uploadedAt"
              activeSortKey={sortKey}
              sortDirection={sortDirection}
              onSortChange={onSortChange}
            />
            <SortableHeader
              label="Status"
              sortKeyId="status"
              activeSortKey={sortKey}
              sortDirection={sortDirection}
              onSortChange={onSortChange}
            />
            <th className="px-4 py-3 text-left font-semibold">Transcript</th>
            <th className="px-4 py-3 text-left font-semibold">
              <span className="sr-only">Actions</span>
            </th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {jobs.map((job) => (
            <tr
              key={job.id}
              // Mouse convenience only — clicking anywhere on the row
              // navigates. Keyboard/assistive-tech users get a real <Link>
              // in the last cell instead (overriding <tr>'s role here would
              // destroy its table-row semantics for the cells within it).
              onClick={() => router.push(hearingHref(job.id))}
              className="hover:bg-muted/30 transition-colors cursor-pointer"
            >
              <td className="px-4 py-3 font-medium">
                <div className="max-w-64 wrap-anywhere">
                  {job.caseReference}
                </div>
              </td>
              <td className="px-4 py-3 text-muted-foreground">
                <div className="flex items-center gap-2 min-w-0">
                  <FileAudio className="size-4 shrink-0" />
                  {job.days ? (
                    <HearingDaysPopover
                      caseReference={job.caseReference}
                      days={job.days}
                    />
                  ) : hasRunMetadata(job) ? (
                    <JobMetadataPopover job={job} />
                  ) : (
                    <FileName name={job.audioFileName} className="max-w-48" />
                  )}
                </div>
              </td>
              <td className="px-4 py-3 text-muted-foreground">
                <HearingDateCell row={job} />
              </td>
              <td className="px-4 py-3 text-muted-foreground">
                {new Date(job.uploadedAt).toLocaleString("en-GB", {
                  day: "numeric",
                  month: "short",
                  year: "numeric",
                  hour: "2-digit",
                  minute: "2-digit",
                })}
              </td>
              <td className="px-4 py-3">
                <div className="flex flex-col gap-1">
                  <JobStatusBadge status={job.status} label={job.statusLabel} />
                  {showsProgress(job) && (
                    <JobProgress job={job.inFlightDay ?? job} compact />
                  )}
                  {dayStatusNotes(job).map((note) => (
                    <span
                      key={note.text}
                      className={`text-xs ${
                        note.tone === "error"
                          ? "text-destructive"
                          : "text-muted-foreground"
                      }`}
                    >
                      {note.text}
                    </span>
                  ))}
                </div>
              </td>
              <td className="px-4 py-3">
                <Link
                  href={hearingHref(job.id)}
                  onClick={(e) => e.stopPropagation()}
                  className="text-primary hover:underline font-medium focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary rounded"
                >
                  {TRANSCRIPT_LINK_LABEL[job.status]}
                </Link>
              </td>
              <td className="px-4 py-3">
                {onDelete && (
                  <DeleteJobButton
                    hearingId={job.id}
                    caseReference={job.caseReference}
                    dayCount={job.days?.length}
                    countedIn={job.days ? countUnit(job.days) : "day"}
                    onDeleted={onDelete}
                  />
                )}
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
