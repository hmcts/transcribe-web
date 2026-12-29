"use client";

import type React from "react";
import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import { useJurisdictionSwitchGuard } from "@/hooks/use-jurisdiction-switch-guard";
import { useAccess } from "@/providers/access";

/**
 * Half-edited forms that survive leaving their section (DIAAT-564, BD-4; parity with DIAAT-344).
 *
 * The live Jurisdictions tab was `forceMount`ed, so a half-edited jurisdiction or template form
 * survived a visit to another tab. In the path model each section is a page, so the form's
 * values are held here, in the Manage layout, per section and jurisdiction code, and the form
 * reads them back when it mounts again.
 *
 * Leaving through the sidebar therefore does not ask and does not lose the edits. The sidebar
 * link of a section that holds a draft says so (`ManageNav`). What it does guard:
 *
 * - closing or reloading the tab asks (the browser's own prompt, `beforeunload`);
 * - switching jurisdiction is stopped while a draft is held (`useJurisdictionSwitchGuard`,
 *   "Save or discard your changes, then switch"), as the live mounted form did. The drafts
 *   belong to the jurisdiction they were started in, so they are dropped when the active
 *   jurisdiction changes.
 *
 * A form that asks before leaving instead (Content lists, the People drawer, a typed request
 * reason) uses `useLeaveGuard` and does not use this.
 */

/** The sections whose forms are held. */
export type DraftSection = "jurisdictions" | "templates";

interface ManageDraftValue {
  /** The draft held for this section and code, or undefined. */
  get: <T>(section: DraftSection, code: string) => T | undefined;
  /** Hold `value`; undefined drops the draft (saved, or discarded). */
  set: (section: DraftSection, code: string, value: unknown) => void;
  /** Whether any form of this section is held (the sidebar's marker). */
  hasDraft: (section: DraftSection) => boolean;
  /** Whether anything at all is held. */
  hasAny: boolean;
  /** Drop every held draft. */
  discardAll: () => void;
}

const keyOf = (section: DraftSection, code: string) => `${section}:${code}`;

const NONE: ManageDraftValue = {
  get: () => undefined,
  set: () => undefined,
  hasDraft: () => false,
  hasAny: false,
  discardAll: () => undefined,
};

const ManageDraftContext = createContext<ManageDraftValue>(NONE);

export function ManageDraftProvider({
  children,
}: {
  children: React.ReactNode;
}) {
  const [drafts, setDrafts] = useState<Record<string, unknown>>({});
  const { active } = useAccess();
  const code = active?.jurisdiction?.code ?? null;

  const get = useCallback(
    <T,>(section: DraftSection, at: string) =>
      drafts[keyOf(section, at)] as T | undefined,
    [drafts]
  );
  const set = useCallback(
    (section: DraftSection, at: string, value: unknown) => {
      setDrafts((held) => {
        const key = keyOf(section, at);
        if (value === undefined) {
          if (!(key in held)) return held;
          const { [key]: _dropped, ...rest } = held;
          return rest;
        }
        return { ...held, [key]: value };
      });
    },
    []
  );
  const hasDraft = useCallback(
    (section: DraftSection) =>
      Object.keys(drafts).some((key) => key.startsWith(`${section}:`)),
    [drafts]
  );
  const discardAll = useCallback(() => setDrafts({}), []);
  const hasAny = Object.keys(drafts).length > 0;

  // They belong to the jurisdiction they were started in.
  const startedIn = useRef(code);
  useEffect(() => {
    if (startedIn.current === code) return;
    startedIn.current = code;
    setDrafts({});
  }, [code]);

  useJurisdictionSwitchGuard({ busy: false, unsaved: hasAny });

  useEffect(() => {
    if (!hasAny) return;
    const onBeforeUnload = (event: BeforeUnloadEvent) => {
      event.preventDefault();
      event.returnValue = "";
    };
    window.addEventListener("beforeunload", onBeforeUnload);
    return () => window.removeEventListener("beforeunload", onBeforeUnload);
  }, [hasAny]);

  const value = useMemo(
    () => ({ get, set, hasDraft, hasAny, discardAll }),
    [get, set, hasDraft, hasAny, discardAll]
  );
  return (
    <ManageDraftContext.Provider value={value}>
      {children}
    </ManageDraftContext.Provider>
  );
}

/** The held drafts, for the sidebar's markers. Without a provider nothing is held. */
export function useManageDrafts(): ManageDraftValue {
  return useContext(ManageDraftContext);
}

/**
 * One form's held draft: `[draft, setDraft]`. Read `draft` once when the form mounts to start
 * from it; call `setDraft(values)` as the person edits (or when they leave the page) and
 * `setDraft(undefined)` once it is saved or discarded.
 */
export function useManageDraft<T>(
  section: DraftSection,
  code: string
): [T | undefined, (value: T | undefined) => void] {
  const { get, set } = useManageDrafts();
  const setDraft = useCallback(
    (value: T | undefined) => set(section, code, value),
    [set, section, code]
  );
  return [get<T>(section, code), setDraft];
}
