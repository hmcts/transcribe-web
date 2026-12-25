"use client";

import { useParams } from "next/navigation";
import type React from "react";
import { AskProvider } from "@/components/workspace/ask/ask-provider";
import { useHearingAssistant } from "@/providers/runtime-flags";

/**
 * Puts the Ask state above the hearing routes (`app/hearing/layout.tsx`), so a conversation
 * survives moving between a hearing's tabs and back to a hearing seen earlier in this visit
 * (BD-ask-2-1). It is always in the tree under `/hearing`, so switching the flag never changes the
 * tree under a workspace that may be recording (a remount would end it); with the flag off, or
 * outside a hearing, it is given no hearing id and every action does nothing.
 *
 * Memory only: nothing is stored anywhere and a reload clears it (D38).
 */
export function AskHearingProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const params = useParams<{ hearingId?: string | string[] }>();
  const assistant = useHearingAssistant();
  const raw = params?.hearingId;
  const id = Array.isArray(raw) ? raw[0] : raw;
  return (
    <AskProvider hearingId={assistant && id ? id : null}>
      {children}
    </AskProvider>
  );
}
