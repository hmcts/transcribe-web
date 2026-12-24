"use client";

import { notFound } from "next/navigation";
import type React from "react";
import { RequirePermission } from "@/components/access/require-permission";
import { HearingRecordingsOnly } from "@/components/jurisdiction/hearing-recordings-only";
import { Skeleton } from "@/components/ui/skeleton";
import { useFlagsRead, useRedesignFlag } from "@/providers/runtime-flags";

// DIAAT-560b: Add a recording is behind `redesign_add_recording`, inside the
// Hearings layout (which already needs `redesign_hearings` and, for the area,
// `dictation.use` or `recording.own`). That layout also admits a dictation-only
// user, who must not see this page: it asks for `recording.own` and for a
// jurisdiction that records hearings (DIAAT-330, DIAAT-373). With the flag off
// the address is not a page. Same shape as `HearingsFlagGate`.
export function AddRecordingGate({ children }: { children: React.ReactNode }) {
  const on = useRedesignFlag("redesign_add_recording");
  // The first read has finished, successfully or not: a failed read leaves the deploy default, so
  // the address is then not a page. (`redesignManageLoaded` is true after a success only, which
  // would leave the loading state on screen for good with the flags API down.)
  const flagsRead = useFlagsRead();

  if (!on) {
    if (!flagsRead) {
      return (
        <div
          role="status"
          className="mx-auto w-full max-w-[720px] px-4 py-8 sm:px-6"
        >
          <span className="sr-only">Loading</span>
          <Skeleton
            aria-hidden="true"
            className="h-10 w-72 motion-reduce:animate-none"
          />
        </div>
      );
    }
    notFound();
  }
  return (
    <RequirePermission anyOf={["recording.own"]}>
      <HearingRecordingsOnly>{children}</HearingRecordingsOnly>
    </RequirePermission>
  );
}
