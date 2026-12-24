"use client";

import { notFound } from "next/navigation";
import type React from "react";
import { CouldNotLoad } from "@/components/states";
import { Skeleton } from "@/components/ui/skeleton";
import { useRedesignFlag, useRuntimeFlags } from "@/providers/runtime-flags";

// DIAAT-552a, D18: Today is behind `redesign_today`. With the flag off the
// address is not a page (not found), as it was before this change. Until the
// runtime flags have been read, the deploy default is all there is: where the
// runtime flag is on and the deploy default is off, a direct visit must wait
// rather than flash a not-found page.
//
// `redesignManageSettled` is the provider's "a read has succeeded or failed" and
// `redesignManageLoaded` its "a read has succeeded" (DIAAT-564); neither is specific
// to Manage. After a failed first read nobody has said that Today is off, so it is
// not called not found: the page says it could not load, and Try again reads the flags.

export function TodayFlagGate({ children }: { children: React.ReactNode }) {
  const on = useRedesignFlag("redesign_today");
  const { redesignManageLoaded, redesignManageSettled, reload } =
    useRuntimeFlags();

  if (on) return children;
  if (!redesignManageSettled) {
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
  if (!redesignManageLoaded)
    return <CouldNotLoad onRetry={() => void reload()} />;
  notFound();
}
