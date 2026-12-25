"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { message } from "@/lib/template-editing";
import {
  type AdminTemplate,
  fetchTemplates,
  TemplateRefusedError,
} from "@/lib/templates-api";

/** What the pages say when the API has no templates route (an API from before DIAAT-344). */
export const TEMPLATES_NEED_NEWER_API =
  "Templates need the latest version of the API.";

const byName = (a: AdminTemplate, b: AdminTemplate) =>
  a.name.localeCompare(b.name);

/**
 * The templates of one jurisdiction (DIAAT-563), as the live editor loads them: the list, a
 * load error in words, and `applySaved`, which puts a template the API has just answered with
 * (a save, a new file, an upload, a copy) into the list, sorted by name, with no reload that
 * could fail and leave a stale version on screen.
 *
 * `code` null (no jurisdiction chosen) loads nothing.
 */
export function useAdminTemplates(code: string | null) {
  const [templates, setTemplates] = useState<AdminTemplate[]>([]);
  const [loading, setLoading] = useState(code !== null);
  const [loadError, setLoadError] = useState<string | null>(null);
  // Only the latest read may answer: a refresh can finish after a save applied its answer.
  const latest = useRef(0);
  // What a save or a delete answered while a read was on its way: the read may hold the
  // older copy, so these win over it.
  const answered = useRef(new Map<string, AdminTemplate | null>());

  const load = useCallback(
    async ({ quiet = false }: { quiet?: boolean } = {}) => {
      if (code === null) {
        setLoading(false);
        return;
      }
      const read = ++latest.current;
      answered.current.clear();
      if (!quiet) setLoading(true);
      try {
        const found = await fetchTemplates(code);
        if (read !== latest.current) return;
        const merged = new Map<string, AdminTemplate>(
          found.map((t) => [t.id, t])
        );
        for (const [id, template] of answered.current) {
          if (template) merged.set(id, template);
          else merged.delete(id);
        }
        setTemplates([...merged.values()].sort(byName));
        setLoadError(null);
      } catch (err) {
        // A quiet read that fails leaves what is shown as it is.
        if (read !== latest.current || quiet) return;
        setLoadError(
          err instanceof TemplateRefusedError && err.status === 404
            ? TEMPLATES_NEED_NEWER_API
            : message(err)
        );
      } finally {
        if (read === latest.current) setLoading(false);
      }
    },
    [code]
  );

  useEffect(() => {
    void load();
    return () => {
      // Unmounted (or another jurisdiction): an answer that is still on its way is ignored.
      latest.current++;
    };
  }, [load]);

  /** A template as the API now has it: replaces its copy in the list (or adds it). */
  const applySaved = useCallback((saved: AdminTemplate) => {
    answered.current.set(saved.id, saved);
    setTemplates((all) =>
      [...all.filter((t) => t.id !== saved.id), saved].sort(byName)
    );
  }, []);

  /** A template that has been deleted. */
  const removeTemplate = useCallback((id: string) => {
    answered.current.set(id, null);
    setTemplates((all) => all.filter((t) => t.id !== id));
  }, []);

  /** Read the list again; `quiet` keeps what is shown meanwhile. */
  const reload = useCallback(
    (options?: { quiet?: boolean }) => load(options),
    [load]
  );

  return {
    templates,
    loading,
    loadError,
    applySaved,
    removeTemplate,
    reload,
  };
}
