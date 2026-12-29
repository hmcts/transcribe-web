"use client";

import Link from "next/link";
import type React from "react";
import { DevPersonaPicker } from "@/components/access/dev-persona-picker";
import { AppFooter } from "@/components/shell/app-footer";
import { ThemeToggle } from "@/components/theme-toggle";
import { PRODUCT_NAME } from "@/lib/product";
import { useRedesignFlag } from "@/providers/runtime-flags";

/**
 * The page around the screens a user sees before they are in a working context (loading,
 * choose, no access yet, deactivated, failed, sign-in): the full header needs a context.
 * Keeps what a person stuck here may need: the way home, in local development the persona
 * picker, signing out, and a theme.
 *
 * It has the one `main` of its page (`#main-content`), so it has no skip link of its own:
 * `app/layout.tsx` renders the skip link before the providers, so it is there on these
 * screens too, and a second one would be a second Tab stop to the same place.
 *
 * The footer (`AppFooter`) follows the main under `redesign_shell` only, so a flag-off screen is
 * unchanged. Above `RuntimeFlagsProvider` the flag is the deploy-time default (no provider), the
 * same value the layout uses for `bn` on <html>.
 */
export function BareShell({ children }: { children: React.ReactNode }) {
  const redesign = useRedesignFlag("redesign_shell");
  return (
    <div className="flex min-h-screen min-w-0 flex-col">
      <header className="border-b border-border bg-background">
        <div className="mx-auto flex h-14 max-w-[1280px] items-center justify-between px-4 sm:px-6">
          <Link href="/" className="text-xl font-medium text-foreground">
            {PRODUCT_NAME}
          </Link>
          <nav className="flex items-center gap-2" aria-label="Account">
            <DevPersonaPicker className="flex h-10 items-center gap-1 px-3 text-foreground hover:bg-foreground/5" />
            <a
              href="/auth/logout"
              className="flex h-10 items-center rounded-md px-3 text-base text-foreground hover:bg-foreground/5"
            >
              Sign out
            </a>
            <ThemeToggle />
          </nav>
        </div>
      </header>
      <main
        id="main-content"
        tabIndex={-1}
        className="mx-auto w-full max-w-[1280px] flex-1 px-4 py-8 focus:outline-none sm:px-6"
      >
        {children}
      </main>
      {redesign && <AppFooter />}
    </div>
  );
}
