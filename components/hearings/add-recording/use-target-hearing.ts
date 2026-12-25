"use client";

import { useCallback, useEffect, useState } from "react";
import { apiPath } from "@/lib/recording/base-path";
import { recordingFetch } from "@/lib/recording/browser-fetch";

// DIAAT-560b: the hearing a recording is being added to (`?hearing=<id>`), loaded
// in the browser in the tab's own jurisdiction, as the hearing's own page does
// (`GET /api/hearings/<id>?transcripts=false`). A hearing of another
// jurisdiction, or of another user, is a 404 and never offered.

export type TargetHearing =
  | { kind: "none" }
  | { kind: "loading" }
  | { kind: "missing" }
  | { kind: "failed"; retry: () => void }
  | { kind: "ready"; id: string; reference: string };

export function useTargetHearing(hearingId: string | null): TargetHearing {
  const [state, setState] = useState<
    | { kind: "loading" }
    | { kind: "missing" }
    | { kind: "failed" }
    | { kind: "ready"; id: string; reference: string }
  >({ kind: "loading" });

  const load = useCallback(async () => {
    if (!hearingId) return;
    setState({ kind: "loading" });
    try {
      const response = await recordingFetch(
        apiPath(
          `/api/hearings/${encodeURIComponent(hearingId)}?transcripts=false`
        ),
        { cache: "no-store" }
      );
      if (response.status === 404) {
        setState({ kind: "missing" });
        return;
      }
      if (!response.ok) {
        setState({ kind: "failed" });
        return;
      }
      const body = await response.json();
      const hearing = body?.hearing as
        | { id?: string; caseReference?: string }
        | undefined;
      // A hearing that exists but has no recording day yet (a New hearing made
      // for an upload to come, or one whose days were all removed) is a
      // hearing to add to: it is what this page is for. Only a body with no
      // hearing at all is missing.
      if (!hearing) {
        setState({ kind: "missing" });
        return;
      }
      setState({
        kind: "ready",
        id: hearing.id ?? hearingId,
        reference: hearing.caseReference ?? "",
      });
    } catch {
      setState({ kind: "failed" });
    }
  }, [hearingId]);

  useEffect(() => {
    void load();
  }, [load]);

  if (!hearingId) return { kind: "none" };
  if (state.kind === "failed") {
    return { kind: "failed", retry: () => void load() };
  }
  return state;
}
