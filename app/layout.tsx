import type React from "react";

import "./globals.css";

import type { Metadata } from "next";
import { Inter } from "next/font/google";
import { headers } from "next/headers";
import { CookieBanner } from "@/components/cookie-banner/cookie-banner";
import { CookieManagerInit } from "@/components/cookie-banner/cookie-manager-init";
import { PublicShell } from "@/components/layout/public-shell";
import { PublicationProvider } from "@/components/layout/publication-context";
import { AppHeader } from "@/components/shell/app-header";
import { ChromeFrame } from "@/components/shell/chrome-frame";
import { LiveRegions } from "@/components/shell/live-regions";
import { RedesignClass } from "@/components/shell/redesign-class";
import { RouteFocus } from "@/components/shell/route-focus";
import { SkipLink } from "@/components/shell/skip-link";
import { StatusBanners } from "@/components/states/status-banners";
import { ToastHost } from "@/components/ui/toast-host";
import { appVersion } from "@/lib/app-version";
import { accessibilityStatementVisible } from "@/lib/content/publication";
import { redesignDefault } from "@/lib/flags/redesign-flags";
import { PRODUCT_NAME } from "@/lib/product";
import cn from "@/lib/utils";
import { AccessProvider } from "@/providers/access";
import { AppAccessGate } from "@/providers/app-access-gate";
import { FeedbackProvider } from "@/providers/feedback";
import { JurisdictionProvider } from "@/providers/jurisdiction";
import PageViewTracker from "@/providers/page-view-tracker";
import { RuntimeFlagsProvider } from "@/providers/runtime-flags";
import TelemetryBootstrap from "@/providers/telemetry-bootstrap";
import { ThemeProvider } from "@/providers/theme-provider";
import { TranscriptsProvider } from "@/providers/transcripts";
import { UserSettingsProvider } from "@/providers/user-settings";

const inter = Inter({ subsets: ["latin"] });

export const metadata: Metadata = {
  // D19: pages export their own name, shown as "<page> – BenchNotes".
  title: { default: PRODUCT_NAME, template: `%s \u2013 ${PRODUCT_NAME}` },
  description: PRODUCT_NAME,
};

export default async function RootLayout({
  children,
}: Readonly<{
  children: React.ReactNode;
}>) {
  // Per-request CSP nonce from proxy.ts (Next.js adds it to its own scripts). Passed
  // to next-themes for its inline theme script, as its docs describe. Production
  // HTML still shows that script without a nonce: to be checked in a deployed
  // environment (the theme is then applied after hydration rather than before paint).
  const requestHeaders = await headers();
  const nonce = requestHeaders.get("x-nonce") ?? undefined;
  // D26: proxy.ts marks a visitor with no session on a page that opens before
  // sign-in. Those render without any provider that calls the API.
  const signedOut = requestHeaders.get("x-signed-out") === "1";
  // Read per request here: a client component cannot read process.env.
  const accessibilityVisible = accessibilityStatementVisible();

  // DIAAT-547 (D18): `bn` switches the redesign tokens on. From the deploy-time default here
  // (the layout cannot wait for an API call); RedesignClass follows the runtime flag.
  const redesignShell = redesignDefault("redesign_shell");

  return (
    <html
      lang="en"
      suppressHydrationWarning
      className={cn(
        "scroll-smooth motion-reduce:scroll-auto scroll-pt-[calc(var(--chrome-top)_+_1.5rem)] scroll-pb-[calc(140px_+_var(--dock-h,0px)_+_var(--banner-bottom-h,0px))]",
        redesignShell && "bn"
      )}
    >
      <head>
        <script src="/env-config.js" />
      </head>
      <body className={inter.className}>
        {/* DIAAT-550b (S-0.2, AC-X9): the one skip link is the first thing in the body, before
            the providers, so it is also there on the screens drawn before a context exists
            (BareShell has none). The signed-out branch has the one in PublicShell. Then the
            top slot, which holds the cookie banner (content-6, GOV.UK pattern: in the flow,
            above the header; it publishes its visible height as --banner-h). Signed out, the
            banner goes in PublicShell's own slot after its skip link. Order: skip link,
            banner, header, main. */}
        {!signedOut && <SkipLink />}
        {!signedOut && (
          <div id="top-slot">
            <CookieBanner />
          </div>
        )}
        <RouteFocus />
        <CookieManagerInit />
        <ThemeProvider
          nonce={nonce}
          attribute="class"
          defaultTheme="system"
          enableSystem
          disableTransitionOnChange
        >
          {signedOut ? (
            <PublicShell
              accessibilityVisible={accessibilityVisible}
              topSlot={<CookieBanner />}
            >
              {children}
            </PublicShell>
          ) : (
            <PublicationProvider accessibilityVisible={accessibilityVisible}>
              {/* DIAAT-373: who the user is and what they may do first (choose a
                  context, or ask for access, before anything else), then the
                  runtime feature flags (DIAAT-392), the user's settings, access to
                  the app, the tab's jurisdiction and its material. */}
              <AccessProvider>
                <RuntimeFlagsProvider>
                  <RedesignClass />
                  <UserSettingsProvider>
                    <TelemetryBootstrap />
                    <PageViewTracker />
                    <AppAccessGate>
                      <JurisdictionProvider>
                        <TranscriptsProvider>
                          {/* DIAAT-461: the form to report an issue, and what the page is about. */}
                          <FeedbackProvider webVersion={appVersion()}>
                            <ChromeFrame newHeader={<AppHeader />}>
                              {children}
                            </ChromeFrame>
                          </FeedbackProvider>
                        </TranscriptsProvider>
                      </JurisdictionProvider>
                    </AppAccessGate>
                  </UserSettingsProvider>
                  {/* DIAAT-565a: changed in another tab, signed out while working, offline.
                      Fixed to the bottom of the screen, so it comes last in the document too
                      (WCAG 2.4.3): after the header, the page and the footer, outside the
                      gates so a loading or error screen does not hide it. */}
                  <StatusBanners />
                </RuntimeFlagsProvider>
              </AccessProvider>
            </PublicationProvider>
          )}
        </ThemeProvider>
        {/* DIAAT-550a (D24, S-0.2): the toast container and the screen reader status region
            are siblings of the provider tree, so a re-render of the app never replaces
            them, and both exist before the first message. */}
        <ToastHost />
        <LiveRegions />
      </body>
    </html>
  );
}
