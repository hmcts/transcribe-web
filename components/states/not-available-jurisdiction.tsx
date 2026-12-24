"use client";

import Link from "next/link";
import { StatePanel, StateText } from "@/components/states/state-panel";
import { Button } from "@/components/ui/button";
import { usePageTitle } from "@/hooks/use-page-title";
import { homeFor } from "@/lib/shell/nav";
import { useAccess } from "@/providers/access";
import { useDictationEnabled, useRuntimeFlag } from "@/providers/runtime-flags";

/**
 * Not available in this jurisdiction (DIAAT-565a, P:4772): the area is for hearing
 * recordings and this jurisdiction does not use them. "Or dictate instead" is only said to
 * someone who can dictate (`dictation.use`), while dictation is switched on.
 */
export function NotAvailableInJurisdiction() {
  usePageTitle("Not available");
  const { can, assignments } = useAccess();
  const dictationEnabled = useDictationEnabled();
  const manage = useRuntimeFlag("redesign_manage");
  const home = homeFor({
    can,
    assignments,
    flag: (name) => name === "redesign_manage" && manage,
  });
  return (
    <StatePanel
      title={"Hearing recordings aren’t used in this jurisdiction"}
      actions={
        <Button asChild>
          <Link href={home}>Go to your home page</Link>
        </Button>
      }
    >
      <StateText>
        {dictationEnabled && can("dictation.use")
          ? "Switch jurisdiction at the top of the page, or dictate instead."
          : "Switch jurisdiction at the top of the page."}
      </StateText>
    </StatePanel>
  );
}
