"use client";

import { useEffect, useRef } from "react";
import { Checkbox } from "@/components/ui/checkbox";
import { Label } from "@/components/ui/label";
import type { FailedCall } from "@/lib/feedback/failed-calls";
import {
  pageNameOf,
  type TechnicalDetails,
} from "@/lib/feedback/technical-details";

/**
 * "We'll also send details of this page" in the feedback form (DIAAT-461):
 * exactly what goes with a report unless the sender unticks "Send these
 * details". The page is named by its route, never by what it shows (a case's
 * parties), and a hearing only by the page's own words for it.
 */

export interface PageDetailsAbout {
  /** The hearing, as the page names it. Its ids are what is sent. */
  hearing: string | null;
  jurisdiction: string;
  signedInAs: string;
}

function browserLine(technical: TechnicalDetails): string {
  const { browser } = technical;
  const name =
    browser.major === null ? browser.name : `${browser.name} ${browser.major}`;
  const parts = [
    `${name} on ${technical.os}`,
    `window ${technical.window_width}×${technical.window_height}`,
    `${technical.appearance} appearance`,
  ];
  if (!technical.online) parts.push("offline");
  return parts.join(", ");
}

export function sentAt(iso: string): string {
  return new Date(iso).toLocaleString("en-GB", {
    day: "numeric",
    month: "short",
    year: "numeric",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function callLine(call: FailedCall): string {
  return `${call.method} ${call.route}: ${call.status ?? "no answer"}${
    call.request_id ? ` (reference ${call.request_id})` : ""
  }`;
}

export function PageDetails({
  technical,
  about,
  share,
  onShareChange,
  reveal = false,
}: {
  technical: TechnicalDetails;
  about: PageDetailsAbout;
  share: boolean;
  onShareChange: (share: boolean) => void;
  /** Open the section, when unticking "Send these details" is the way to send. */
  reveal?: boolean;
}) {
  const section = useRef<HTMLDetailsElement>(null);
  useEffect(() => {
    if (reveal && section.current) section.current.open = true;
  }, [reveal]);
  const rows: [string, string][] = [
    ["Page", pageNameOf(technical.page)],
    ...(about.hearing
      ? ([["Hearing", about.hearing]] as [string, string][])
      : []),
    ["Address", technical.page],
    ["Jurisdiction", about.jurisdiction],
    ["Signed in as", about.signedInAs],
    ["Browser", browserLine(technical)],
    ["BenchNotes version", technical.web_version ?? "Not known"],
  ];
  const term = "text-muted-foreground";
  const value = "font-medium break-words sm:text-right";
  return (
    <details ref={section}>
      <summary className="cursor-pointer text-sm font-semibold">
        {share
          ? "We'll also send details of this page"
          : "Details of this page will not be sent"}
      </summary>
      <dl className="mt-3 grid grid-cols-1 gap-x-4 gap-y-1 text-sm sm:grid-cols-[auto_1fr]">
        {rows.map(([name, shown]) => (
          <div key={name} className="contents">
            <dt className={term}>{name}</dt>
            <dd className={value}>{shown}</dd>
          </div>
        ))}
        <div className="contents">
          <dt className={term}>Errors on this page</dt>
          <dd className={value}>
            {technical.failed_calls.length === 0 ? (
              "None"
            ) : (
              <ul>
                {technical.failed_calls.map((call, index) => (
                  <li key={index}>{callLine(call)}</li>
                ))}
              </ul>
            )}
          </dd>
        </div>
        <div className="contents">
          <dt className={term}>Time</dt>
          <dd className={value}>{sentAt(technical.opened_at)}</dd>
        </div>
      </dl>
      <div className="mt-3 flex items-start gap-3">
        <Checkbox
          id="feedback-share-details"
          checked={share}
          onCheckedChange={(on) => onShareChange(on === true)}
          className="mt-0.5"
        />
        <Label htmlFor="feedback-share-details" className="leading-snug">
          Send these details (they help us find the problem)
        </Label>
      </div>
    </details>
  );
}
