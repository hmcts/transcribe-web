"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { AudioUpload } from "@/components/recording/audio-upload/audio-upload";
import { FilterableJobsSection } from "@/components/recording/jobs-table/filterable-jobs-section";
import { LegacyRedirect } from "@/components/shell/legacy-redirect";
import {
  JurisdictionSwitchError,
  onBeforeJurisdictionSwitch,
} from "@/lib/jurisdiction-switch";
import { apiPath } from "@/lib/recording/base-path";
import { recordingFetch } from "@/lib/recording/browser-fetch";
import {
  type HearingRow,
  hasTranscript,
  hearingRow,
  isInFlight,
  transcriptRow,
} from "@/lib/recording/hearing-rows";
import type { HearingSummary, TranscriptionJob } from "@/lib/recording/types";
import { legacyRow } from "@/lib/routes/redirects";
import { toast } from "@/lib/toast";
import { useWording } from "@/providers/jurisdiction";
import { useMultiDayHearings } from "@/providers/runtime-flags";

const POLL_INTERVAL_MS = 5000;

// DIAAT-560b, D18: the row for `/recording` in lib/routes/redirects.ts. With
// `redesign_add_recording` on it goes to the Recordings list on Hearings
// (`/hearings?type=recording`), where "Add a recording" opens the new page; with
// it off nothing changes. The page's own state (the fetch, the polling) is in
// `DashboardPage`, which only mounts when the page is shown (AC-X15). Decided once per load, so
// turning the redesign on does not end an upload that is under way here.
const ROW = legacyRow("/recording");

export default function RecordingPage() {
  return (
    <LegacyRedirect to={ROW.to} when={ROW.when} oncePerLoad>
      <DashboardPage />
    </LegacyRedirect>
  );
}

// DIAAT-428: one row per hearing, whatever its number of days.
async function fetchJobs(): Promise<HearingRow[]> {
  const response = await recordingFetch(apiPath("/api/hearings"), {
    cache: "no-store",
  });
  if (!response.ok) {
    throw new Error(`Failed to load hearings: ${response.status}`);
  }
  const body = await response.json();
  return (body.hearings as HearingSummary[])
    .filter((hearing) => hearing.days.length > 0)
    .map(hearingRow);
}

function DashboardPage() {
  const multiDayHearings = useMultiDayHearings();
  const wording = useWording();
  const [jobs, setJobs] = useState<HearingRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [uploading, setUploading] = useState(false);
  // Read inside the interval tick rather than as an effect dependency, so a
  // single interval lives for the component's lifetime instead of being
  // torn down and recreated on every job list update.
  const jobsRef = useRef<HearingRow[]>(jobs);
  jobsRef.current = jobs;

  const refresh = useCallback(async () => {
    try {
      setJobs(await fetchJobs());
    } catch (err) {
      console.error(err);
      toast.error("Could not load transcription jobs");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    refresh();
  }, [refresh]);

  // Poll while any hearing has a day still in flight; stop refetching as soon
  // as every day has reached a terminal state so the dashboard doesn't poll
  // forever.
  useEffect(() => {
    const id = setInterval(() => {
      if (jobsRef.current.some(isInFlight)) void refresh();
    }, POLL_INTERVAL_MS);
    return () => clearInterval(id);
  }, [refresh]);

  // DIAAT-332: a switch reloads the tab, which would cancel an upload in progress.
  const uploadingRef = useRef(false);
  uploadingRef.current = uploading;
  useEffect(
    () =>
      onBeforeJurisdictionSwitch(async () => {
        if (uploadingRef.current) throw new JurisdictionSwitchError("busy");
      }),
    []
  );

  const handleUploaded = useCallback(
    async (_job: TranscriptionJob, file: File) => {
      toast.success(`"${file.name}" submitted for transcription`);
      await refresh();
    },
    [refresh]
  );

  const handleDelete = useCallback((jobId: string) => {
    setJobs((prev) => prev.filter((job) => job.id !== jobId));
  }, []);

  const transcripts = jobs.filter(hasTranscript).map(transcriptRow);

  return (
    <div className="min-h-screen bg-background">
      {/* Header */}
      <header className="border-b border-border bg-white">
        <div className="max-w-5xl mx-auto px-4 py-4 flex items-center gap-3">
          {/* The jurisdiction's word for hearing recordings (DIAAT-553b): not a product name. */}
          <h1 className="text-xl font-bold text-foreground">
            {wording("nav.recordings")}
          </h1>
        </div>
      </header>

      <div className="max-w-5xl mx-auto px-4 py-8 space-y-10">
        {/* Upload section */}
        <section>
          <h2 className="text-lg font-semibold mb-4">Upload audio file</h2>
          <div className="max-w-xl">
            <AudioUpload
              onUploaded={handleUploaded}
              onBusyChange={setUploading}
              askHearingDate={multiDayHearings}
              askCaseReference
            />
          </div>
        </section>

        {/* Transcripts: hearings with at least one day complete, ready to open */}
        {loading ? (
          <section>
            <h2 className="text-lg font-semibold mb-4">Transcripts</h2>
            <p className="text-muted-foreground">Loading…</p>
          </section>
        ) : (
          <FilterableJobsSection
            title="Transcripts"
            jobs={transcripts}
            onDelete={handleDelete}
            defaultSortKey="hearingDate"
          />
        )}

        {/* Uploads: every job regardless of status — full history */}
        <FilterableJobsSection
          title="Uploads"
          jobs={jobs}
          onDelete={handleDelete}
        />
      </div>
    </div>
  );
}
