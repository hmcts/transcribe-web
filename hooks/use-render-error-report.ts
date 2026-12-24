"use client";

import { useEffect } from "react";
import { browserFailures } from "@/lib/browser-failures";
import { errorReference } from "@/lib/error-reference";
import { confirmTelemetryAccount } from "@/lib/telemetry-account";
import { installRelayLifecycle, telemetryRelay } from "@/lib/telemetry-relay";

/**
 * Reports a render error from an error boundary (`app/error.tsx`, `app/global-error.tsx`).
 *
 * No error tracker on CNP (Sentry removed, DIAAT-205): the error's type, route and digest go
 * to Application Insights through the relay (never its message). Server-side errors are there
 * with the same digest (instrumentation.ts), which is also shown on the page for support.
 * Both boundaries call this: a segment's `error.tsx` takes errors away from `global-error`,
 * so if only that one reported, render errors would silently stop being reported.
 *
 * The page may have replaced the root layout (global-error), so TelemetryBootstrap may never
 * have mounted: the relay's page-hide flush is installed here (idempotent), and the report
 * is sent now rather than after the batching delay, so leaving or reloading the error page
 * does not lose it. The relay sends nothing until it knows who is signed in, and the
 * user-settings provider that tells it may never have mounted: ask here, and again whenever
 * the page is shown after being hidden (the relay holds again then, and there may be no
 * provider to send what is kept).
 */
export function useRenderErrorReport(error: unknown): void {
  useEffect(() => {
    console.error(error);
    installRelayLifecycle(telemetryRelay);
    browserFailures.clientError(error, "render", errorReference(error));
    void telemetryRelay.flush();
    void confirmTelemetryAccount().then(() => telemetryRelay.flush());
  }, [error]);

  useEffect(() => {
    const onShown = () => {
      if (document.visibilityState !== "visible") return;
      void confirmTelemetryAccount().then(() => telemetryRelay.flush());
    };
    document.addEventListener("visibilitychange", onShown);
    return () => document.removeEventListener("visibilitychange", onShown);
  }, []);
}
