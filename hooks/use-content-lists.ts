"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { message } from "@/lib/template-editing";
import {
  fetchContentLists,
  type TemplateContentList,
} from "@/lib/templates-api";

/**
 * The jurisdiction's content lists, for the field settings that choose from one (DIAAT-563).
 * `ready` is false until they have loaded: a list a field names is not "missing" before then
 * (the live editor's rule). `failure` says why the last read failed, and stays until a read
 * succeeds, so the message is still there while `retry` runs. `retry` answers whether they loaded.
 */
export function useContentLists(code: string | null): {
  lists: TemplateContentList[];
  ready: boolean;
  failure: string | null;
  retry: () => Promise<boolean>;
} {
  const [state, setState] = useState<{
    code: string | null;
    lists: TemplateContentList[] | null;
    failure: string | null;
  }>({ code: null, lists: null, failure: null });

  // Only the latest read may set the state: not one for another jurisdiction, nor one that a
  // retry or leaving the page has replaced.
  const latestRead = useRef(0);
  const load = useCallback(async (): Promise<boolean> => {
    if (!code) return false;
    const read = ++latestRead.current;
    try {
      const lists = await fetchContentLists(code);
      if (read !== latestRead.current) return false;
      setState({ code, lists, failure: null });
      return true;
    } catch (err) {
      if (read === latestRead.current) {
        setState({ code, lists: null, failure: message(err) });
      }
      return false;
    }
  }, [code]);

  useEffect(() => {
    void load();
    return () => {
      latestRead.current += 1;
    };
  }, [load]);

  const mine = code !== null && state.code === code;
  return {
    lists: (mine && state.lists) || [],
    ready: mine && state.lists !== null,
    failure: mine ? state.failure : null,
    retry: load,
  };
}
