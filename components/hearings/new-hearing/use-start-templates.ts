"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import {
  type AvailableTemplate,
  fetchAvailableTemplates,
  TemplateRefusedError,
} from "@/lib/templates-api";

// DIAAT-560a: the templates New hearing offers, from `GET /jurisdictions/templates` (live ones, and
// test ones for the test group and administrators: the API decides, DIAAT-347; drafts are never
// sent). A 404 is an API from before templates: there are none, and the page works as `/record`
// does (dictate and copy the text out). Anything else is "could not load", with a way to retry:
// never "no templates", which would offer No template to someone whose jurisdiction has some.

export type StartTemplates =
  | { status: "loading" }
  | { status: "failed"; retry: () => void }
  | { status: "loaded"; templates: AvailableTemplate[] };

export function useStartTemplates(): StartTemplates {
  const [state, setState] = useState<
    | { status: "loading" }
    | { status: "failed" }
    | {
        status: "loaded";
        templates: AvailableTemplate[];
      }
  >({ status: "loading" });
  // An answer still on its way belongs to an earlier attempt or a page that has gone.
  const latest = useRef(0);

  const load = useCallback(async () => {
    const attempt = ++latest.current;
    setState({ status: "loading" });
    try {
      const templates = await fetchAvailableTemplates();
      if (attempt !== latest.current) return;
      setState({ status: "loaded", templates: templates ?? [] });
    } catch (error) {
      if (attempt !== latest.current) return;
      if (error instanceof TemplateRefusedError && error.status === 404) {
        setState({ status: "loaded", templates: [] });
        return;
      }
      console.error("Failed to load templates", error);
      setState({ status: "failed" });
    }
  }, []);

  useEffect(() => {
    void load();
    return () => {
      latest.current += 1;
    };
  }, [load]);

  if (state.status === "failed") {
    return { status: "failed", retry: () => void load() };
  }
  return state;
}
