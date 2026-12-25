"use client";

import { useEffect, useState } from "react";
import { Separator } from "@/components/ui/separator";
import {
  type AnalyticsConsent,
  hideCookieBanner,
  readAnalyticsConsent,
  writeAnalyticsConsent,
} from "@/lib/analytics-consent";

// TODO(copy owner): confirm the wording "analytics" (not "analytics cookies").
// No analytics cookies are set today (OBS-3), so the page must not claim any.

const RADIO_ROW = "flex min-h-6 cursor-pointer items-center gap-3 py-1 text-sm";
const RADIO_INPUT = "size-6 shrink-0 cursor-pointer accent-primary";

export function CookieSettingsForm({ sessionHours }: { sessionHours: number }) {
  const [analytics, setAnalytics] = useState<AnalyticsConsent>("off");
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    setAnalytics(readAnalyticsConsent());
    // The root layout persists across client navigations, so a banner shown on
    // another page would otherwise stay visible here.
    hideCookieBanner();
  }, []);

  function choose(value: AnalyticsConsent) {
    setAnalytics(value);
    // The confirmation describes the saved choice, so a new choice clears it.
    setSaved(false);
  }

  function handleSubmit(e: { preventDefault(): void }) {
    e.preventDefault();
    // Written here rather than by the cookie manager's preferences form handler:
    // it is initialised once in the layout, so on client-side navigation to this
    // page the form was not in the DOM and no listener is attached.
    writeAnalyticsConsent(analytics);
    hideCookieBanner();
    setSaved(true);
  }

  return (
    <div className="container max-w-3xl py-6 md:py-10">
      <div className="space-y-6">
        <h1 className="text-3xl font-bold tracking-tight">Cookie settings</h1>
        <Separator />

        <p className="text-muted-foreground">
          Cookies are small files saved on your device. We use some to make
          BenchNotes work. We also ask whether we may record how the service is
          used.
        </p>

        <section className="space-y-3">
          <h2 className="text-xl font-semibold">Essential cookies</h2>
          <p className="text-sm text-muted-foreground">
            These keep you signed in and remember your choices. They&apos;re
            always on.
          </p>
          <div
            role="region"
            aria-label="Essential cookies (scrolls sideways)"
            tabIndex={0}
            className="overflow-x-auto rounded-md border focus-visible:outline-2 focus-visible:outline-offset-2 focus-visible:outline-ring"
          >
            <table className="w-full text-sm">
              <caption className="sr-only">Essential cookies</caption>
              <thead className="bg-muted">
                <tr>
                  <th scope="col" className="px-4 py-2 text-left font-medium">
                    Name
                  </th>
                  <th scope="col" className="px-4 py-2 text-left font-medium">
                    Purpose
                  </th>
                  <th scope="col" className="px-4 py-2 text-left font-medium">
                    Expires
                  </th>
                </tr>
              </thead>
              <tbody>
                <tr className="border-t">
                  <td className="px-4 py-2 font-mono text-xs">
                    transcribe_session
                  </td>
                  <td className="px-4 py-2 text-muted-foreground">
                    Keeps you signed in
                  </td>
                  <td className="px-4 py-2 text-muted-foreground">
                    {sessionHours} hours
                  </td>
                </tr>
                <tr className="border-t">
                  <td className="px-4 py-2 font-mono text-xs">
                    transcribe_login_state
                  </td>
                  <td className="px-4 py-2 text-muted-foreground">
                    Protects your sign-in while it is in progress
                  </td>
                  <td className="px-4 py-2 text-muted-foreground">
                    10 minutes
                  </td>
                </tr>
                <tr className="border-t">
                  <td className="px-4 py-2 font-mono text-xs">
                    judicial-transcribe-cookie-preferences
                  </td>
                  <td className="px-4 py-2 text-muted-foreground">
                    Remembers your cookie choice
                  </td>
                  <td className="px-4 py-2 text-muted-foreground">1 year</td>
                </tr>
              </tbody>
            </table>
          </div>
        </section>

        <section className="space-y-3">
          <h2 className="text-xl font-semibold">Analytics (optional)</h2>
          <p className="text-sm text-muted-foreground">
            If you allow analytics, we record which parts of BenchNotes are
            used, for example which pages are viewed and when minutes are
            generated or copied, so we can improve the service. These records
            are kept in HMCTS&apos;s own monitoring service. They do not include
            your name, email address, transcripts, notes or case details, and no
            analytics cookies are set on your device.
          </p>
          <p className="text-sm text-muted-foreground">
            Whatever you choose, we record whether the service is working (for
            example, when a recording fails to start or an autosave fails) so
            that problems can be fixed. This information is needed to run the
            service and does not include your name, email address, transcripts,
            notes or case details. Your browser&apos;s local storage holds these
            records briefly if they cannot be sent straight away, for example
            when the page closes unexpectedly.
          </p>

          <form
            className="cookie-preferences-form space-y-4"
            onSubmit={handleSubmit}
          >
            <fieldset className="space-y-1">
              <legend className="mb-1 text-sm font-medium">
                Do you want to allow analytics?
              </legend>
              <label htmlFor="analytics-on" className={RADIO_ROW}>
                <input
                  id="analytics-on"
                  type="radio"
                  name="analytics"
                  value="on"
                  checked={analytics === "on"}
                  onChange={() => choose("on")}
                  className={RADIO_INPUT}
                />
                Yes, allow analytics
              </label>
              <label htmlFor="analytics-off" className={RADIO_ROW}>
                <input
                  id="analytics-off"
                  type="radio"
                  name="analytics"
                  value="off"
                  checked={analytics === "off"}
                  onChange={() => choose("off")}
                  className={RADIO_INPUT}
                />
                No, do not allow analytics
              </label>
            </fieldset>

            <button
              type="submit"
              className="inline-flex min-h-6 items-center rounded-md bg-primary px-4 py-2 text-sm font-medium text-primary-foreground shadow-sm hover:bg-primary/90"
            >
              Save cookie settings
            </button>
          </form>

          {/* Always in the page so a screen reader announces the text when it appears. */}
          <div
            role="status"
            className={saved ? "text-sm font-medium" : undefined}
          >
            {saved ? (
              <p className="rounded-md border border-border bg-muted px-4 py-3">
                Your cookie settings have been saved.
              </p>
            ) : null}
          </div>
        </section>
      </div>
    </div>
  );
}
