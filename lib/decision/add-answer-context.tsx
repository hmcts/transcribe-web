"use client";

import { useRouter } from "next/navigation";
import { createContext, type ReactNode, useContext, useMemo } from "react";
import { useWorkspace } from "@/components/workspace/workspace-context";
import { detailsFieldHref } from "@/lib/workspace/field-id";

// DIAAT-541: what an "Add" button of the Decision tab does. Every gap chip and every checklist row
// calls `useAddAnswer().open(tag)`. With no provider above it, that opens the question in Details
// (`/hearing/<id>/details#f-<tag>`, where Details puts focus on it), the same place the error summary
// links to, so no Add button is ever dead. `decision-13b` provides its dialog through
// `AddAnswerProvider` and the buttons need no change.

export interface AddAnswerApi {
  /** Start adding (or changing) the answer to the question `tag`. */
  open: (tag: string) => void;
}

const AddAnswerContext = createContext<AddAnswerApi | null>(null);

/** What `decision-13b` wraps the tab in, to replace the default with its dialog. */
export function AddAnswerProvider({
  value,
  children,
}: {
  value: AddAnswerApi;
  children: ReactNode;
}) {
  return (
    <AddAnswerContext.Provider value={value}>
      {children}
    </AddAnswerContext.Provider>
  );
}

export function useAddAnswer(): AddAnswerApi {
  const given = useContext(AddAnswerContext);
  const router = useRouter();
  const hearingId = useWorkspace()?.hearingId ?? "current";
  return useMemo(
    () =>
      given ?? {
        open: (tag: string) => router.push(detailsFieldHref(hearingId, tag)),
      },
    [given, router, hearingId]
  );
}
