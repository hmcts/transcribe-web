"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useManageJurisdiction } from "@/hooks/use-manage-jurisdiction";
import { REQUESTS_CHANGED_EVENT } from "@/hooks/use-pending-request-count";
import { fetchPendingRequests } from "@/lib/admin-access-requests-api";
import { type ContentList, fetchContentLists } from "@/lib/admin-api";
import {
  type FeatureFlag,
  fetchFeatureFlags,
} from "@/lib/admin-feature-flags-api";
import {
  type AdminJurisdiction,
  fetchAdminJurisdictions,
} from "@/lib/admin-jurisdictions-api";
import { type AdminUserPage, fetchAdminUsers } from "@/lib/admin-users-api";
import { PEOPLE_PAGE_SIZE } from "@/lib/manage/summary";
import { type AdminTemplate, fetchTemplates } from "@/lib/templates-api";
import { useAccess } from "@/providers/access";

/**
 * One source of the Overview: what one tile reads (DIAAT-564 M-1, D37, S-6.1).
 * - `idle`: the caller may not see this tile, or there is nothing to ask yet.
 * - `loading`: the first read, or a read after "Try again".
 * - `ready`: `data` is the answer.
 * - `error`: the read failed; the other sources are not affected.
 */
export type ManageSource<T> =
  | { status: "idle" }
  | { status: "loading" }
  | { status: "ready"; data: T }
  | { status: "error" };

export type ManageSourceState<T> = ManageSource<T> & { retry: () => void };

/**
 * Reads one source when `enabled`: on mount, when `key` changes, when the tab becomes visible
 * again, and when `manage:requests-changed` fires (a request was decided: the waiting count and
 * the people both move). There is no timer (AC-X12). A read after the first keeps showing the
 * last answer until the new one arrives; a failed read shows the error, never a stale number.
 * Only the latest read may set the state, and nothing sets it after unmount.
 */
function useSource<T>(
  enabled: boolean,
  load: () => Promise<T>,
  key: string
): ManageSourceState<T> {
  const [state, setState] = useState<ManageSource<T>>({ status: "idle" });
  const latest = useRef(0);
  const loader = useRef(load);
  loader.current = load;

  const read = useCallback((showLoading: boolean) => {
    const mine = ++latest.current;
    if (showLoading) setState({ status: "loading" });
    loader.current().then(
      (data) => {
        if (latest.current === mine) setState({ status: "ready", data });
      },
      () => {
        if (latest.current === mine) setState({ status: "error" });
      }
    );
  }, []);

  // biome-ignore lint/correctness/useExhaustiveDependencies: `key` is a trigger: the working context changed, so the source is read again from the start.
  useEffect(() => {
    if (!enabled) {
      latest.current++;
      setState({ status: "idle" });
      return;
    }
    read(true);
    const again = () => read(false);
    const onVisible = () => {
      if (document.visibilityState === "visible") again();
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener(REQUESTS_CHANGED_EVENT, again);
    return () => {
      latest.current++;
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener(REQUESTS_CHANGED_EVENT, again);
    };
  }, [enabled, key, read]);

  const retry = useCallback(() => read(true), [read]);
  return { ...state, retry };
}

export interface ManageSummary {
  /** Access requests waiting for the caller (`access.approve`). */
  requests: ManageSourceState<number>;
  /** The templates of the active jurisdiction (`templates.manage`). */
  templates: ManageSourceState<AdminTemplate[]>;
  /** The content lists; `null` data is an API from before content lists (`legal_text.manage`). */
  lists: ManageSourceState<ContentList[] | null>;
  /** The first page of people (`users.manage`). */
  people: ManageSourceState<AdminUserPage>;
  /** Every jurisdiction (`jurisdictions.manage` or `jurisdiction.create`). */
  jurisdictions: ManageSourceState<AdminJurisdiction[]>;
  /** The feature flags (`feature_flags.manage`). */
  flags: ManageSourceState<FeatureFlag[]>;
}

/**
 * What the Overview's tiles read, one source each, so a tile that cannot load does not hide
 * the others. A source is read only when the caller's permissions show its tile (`sections`
 * says which): the API refuses the rest, and nothing is asked for them.
 *
 * Templates are read for the jurisdiction the person is working in; without one there is
 * nothing to read (`idle`).
 */
export function useManageSummary(sections: ReadonlySet<string>): ManageSummary {
  const { active } = useAccess();
  const jurisdiction = useManageJurisdiction();
  const code = jurisdiction?.code ?? "";
  // The working context: a change of jurisdiction or role reads everything again.
  const context = `${active?.jurisdiction?.code ?? ""}/${active?.role ?? ""}/${code}`;

  const requests = useSource(
    sections.has("requests"),
    () => fetchPendingRequests().then((list) => list.length),
    context
  );
  const templates = useSource(
    sections.has("templates") && code !== "",
    () => fetchTemplates(code),
    context
  );
  const lists = useSource(
    sections.has("lists"),
    () => fetchContentLists(),
    context
  );
  const people = useSource(
    sections.has("people"),
    () => fetchAdminUsers({ page: 1, pageSize: PEOPLE_PAGE_SIZE }),
    context
  );
  const jurisdictions = useSource(
    sections.has("jurisdictions"),
    () => fetchAdminJurisdictions(),
    context
  );
  const flags = useSource(
    sections.has("flags"),
    () => fetchFeatureFlags(),
    context
  );
  return { requests, templates, lists, people, jurisdictions, flags };
}
