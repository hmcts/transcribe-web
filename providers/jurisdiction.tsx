"use client";

import { usePathname } from "next/navigation";
import type React from "react";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useState,
} from "react";
import { BareShell } from "@/components/shell/bare-shell";
import { CouldNotLoad } from "@/components/states/could-not-load";
import { LoadingState } from "@/components/states/loading";
import { useStatusAfterMount } from "@/hooks/use-status-after-mount";
import { AccessApiError, fetchCurrentJurisdiction } from "@/lib/access/api";
import { jurisdictionsOf } from "@/lib/access/types";
import type { CurrentJurisdiction } from "@/lib/jurisdiction-api";
import {
  type JurisdictionContextValue,
  jurisdictionContextValue,
  NEUTRAL,
} from "@/lib/jurisdiction-context";
import type { JurisdictionSettingsView } from "@/lib/jurisdiction-settings";
import type { WordingKey } from "@/lib/jurisdiction-wording";
import { isNoMaterialPage } from "@/lib/public-pages";
import { useAccess } from "@/providers/access";
import { useRedesignFlag } from "@/providers/runtime-flags";

/**
 * The material of the jurisdiction this tab works in (DIAAT-330): its template,
 * features and wording, loaded before any page that is about material.
 *
 * Who the user is, which jurisdiction they work in and what they may do come
 * from the access provider (providers/access.tsx), which renders this only
 * once they are in a working context. A global role or a system-only user has
 * no jurisdiction: there is then no material to load. Pages that are not about
 * anyone's material (privacy, cookies, support, the access pages) render
 * without it.
 */

const JurisdictionContext = createContext<JurisdictionContextValue>(NEUTRAL);

type LoadState =
  | { kind: "loading" }
  | { kind: "failed" }
  | { kind: "loaded"; current: CurrentJurisdiction | null };

export function JurisdictionProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const pathname = usePathname();
  const { active, assignments } = useAccess();
  const code = active?.jurisdiction?.code ?? null;
  const [state, setState] = useState<LoadState>({ kind: "loading" });
  // DIAAT-565a: under `redesign_shell` the loading and failed screens are the shared states.
  const redesign = useRedesignFlag("redesign_shell");

  const load = useCallback(async () => {
    if (!code) {
      setState({ kind: "loaded", current: null });
      return;
    }
    setState({ kind: "loading" });
    try {
      const current = await fetchCurrentJurisdiction();
      setState({ kind: "loaded", current });
    } catch (error) {
      // An API without this endpoint (404) or refusing it (403: nothing of a
      // jurisdiction for this role) leaves the neutral defaults, not a dead app.
      if (
        error instanceof AccessApiError &&
        (error.status === 404 || error.status === 403)
      ) {
        setState({ kind: "loaded", current: null });
      } else {
        setState({ kind: "failed" });
      }
    }
  }, [code]);

  useEffect(() => {
    void load();
  }, [load]);

  const value = useMemo(() => {
    const jurisdictions = jurisdictionsOf(assignments);
    if (state.kind === "loaded") {
      return jurisdictionContextValue(state.current, jurisdictions);
    }
    // Failed: settled, with no material. Loading: not yet.
    return state.kind === "failed"
      ? jurisdictionContextValue(null, jurisdictions)
      : { ...NEUTRAL, jurisdictions };
  }, [state, assignments]);

  let content: React.ReactNode;
  if (isNoMaterialPage(pathname)) {
    content = children;
  } else if (state.kind === "loading") {
    content = redesign ? (
      <BareShell>
        <LoadingState />
      </BareShell>
    ) : (
      <JurisdictionLoading />
    );
  } else if (state.kind === "failed") {
    content = redesign ? (
      <BareShell>
        <CouldNotLoad onRetry={() => void load()} />
      </BareShell>
    ) : (
      <JurisdictionLoadFailed onRetry={load} />
    );
  } else {
    // Not keyed by jurisdiction: a tab's context changes only by reloading
    // the page (DIAAT-332), so the app is never remounted in place.
    content = children;
  }

  return (
    <JurisdictionContext.Provider value={value}>
      {content}
    </JurisdictionContext.Provider>
  );
}

// Not `aria-busy`: that on a live region, or on an ancestor of one, holds its announcements back.
// The status is on the page empty and given its words after mount (WCAG 4.1.3).
function JurisdictionLoading() {
  const said = useStatusAfterMount("Loading your jurisdiction...");
  return (
    <BareShell>
      <div className="flex min-h-[60vh] items-center justify-center">
        <p role="status" className="text-muted-foreground">
          {said}
        </p>
      </div>
    </BareShell>
  );
}

function JurisdictionLoadFailed({ onRetry }: { onRetry: () => void }) {
  return (
    <BareShell>
      <div className="mx-auto flex min-h-[60vh] max-w-xl flex-col items-center justify-center gap-4 px-4 text-center">
        <h1 className="text-2xl font-semibold">BenchNotes could not load</h1>
        <p className="text-muted-foreground">
          Check your connection, then try again.
        </p>
        <button
          type="button"
          className="rounded-md border px-4 py-2"
          onClick={onRetry}
        >
          Try again
        </button>
      </div>
    </BareShell>
  );
}

export function useJurisdiction(): JurisdictionContextValue {
  return useContext(JurisdictionContext);
}

/** The current jurisdiction's text for `key` (neutral outside a jurisdiction). */
export function useWording(): (key: WordingKey) => string {
  return useContext(JurisdictionContext).wording;
}

/** The current jurisdiction's four settings, defaults applied (neutral outside a jurisdiction). */
export function useJurisdictionSettings(): JurisdictionSettingsView {
  return useContext(JurisdictionContext).settings;
}
