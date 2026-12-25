"use client";

import { usePathname } from "next/navigation";
import type React from "react";
import { PublicationProvider } from "@/components/layout/publication-context";
import { AppFooter } from "@/components/shell/app-footer";
import { loginUrl } from "@/lib/auth-utils";
import { ROUTES } from "@/lib/routes";

/**
 * The page around the pages that open before sign-in (D26): privacy, cookies
 * and the accessibility statement. The root layout renders this instead of the
 * signed-in tree when the proxy marked the request signed out (`x-signed-out`),
 * so nothing here may call the API: the shared client sends any 401 to sign-in.
 * It uses no provider except the theme.
 *
 * Plain `<a>` for `/` and the sign-in link: `/auth/login` is a route handler,
 * and `/` is gated, so both want a full page load, not a client navigation.
 * The footer is `AppFooter` with `signedOut`: no Help link (Help is behind sign-in) and no
 * feedback button. The shell has no providers, so it gives the footer the publication value
 * it was handed.
 */
export function PublicShell({
  accessibilityVisible,
  topSlot,
  children,
}: {
  /** The accessibility statement may be linked (lib/content/publication.ts). */
  accessibilityVisible: boolean;
  /** Rendered after the skip link and before the header: the cookie banner (content-6). */
  topSlot?: React.ReactNode;
  children: React.ReactNode;
}) {
  // loginUrl() with no argument reads window.location, which fails when this
  // renders on the server, so the path comes from the router.
  const pathname = usePathname();

  return (
    <div className="flex min-h-screen min-w-0 flex-col">
      <a
        href="#main-content"
        className="sr-only focus:not-sr-only focus:absolute focus:left-4 focus:top-4 focus:z-[60] focus:rounded-md focus:bg-primary focus:px-4 focus:py-2 focus:text-primary-foreground focus:shadow-lg"
      >
        Skip to main content
      </a>
      {topSlot}
      <header className="border-b border-border bg-background">
        <div className="mx-auto flex h-14 max-w-[1280px] items-center justify-between px-4 sm:px-6">
          <a
            href="/"
            className="text-xl font-medium text-foreground"
            aria-label="BenchNotes home"
          >
            BenchNotes
          </a>
          <a
            // Not back to the signed-out page: signed in again, that would say "You’ve signed out".
            href={loginUrl(
              !pathname || pathname === ROUTES.signedOut ? "/" : pathname
            )}
            className="flex h-10 min-w-[44px] items-center rounded-md px-3 text-base text-foreground hover:bg-foreground/5"
          >
            Sign in
          </a>
        </div>
      </header>
      <main
        id="main-content"
        tabIndex={-1}
        className="mx-auto w-full min-w-0 max-w-[1280px] flex-1 px-4 sm:px-6"
      >
        {children}
      </main>
      <PublicationProvider accessibilityVisible={accessibilityVisible}>
        <AppFooter signedOut />
      </PublicationProvider>
    </div>
  );
}
