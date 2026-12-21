import type React from "react";

import "./globals.css";

import type { Metadata } from "next";
import { Inter } from "next/font/google";
import { headers } from "next/headers";
import { CookieBanner } from "@/components/cookie-banner/cookie-banner";
import { CookieManagerInit } from "@/components/cookie-banner/cookie-manager-init";
import Header from "@/components/layout/header";
import { Toaster } from "@/components/ui/sonner";
import { appVersion } from "@/lib/app-version";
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
  title: "BenchNotes",
  description: "BenchNotes",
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
  const nonce = (await headers()).get("x-nonce") ?? undefined;

  return (
    <html
      lang="en"
      suppressHydrationWarning
      className="scroll-smooth scroll-pt-[calc(var(--chrome-top)_+_1.5rem)]"
    >
      <head>
        <script src="/env-config.js" />
      </head>
      <body className={inter.className}>
        <CookieManagerInit />
        <ThemeProvider
          nonce={nonce}
          attribute="class"
          defaultTheme="system"
          enableSystem
          disableTransitionOnChange
        >
          {/* DIAAT-373: who the user is and what they may do first (choose a
              context, or ask for access, before anything else), then the
              runtime feature flags (DIAAT-392), the user's settings, access to
              the app, the tab's jurisdiction and its material. */}
          <AccessProvider>
            <RuntimeFlagsProvider>
              <UserSettingsProvider>
                <TelemetryBootstrap />
                <PageViewTracker />
                <AppAccessGate>
                  <JurisdictionProvider>
                    <TranscriptsProvider>
                      {/* DIAAT-461: the form to report an issue, and what the page is about. */}
                      <FeedbackProvider webVersion={appVersion()}>
                        <div className="flex min-h-screen min-w-0 flex-col pr-[var(--ask-width,0px)]">
                          <Header />
                          <div
                            className={cn("mx-auto flex w-full min-w-0 flex-1")}
                          >
                            <main className="mt-[var(--chrome-top)] w-full min-w-0">
                              {children}
                            </main>
                          </div>
                        </div>
                      </FeedbackProvider>
                      <Toaster />
                    </TranscriptsProvider>
                  </JurisdictionProvider>
                </AppAccessGate>
              </UserSettingsProvider>
            </RuntimeFlagsProvider>
          </AccessProvider>
        </ThemeProvider>
        <CookieBanner />
      </body>
    </html>
  );
}
