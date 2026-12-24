"use client";

import { useEffect, useState } from "react";
import { message } from "@/lib/template-editing";
import {
  fetchContentLists,
  type TemplateContentList,
} from "@/lib/templates-api";
import { toast } from "@/lib/toast";

/**
 * The jurisdiction's content lists, for the field settings that choose from one (DIAAT-563).
 * `ready` is false until they have loaded: a list a field names is not "missing" before then
 * (the live editor's rule). A failure is a toast, as it is live, and the lists stay empty.
 */
export function useContentLists(code: string | null): {
  lists: TemplateContentList[];
  ready: boolean;
} {
  const [state, setState] = useState<{
    code: string | null;
    lists: TemplateContentList[];
  }>({ code: null, lists: [] });

  useEffect(() => {
    if (!code) return;
    let cancelled = false;
    fetchContentLists(code).then(
      (found) => {
        if (!cancelled) setState({ code, lists: found });
      },
      (err) => {
        if (!cancelled)
          toast.error(`The content lists could not be loaded: ${message(err)}`);
      }
    );
    return () => {
      cancelled = true;
    };
  }, [code]);

  const ready = state.code === code && code !== null;
  return { lists: ready ? state.lists : [], ready };
}
