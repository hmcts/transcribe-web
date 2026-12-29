"use client";

import { notFound } from "next/navigation";
import type React from "react";
import { RequirePermission } from "@/components/access/require-permission";
import { Skeleton } from "@/components/ui/skeleton";
import { useNewHearingOn } from "@/hooks/use-new-hearing-on";
import { useFlagsRead } from "@/providers/runtime-flags";

// DIAAT-560a: New hearing is behind `redesign_new_hearing`, inside the Hearings layout (which needs
// `redesign_hearings` and, for the area, `dictation.use` or `recording.own`). Making a hearing
// record is `hearing.own` (the API's `POST /api/hearing-records`), so the page asks for that too.
// With the flag off the address is not a page. Same shape as `AddRecordingGate`.
//
// The flag makes today's 24-hour drafts durable (D30), so it stays off in production until the
// retention rule exists (D38). The page also needs `hearing_records` (the API answers 404
// `hearing_records_off` without it, and a create would fail) and `hearing_workspace` (the hearing
// opens in the workspace's notes, which the old recording page cannot show for a hearing with no
// recording): without all three the address is not a page (`useNewHearingOn`).
export function NewHearingGate({ children }: { children: React.ReactNode }) {
  const on = useNewHearingOn();
  // The first read has finished, successfully or not: a failed read leaves the deploy default, so
  // the address is then not a page.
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
    <RequirePermission anyOf={["hearing.own"]}>{children}</RequirePermission>
  );
}
