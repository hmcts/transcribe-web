"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

import WelcomePage from "@/components/welcome-page";
import { ROUTES } from "@/lib/routes";
import { useAccess } from "@/providers/access";
import { useRedesignFlag } from "@/providers/runtime-flags";

function MainParentComponent() {
  const router = useRouter();
  // DIAAT-373: a context without `app.access` (system pages only) has no home
  // page of its own: it goes to Admin.
  const { can } = useAccess();
  const hasAppAccess = can("app.access");
  const hasAdminAccess = can("admin.access");
  // DIAAT-552a: with `redesign_today` on, a judge (someone who dictates or owns
  // recordings) lands on Today, so a bookmark of `/` and a stale brand link end
  // where `homeFor` does. Everyone else keeps the welcome page.
  const todayOn = useRedesignFlag("redesign_today");
  const isJudge =
    hasAppAccess && (can("dictation.use") || can("recording.own"));
  const goesToToday = todayOn && isJudge;

  useEffect(() => {
    if (!hasAppAccess && hasAdminAccess) router.replace("/admin");
    else if (goesToToday) router.replace(ROUTES.today);
  }, [router, hasAppAccess, hasAdminAccess, goesToToday]);

  if (!hasAppAccess && hasAdminAccess) return null;
  if (goesToToday) return null;

  return (
    <div className="flex">
      <div className="mx-auto flex w-full items-center justify-center">
        <div className="w-full mx-auto overflow-x-hidden">
          <WelcomePage />
        </div>
      </div>
    </div>
  );
}

export default MainParentComponent;
