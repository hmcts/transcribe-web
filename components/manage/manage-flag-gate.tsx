"use client";

import { notFound, usePathname, useRouter } from "next/navigation";
import type React from "react";
import { useEffect, useRef, useState } from "react";
import { LoadingState } from "@/components/states";
import { focusMainWhenArrived } from "@/hooks/use-legacy-redirect";
import { useManageFlag } from "@/hooks/use-manage-flag";
import {
  ADMIN_FLAGS_HREF,
  MANAGE_FLAGS_HREF,
} from "@/hooks/use-redesign-switch";
import {
  MANAGE_OFF_ARRIVAL,
  MANAGE_UNKNOWN_ARRIVAL,
  REDESIGN_OFF_ARRIVAL,
} from "@/lib/manage/flag-names";
import { setFlash } from "@/lib/manage/flash";

/**
 * Every `/manage/*` address is behind `redesign_manage`, which is the redesign switch (D18,
 * DIAAT-547). Off, the address is not a page (not found, as for any address that is none), and
 * `/admin` is as it was. The flag is the browser's to read (the API sends it after sign-in), so
 * this is a client decision, not a server `notFound()`. Until the flags have been read it waits,
 * and does not flash a not-found page.
 *
 * One address is not "not found" while the redesign is off: the Feature flags page
 * (`/manage/flags`), a bookmark or a link that someone may follow after turning the redesign off.
 * It sends the person to the Feature flags tab of Admin, where the switch is, with a message, so the
 * switch can always be reached. (`/admin` does the reverse while the redesign is on:
 * `AdminToManage`.)
 *
 * It is also what moves the person who has just turned the redesign off (`justSaved`), from whichever
 * Manage page they are on by the time it is saved, with a message that says so. Nothing else navigates.
 */
export function ManageFlagGate({ children }: { children: React.ReactNode }) {
  const { enabled, loaded, known, justSaved } = useManageFlag();
  const pathname = usePathname();
  // Turned off here a moment ago, so on the way to Admin until this unmounts (or it is turned on again).
  const [leaving, setLeaving] = useState(false);
  const turnedOff = !enabled && (leaving || justSaved === false);
  if (turnedOff !== leaving) setLeaving(turnedOff);
  if (!loaded) return <LoadingState label="Loading Manage…" />;
  if (!enabled) {
    if (turnedOff || pathname === MANAGE_FLAGS_HREF) {
      const message = turnedOff
        ? REDESIGN_OFF_ARRIVAL
        : known
          ? MANAGE_OFF_ARRIVAL
          : MANAGE_UNKNOWN_ARRIVAL;
      // Keyed by the address: a page chosen meanwhile is left as well.
      return <GoToAdminFlags key={pathname} message={message} />;
    }
    notFound();
  }
  return children;
}

function GoToAdminFlags({ message }: { message: string }) {
  const router = useRouter();
  // Once: a re-render (or React's strict-mode second effect) does not send it twice.
  const sent = useRef(false);
  useEffect(() => {
    if (sent.current) return;
    sent.current = true;
    setFlash(message, ADMIN_FLAGS_HREF);
    router.replace(ADMIN_FLAGS_HREF);
    focusMainWhenArrived(ADMIN_FLAGS_HREF);
  }, [message, router]);
  return <LoadingState label="Opening Admin…" />;
}
