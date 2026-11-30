"use client";

import { useRouter } from "next/navigation";
import { useEffect } from "react";

import WelcomePage from "@/components/welcome-page";
import { useAccess } from "@/providers/access";

function MainParentComponent() {
  const router = useRouter();
  // DIAAT-373: a context without `app.access` (system pages only) has no home
  // page of its own: it goes to Admin.
  const { can } = useAccess();
  const hasAppAccess = can("app.access");
  const hasAdminAccess = can("admin.access");

  useEffect(() => {
    if (!hasAppAccess && hasAdminAccess) router.replace("/admin");
  }, [router, hasAppAccess, hasAdminAccess]);

  if (!hasAppAccess && hasAdminAccess) return null;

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
