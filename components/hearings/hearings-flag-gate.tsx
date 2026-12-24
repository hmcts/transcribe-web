"use client";

import { notFound } from "next/navigation";
import type React from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { useRedesignFlag, useRuntimeFlags } from "@/providers/runtime-flags";

// DIAAT-548a, D18: the Hearings list is behind `redesign_hearings`. With the
// flag off the address is not a page (not found) and `/decisions` and
// `/recording` are as they were. It is not `NotAvailableInRole`, which is about
// permissions. Until the runtime flags have been read the deploy default is all
// there is, so a direct visit waits rather than flash a not-found page.
// `redesignManageLoaded` is the provider's "a read of the flags has succeeded"
// marker (not specific to Manage). Same shape as `TodayFlagGate`.

export function HearingsFlagGate({ children }: { children: React.ReactNode }) {
  const on = useRedesignFlag("redesign_hearings");
  const { redesignManageLoaded: flagsRead } = useRuntimeFlags();

  if (on) return children;
  if (!flagsRead) {
    return (
      <div
        role="status"
        className="mx-auto w-full max-w-[1280px] px-4 py-8 sm:px-6"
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
