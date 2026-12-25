/**
 * Nothing typed into an address reaches telemetry: page.route, the only
 * attribute in transcribe-api's telemetry contract that holds a path, is the
 * route of one of the app's pages, from every event that carries it.
 */
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { describe, expect, it, vi } from "vitest";
import type { RelayEvent } from "@/lib/telemetry-relay";

const emitted = vi.hoisted(() => [] as RelayEvent[]);
vi.mock("@/lib/telemetry-relay", () => ({
  telemetryRelay: { emit: (event: RelayEvent) => emitted.push(event) },
}));
vi.mock("@/lib/analytics-consent", () => ({ hasAnalyticsConsent: () => true }));

import { track } from "@/lib/analytics";
import { createBrowserFailures } from "@/lib/browser-failures";

const TYPED = "PA-05217-2025";
const ID = "6f1c2d3e-4b5a-4c6d-8e7f-9a0b1c2d3e4f";

const SENDERS: Record<string, (address: string) => void> = {
  "page.viewed": (address) => track("$pageview", { $current_url: address }),
  "ui.error": (address) =>
    createBrowserFailures(
      { emit: (event) => emitted.push(event) },
      Date.now,
      () => address
    ).clientError(new TypeError("x"), "render"),
};

describe("page.route", () => {
  it("is the only attribute in the telemetry contract that can hold a path", () => {
    const contract = JSON.parse(
      readFileSync(
        join(process.cwd(), "tests/fixtures/telemetry-contract.json"),
        "utf8"
      )
    ) as { attributes: Record<string, unknown> };
    expect(
      Object.keys(contract.attributes).filter((name) =>
        /route|url|path|page|target|location/.test(name)
      )
    ).toEqual(["page.route"]);
  });

  describe.each(Object.keys(SENDERS))("on %s", (event) => {
    it.each([
      [`/recording/jobs/${TYPED}`, "/recording/jobs/:id"],
      [`/recording/jobs/${ID}?case=${TYPED}#day-2`, "/recording/jobs/:id"],
      [`https://benchnotes.example/help?case=${TYPED}`, "/help"],
      ["/your-details", "/your-details"],
      // DIAAT-564: a request id and a jurisdiction code in a Manage address are never kept.
      [`/manage/requests/${ID}`, "/manage/requests/:id"],
      [`/manage/jurisdictions/${TYPED}?x=smith`, "/manage/jurisdictions/:id"],
      [`/manage/lists/${TYPED}`, "/manage/lists/:id"],
      ["/manage/people", "/manage/people"],
      [`/manage/${TYPED}/smith`, "/:not-found"],
      [`/hearings/${TYPED}`, "/:not-found"],
      ["/smith-j", "/:not-found"],
      ["/Help", "/:not-found"],
    ])("sends %s as %s, keeping nothing typed", (address, route) => {
      emitted.length = 0;
      SENDERS[event](address);
      expect(emitted).toHaveLength(1);
      expect(emitted[0].name).toBe(event);
      expect(emitted[0].attributes?.["page.route"]).toBe(route);
      expect(JSON.stringify(emitted).toLowerCase()).not.toMatch(/05217|smith/);
    });
  });
});
