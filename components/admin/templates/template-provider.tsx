"use client";

import { useParams } from "next/navigation";
import type React from "react";
import {
  createContext,
  useCallback,
  useContext,
  useMemo,
  useRef,
  useState,
} from "react";
import { useAdminTemplates } from "@/hooks/use-admin-templates";
import { draftForm, draftOf, type TemplateDraft } from "@/lib/template-draft";
import {
  type AdminTemplate,
  ownValue,
  type TemplateValues,
} from "@/lib/templates-api";
import { useJurisdiction } from "@/providers/jurisdiction";

/**
 * The Templates area's state (DIAAT-563, templates-13), mounted once for every page under
 * `/admin/templates`, so what the live `TemplatesEditor` kept in one component survives
 * moving between its pages:
 *
 * - the jurisdiction's templates, and `applySaved` (a save, an upload or a copy is applied
 *   from the API's answer, never from a reload that could fail and leave a stale copy);
 * - the open template (the `[templateId]` of the address): the API's saved copy;
 * - the editor's working copy of it and whether it is `unsaved`: it survives a visit to the
 *   Preview or Publish step, and goes when another template is opened or the saved copy
 *   changes (a save, a new file, going back to a version: the editor reopens from the
 *   API's copy, as the live one does);
 * - `busy`, a save, new file, delete or go-back in flight, which locks the field list;
 * - the preview's sample details per template id, kept across saves.
 *
 * The leave and jurisdiction-switch guards are mounted once by `TemplateRoute`, which reads
 * `unsaved` and `busy` from here.
 */
export interface TemplatesContextValue {
  /** The jurisdiction this tab works in; null when none is chosen. */
  code: string | null;
  jurisdictionName: string | null;
  /** The jurisdiction provider has finished (`code` is final). */
  jurisdictionResolved: boolean;

  templates: AdminTemplate[];
  loading: boolean;
  loadError: string | null;
  applySaved: (saved: AdminTemplate) => void;
  removeTemplate: (id: string) => void;
  /** Read the list again; `quiet` keeps what is shown meanwhile and ignores a failure. */
  reload: (options?: { quiet?: boolean }) => Promise<void>;

  /** The `[templateId]` of the address, if the page is about one template. */
  openId: string | null;
  /** The API's saved copy of the open template; null when none is open or it is not in this jurisdiction. */
  current: AdminTemplate | null;
  /** The editor's working copy of the open template; null while none is open. */
  working: TemplateDraft | null;
  setWorking: (change: (draft: TemplateDraft) => TemplateDraft) => void;
  /** The working copy differs from the saved one. */
  unsaved: boolean;
  /** The API's list of what stops a save, from a refused save (the summary of unit 31). */
  refused: string[] | null;
  setRefused: (problems: string[] | null) => void;
  /** Put the working copy back to the saved one. */
  discard: () => void;

  /** A request that changes the template is in flight: nothing in the field list can be edited. */
  busy: boolean;
  setBusy: (busy: boolean) => void;

  /**
   * Whether to go on, for a move the page makes itself (to the list, to another template):
   * at once if nothing would be lost, else if the administrator agrees to discard their
   * edits (the live text, `window.confirm`).
   */
  confirmLeave: () => boolean;

  /**
   * A box the Fields step is to select and focus once it shows the template (after a new
   * file: the first box with no field, unit 23); the step takes it once with `setBoxFocus(null)`.
   */
  boxFocus: string | null;
  setBoxFocus: (tag: string | null) => void;

  /** The preview's sample details for a template. */
  samplesOf: (id: string) => TemplateValues;
  setSamplesOf: (id: string, values: TemplateValues) => void;
}

const TemplatesContext = createContext<TemplatesContextValue | null>(null);

/** The text of the question asked before unsaved edits are dropped (live text). */
export function discardQuestion(name: string): string {
  return `Discard your unsaved changes to ${name}?`;
}

function decodeSegment(segment: string): string {
  try {
    return decodeURIComponent(segment);
  } catch {
    return segment;
  }
}

export function TemplatesProvider({ children }: { children: React.ReactNode }) {
  const { current, resolved } = useJurisdiction();
  const code = resolved ? (current?.code ?? null) : null;
  // Keyed by jurisdiction: nothing of another one's carries over.
  return (
    <TemplatesState
      key={`${resolved ? "resolved" : "pending"}:${code ?? "none"}`}
      code={code}
      jurisdictionName={resolved ? (current?.name ?? null) : null}
      jurisdictionResolved={resolved}
    >
      {children}
    </TemplatesState>
  );
}

interface Working {
  /** The saved copy it was made from: template id and version. */
  key: string;
  draft: TemplateDraft;
  refused: string[] | null;
}

function TemplatesState({
  code,
  jurisdictionName,
  jurisdictionResolved,
  children,
}: {
  code: string | null;
  jurisdictionName: string | null;
  jurisdictionResolved: boolean;
  children: React.ReactNode;
}) {
  const list = useAdminTemplates(jurisdictionResolved ? code : null);
  const params = useParams<{ templateId?: string | string[] }>();
  const rawId = params?.templateId;
  const openId =
    typeof rawId === "string" && rawId ? decodeSegment(rawId) : null;
  const template =
    (openId !== null ? list.templates.find((t) => t.id === openId) : null) ??
    null;

  const key = template ? `${template.id}:${template.version}` : null;
  const [workingState, setWorkingState] = useState<Working | null>(null);
  // The saved copy changed (another template, a save, a new file, a go-back): the editor
  // opens again from it. Set while rendering, so no render shows the old copy.
  if ((workingState?.key ?? null) !== key) {
    setWorkingState(
      template && key ? { key, draft: draftOf(template), refused: null } : null
    );
  }
  const working =
    workingState?.key === key ? (workingState?.draft ?? null) : null;
  const refused =
    workingState?.key === key ? (workingState?.refused ?? null) : null;

  const baseline = useMemo(
    () => (template ? draftForm(draftOf(template)) : null),
    [template]
  );
  const unsaved =
    working !== null && baseline !== null && draftForm(working) !== baseline;

  const setWorking = useCallback(
    (change: (draft: TemplateDraft) => TemplateDraft) => {
      setWorkingState((state) =>
        state ? { ...state, draft: change(state.draft) } : state
      );
    },
    []
  );
  const setRefused = useCallback((problems: string[] | null) => {
    setWorkingState((state) =>
      state ? { ...state, refused: problems } : state
    );
  }, []);
  const templateRef = useRef(template);
  templateRef.current = template;
  const discard = useCallback(() => {
    const saved = templateRef.current;
    setWorkingState((state) =>
      saved && state
        ? { ...state, draft: draftOf(saved), refused: null }
        : state
    );
  }, []);

  const [busy, setBusy] = useState(false);
  const [boxFocus, setBoxFocus] = useState<string | null>(null);

  const unsavedRef = useRef(unsaved);
  unsavedRef.current = unsaved;
  const confirmLeave = useCallback(() => {
    if (!unsavedRef.current) return true;
    return window.confirm(
      discardQuestion(templateRef.current?.name ?? "this template")
    );
  }, []);

  const [samples, setSamples] = useState<Record<string, TemplateValues>>({});
  const samplesOf = useCallback(
    (id: string) => ownValue(samples, id) ?? {},
    [samples]
  );
  const setSamplesOf = useCallback((id: string, values: TemplateValues) => {
    setSamples((all) => ({ ...all, [id]: values }));
  }, []);

  const { removeTemplate: removeFromList } = list;
  const removeTemplate = useCallback(
    (id: string) => {
      removeFromList(id);
      setSamples(({ [id]: _gone, ...rest }) => rest);
    },
    [removeFromList]
  );

  const value = useMemo<TemplatesContextValue>(
    () => ({
      code,
      jurisdictionName,
      jurisdictionResolved,
      templates: list.templates,
      loading: list.loading,
      loadError: list.loadError,
      applySaved: list.applySaved,
      removeTemplate,
      reload: list.reload,
      openId,
      current: template,
      working,
      setWorking,
      unsaved,
      refused,
      setRefused,
      discard,
      busy,
      setBusy,
      confirmLeave,
      boxFocus,
      setBoxFocus,
      samplesOf,
      setSamplesOf,
    }),
    [
      code,
      jurisdictionName,
      jurisdictionResolved,
      list.templates,
      list.loading,
      list.loadError,
      list.applySaved,
      list.reload,
      removeTemplate,
      openId,
      template,
      working,
      setWorking,
      unsaved,
      refused,
      setRefused,
      discard,
      busy,
      confirmLeave,
      boxFocus,
      samplesOf,
      setSamplesOf,
    ]
  );

  return (
    <TemplatesContext.Provider value={value}>
      {children}
    </TemplatesContext.Provider>
  );
}

/** The Templates area's state. Only inside `TemplatesProvider` (app/admin/templates/layout.tsx). */
export function useTemplates(): TemplatesContextValue {
  const value = useContext(TemplatesContext);
  if (!value) {
    throw new Error("useTemplates needs a TemplatesProvider above it.");
  }
  return value;
}
