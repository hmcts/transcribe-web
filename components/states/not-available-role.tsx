"use client";

import Link from "next/link";
import { describeAssignment } from "@/components/access/choose-context";
import { StatePanel, StateText } from "@/components/states/state-panel";
import { Button } from "@/components/ui/button";
import { usePageTitle } from "@/hooks/use-page-title";
import { ROUTES } from "@/lib/routes";
import { homeFor } from "@/lib/shell/nav";
import { useAccess } from "@/providers/access";
import { useRuntimeFlag } from "@/providers/runtime-flags";

/**
 * Not available in your role (DIAAT-565a, P:4771): `RequireRoute` refused the page. Says
 * where and as what the person is working, and offers their own home page (`homeFor`) and,
 * as a quieter second action, Your access, where roles are asked for.
 */
export function NotAvailableInRole() {
  usePageTitle("Not available");
  const { active, can, assignments } = useAccess();
  const manage = useRuntimeFlag("redesign_manage");
  const where = active ? describeAssignment(active) : null;
  const home = homeFor({
    can,
    assignments,
    flag: (name) => name === "redesign_manage" && manage,
  });
  return (
    <StatePanel
      title={"This isn’t available in your role"}
      actions={
        <>
          <Button asChild>
            <Link href={home}>Go to your home page</Link>
          </Button>
          <Button asChild variant="ghost">
            <Link href={ROUTES.yourAccess}>Ask for access</Link>
          </Button>
        </>
      }
    >
      <StateText>
        You may need a different role in this jurisdiction.
        {where
          ? ` You are working in ${where.where} as ${where.as.toLowerCase()}, and that does not include this page.`
          : ""}
      </StateText>
    </StatePanel>
  );
}
