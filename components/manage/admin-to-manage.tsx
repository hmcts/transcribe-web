"use client";

import { useRouter, useSearchParams } from "next/navigation";
import type React from "react";
import { useEffect, useRef, useState } from "react";
import { LoadingState } from "@/components/states";
import { focusMainWhenArrived } from "@/hooks/use-legacy-redirect";
import { useManageFlag } from "@/hooks/use-manage-flag";
import { MANAGE_FLAGS_HREF } from "@/hooks/use-redesign-switch";
import { REDESIGN_ON_ARRIVAL } from "@/lib/manage/flag-names";
import { setFlash } from "@/lib/manage/flash";
import { manageHrefFor } from "@/lib/manage/legacy-routes";

/**
 * `/admin` with `redesign_manage` on goes to the Manage address for its query (DIAAT-564,
 * D18, lib/manage/legacy-routes.ts): `?tab=approvals&request=<id>`, the link in the
 * approvers' emails (DIAAT-398), goes to `/manage/requests/<id>`. Off, the Admin tabs
 * are as they were (`children`).
 *
 * It lives in the page, not the layout: a layout redirect would also catch
 * `/admin/templates/**` (the Templates area's pages). Until the flags have been read once
 * the loading state shows, so someone with the flag on never sees the tabs flash. The
 * query is dropped: the new address has none, and the id grants nothing (the API decides).
 *
 * When the redesign was turned on here a moment ago (`justSaved`, DIAAT-547), the person goes to the
 * Feature flags page of Manage, where the switch now is, with a message that it is on, whatever the
 * address says: choosing a tab does not change it. This is the only thing that moves them.
 */
export function AdminToManage({ children }: { children: React.ReactNode }) {
  const { enabled, loaded, justSaved } = useManageFlag();
  if (!loaded) return <LoadingState label="Loading…" />;
  if (enabled) return <GoToManage justTurnedOn={justSaved === true} />;
  return children;
}

function GoToManage({ justTurnedOn }: { justTurnedOn: boolean }) {
  const router = useRouter();
  // As it was when the redesign came on: it is true for that one render only.
  const [afterSave] = useState(justTurnedOn);
  // `useSearchParams` is null outside the app router (isolated renders).
  const search = useSearchParams()?.toString() ?? "";
  const to = afterSave ? MANAGE_FLAGS_HREF : manageHrefFor(search);
  // The address already sent to, so a re-render (or React's strict-mode second effect)
  // does not send it twice.
  const sentTo = useRef<string | null>(null);
  useEffect(() => {
    if (sentTo.current === to) return;
    sentTo.current = to;
    if (afterSave) setFlash(REDESIGN_ON_ARRIVAL, to);
    router.replace(to);
    focusMainWhenArrived(to);
  }, [to, afterSave, router]);
  return <LoadingState label="Opening Manage…" />;
}
