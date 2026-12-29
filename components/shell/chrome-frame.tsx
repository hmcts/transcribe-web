"use client";

import { usePathname } from "next/navigation";
import type React from "react";
import Header from "@/components/layout/header";
import { AppFooter } from "@/components/shell/app-footer";
import cn from "@/lib/utils";
import { useRedesignFlag } from "@/providers/runtime-flags";

/**
 * The header and the one `main` of every signed-in page.
 *
 * With `redesign_shell` off it is today's structure: the header is fixed, and the main starts
 * below it (`mt-[calc(var(--chrome-top)_-_var(--banner-h,0px))]`: `--chrome-top` less the cookie
 * banner's height, which is in the flow above this column already). With the flag on and the new header supplied, the header
 * is in the flow (sticky) and the main has no top margin.
 *
 * `--chrome-top` is defined on `:root` only (`app/globals.css`). Never set it on a descendant:
 * the feedback recording bar overrides it inline on `<html>` while a screen recording runs, and
 * the fixed pages (/record, /admin, /speech-demo) read it as `top-[var(--chrome-top)]`.
 *
 * Order on the page: skip link, `#top-slot`, header, main, footer (all but the last two come
 * from `app/layout.tsx`).
 *
 * `newHeader` is the redesigned header (shell-11, `AppHeader`, passed by `app/layout.tsx`);
 * without one the flag changes nothing here.
 *
 * `/coming-soon` has no header at all (both headers render nothing there), so its `main` has
 * no top margin either.
 *
 * The footer (`AppFooter`, shell-13) goes after the main, under the flag only: with it off the
 * page is today's, which renders no footer anywhere.
 */
export function ChromeFrame({
  children,
  newHeader,
}: {
  children: React.ReactNode;
  newHeader?: React.ReactNode;
}) {
  const redesign = useRedesignFlag("redesign_shell");
  const headerInFlow = redesign && newHeader != null;
  const noHeader = usePathname() === "/coming-soon";

  // `--ask-width`: the column Ask takes beside the old hearing page (DIAAT-532); 0 elsewhere.
  return (
    <div className="flex min-h-screen min-w-0 flex-col pr-[var(--ask-width,0px)]">
      {headerInFlow ? newHeader : <Header />}
      <div className="mx-auto flex w-full min-w-0 flex-1">
        <main
          id="main-content"
          tabIndex={-1}
          className={cn(
            "w-full min-w-0 focus:outline-none",
            // --chrome-top includes the cookie banner's visible height (--banner-h), but the
            // banner is in the flow above this column, so only the header's part is margin.
            !headerInFlow &&
              !noHeader &&
              "mt-[calc(var(--chrome-top)_-_var(--banner-h,0px))]"
          )}
        >
          {children}
        </main>
      </div>
      {redesign && <AppFooter />}
    </div>
  );
}
