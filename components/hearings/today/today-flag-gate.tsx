"use client";

import { notFound } from "next/navigation";
import type React from "react";
import { Skeleton } from "@/components/ui/skeleton";
import { useRedesignFlag, useRuntimeFlags } from "@/providers/runtime-flags";

// DIAAT-552a, D18: Today is behind `redesign_today`. With the flag off the
// address is not a page (not found), as it was before this change. Until the
// runtime flags have been read, the deploy default is all there is: where the
// runtime flag is on and the deploy default is off, a direct visit must wait
// rather than flash a not-found page.
//
// `redesignManageLoaded` is the provider's "a read of the flags has
// succeeded" (DIAAT-564); it is not specific to Manage.

export function TodayFlagGate({ children }: { children: React.ReactNode }) {
  const on = useRedesignFlag("redesign_today");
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
