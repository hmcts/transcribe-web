"use client";

import { Search } from "lucide-react";
import Link from "next/link";
import { Button } from "@/components/ui/button";
import { EmptyState } from "@/components/ui/empty-state";
import { resolveNamedFlag } from "@/lib/flags/runtime-flags";
import { homeFor } from "@/lib/shell/nav";
import { useAccess } from "@/providers/access";
import { useRuntimeFlags } from "@/providers/runtime-flags";

/**
 * The Not found screen (DIAAT-553a, P:3274): "We can't find that page", one action to the
 * person's own home page. It is what `app/not-found.tsx` renders, for an unknown address and
 * for a page that throws `notFound()`; the page title is that file's metadata.
 *
 * It must work with no provider at all. A signed-out visitor can reach it through a public
 * page that calls `notFound()` (the unpublished accessibility statement), and there the
 * layout has no `AccessProvider`: `useAccess()` then answers its neutral default (no
 * permissions, no assignments), so `homeFor` gives `/`, which sends them to sign-in. Nothing
 * else here reads a provider.
 */
export function NotFoundState() {
  const { can, assignments, me } = useAccess();
  const flags = useRuntimeFlags();
  const home = homeFor({
    can,
    assignments,
    flag: (name) => resolveNamedFlag(flags, name),
  });

  return (
    <div className="mx-auto w-full max-w-2xl px-4 py-10">
      <EmptyState
        icon={<Search />}
        headingLevel={1}
        title="We can’t find that page"
        description="It may have moved, or you may not have access to it in this jurisdiction."
        action={
          <Button asChild>
            {me ? (
              <Link href={home}>Go to your home page</Link>
            ) : (
              // No one is known here: `/` is behind sign-in, so a full page load (as in
              // PublicShell) lets the proxy do its work, not a client navigation.
              <a href={home}>Go to your home page</a>
            )}
          </Button>
        }
      />
    </div>
  );
}
