"use client";
import type React from "react";
import { useEffect, useRef, useState } from "react";
import { BareShell } from "@/components/shell/bare-shell";
import { CouldNotLoad } from "@/components/states/could-not-load";
import { LoadingState } from "@/components/states/loading";
import { apiClient } from "@/lib/api-client";
import { useRedesignFlag } from "@/providers/runtime-flags";
import type { OnboardingStatusResponse } from "@/src/api/generated/models/OnboardingStatusResponse";

/**
 * The onboarding and "coming soon" check, before the app is drawn. Under `redesign_shell`
 * (DIAAT-565a) there is no "Access Verification" or "Redirecting" page: the check is a
 * skeleton with a polite status line, and a failed check is "BenchNotes couldn't load" with
 * Try again (it used to send the person to /coming-soon). The redirect to /coming-soon when
 * the API answers `should_show_coming_soon: true` stays (BD-shell-18-2). With the flag off
 * it is today's behaviour and words.
 */
export default function AccessGate({
  children,
}: {
  children: React.ReactNode;
}) {
  // Start with 'checking' to prevent flash of content
  const [accessStatus, setAccessStatus] = useState<"checking" | "allowed">(
    "checking"
  );
  const [isRedirecting, setIsRedirecting] = useState(false);
  const redesign = useRedesignFlag("redesign_shell");
  // The check outlives renders: it reads the flag as it is when the check ends, not as it was
  // when it began (the runtime flags may arrive meanwhile).
  const redesignRef = useRef(redesign);
  redesignRef.current = redesign;
  // Under the redesign a failed check is shown, with Try again; `attempt` runs it again.
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);

  // biome-ignore lint/correctness/useExhaustiveDependencies: `attempt` runs the check again (Try again)
  useEffect(() => {
    let isMounted = true;

    const checkAccess = async () => {
      setFailed(false);
      try {
        const response = await apiClient.request<OnboardingStatusResponse>(
          "/user/onboarding-status"
        );

        if (isMounted && response.data) {
          const should_show_onboarding = false;
          const { should_show_coming_soon } = response.data;

          // Handle redirects - check if we're in browser environment
          if (typeof window !== "undefined") {
            const currentPathname = window.location.pathname;
            const currentSearch = window.location.search;
            const onComingSoon = currentPathname?.startsWith("/coming-soon");
            const onOnboarding = currentPathname?.startsWith("/onboarding");
            // More specific check for transcript pages - look for ?id= or &id= pattern
            const isTranscriptPage = currentSearch?.match(/[?&]id=/);

            if (should_show_coming_soon && !onComingSoon) {
              setIsRedirecting(true);
              window.location.href = "/coming-soon";
              return;
            }
            if (
              !should_show_coming_soon &&
              should_show_onboarding &&
              !onOnboarding &&
              !isTranscriptPage
            ) {
              setIsRedirecting(true);
              window.location.href = "/onboarding";
              return;
            }
            if (
              !should_show_coming_soon &&
              !should_show_onboarding &&
              onComingSoon
            ) {
              setIsRedirecting(true);
              window.location.href = "/";
              return;
            }
          }

          // If we got here, no redirect needed - allow page to render
          setAccessStatus("allowed");
        }
      } catch (_e) {
        if (isMounted) {
          // Under the redesign an error is "could not load", not a trip to /coming-soon. The
          // coming-soon page itself needs no answer from the API, so it still renders.
          if (
            redesignRef.current &&
            typeof window !== "undefined" &&
            !window.location.pathname?.startsWith("/coming-soon")
          ) {
            setFailed(true);
            return;
          }
          // On error, redirect to coming-soon if not already there
          if (typeof window !== "undefined") {
            const currentPathname = window.location.pathname;
            const onComingSoon = currentPathname?.startsWith("/coming-soon");
            if (!onComingSoon) {
              setIsRedirecting(true);
              window.location.href = "/coming-soon";
              return;
            }
          }
          // If already on coming-soon, allow it to render
          setAccessStatus("allowed");
        }
      }
    };

    checkAccess();

    return () => {
      isMounted = false;
    };
    // Once on mount; again on Try again.
  }, [attempt]);

  if (redesign && failed) {
    return (
      <BareShell>
        <CouldNotLoad
          onRetry={() => {
            setAccessStatus("checking");
            setAttempt((n) => n + 1);
          }}
        />
      </BareShell>
    );
  }

  // The redesign draws a skeleton for both checking and redirecting.
  if (redesign && (accessStatus === "checking" || isRedirecting)) {
    return (
      <BareShell>
        <LoadingState />
      </BareShell>
    );
  }

  // Show loading screen while checking or redirecting
  if (accessStatus === "checking" || isRedirecting) {
    return (
      <BareShell>
        <div className="flex min-h-[60vh] items-center justify-center">
          <div
            className="text-center"
            role="status"
            aria-live="polite"
          >
            <h1 className="text-2xl font-semibold text-foreground mb-6">
              {isRedirecting ? "Redirecting" : "Access Verification"}
            </h1>
            <div
              className="animate-spin rounded-full h-12 w-12 border-b-2 border-blue-600 mx-auto mb-4"
              aria-hidden="true"
            />
            <p
              className="text-muted-foreground font-medium"
              aria-label="Verifying your access permissions"
            >
              {isRedirecting ? "Redirecting..." : "Verifying access..."}
            </p>
          </div>
        </div>
      </BareShell>
    );
  }

  // Render page content once check is complete and no redirect needed
  return children;
}
