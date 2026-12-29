import { act, render, waitFor } from "@testing-library/react";
import { vi } from "vitest";
import { LiveRegions } from "@/components/shell/live-regions";
import { ToastHost } from "@/components/ui/toast-host";
import { HearingWorkspace } from "@/components/workspace/hearing-workspace";
import type { AvailableTemplate } from "@/lib/templates-api";
import { oneDayHearing } from "../../recording/unit/hearing-fixtures";
import { dayJob } from "./drawers-harness";

// DIAAT-547, workspace-25-a11y-gate: what the accessibility gate's test files share. The module
// mocks themselves (`vi.mock`) cannot live here (they are hoisted per file); each gate file has
// the same short list, kept in sync by hand, and this file holds the rest: the stubs jsdom needs,
// the hearing the transcript page loads, and the helper that mounts the real shell on a route.

export const HEARING_ID = "6f1c2d3e-4b5a-4c6d-8e7f-9a0b1c2d3e4f";

/** The three pages the gate covers (the spec's `/hearing/<id>/transcript`, `/hearing/current/*`). */
export const GATE_PAGES = [
  {
    name: "/hearing/<id>/transcript",
    hearingId: HEARING_ID,
    segments: ["transcript"],
  },
  { name: "/hearing/current/notes", hearingId: "current", segments: ["notes"] },
  {
    name: "/hearing/current/details",
    hearingId: "current",
    segments: ["details"],
  },
] as const;
export type GatePage = (typeof GATE_PAGES)[number];

/** Two templates, so Details has questions, a chooser and a change to make. */
export const TEMPLATES: AvailableTemplate[] = [
  {
    id: "11111111-1111-4111-8111-111111111111",
    name: "Judgment",
    service: null,
    sections: [
      { tag: "Background", label: "Background" },
      { tag: "Findings", label: "Findings" },
    ],
    fields: [
      {
        tag: "Reference",
        label: "Case number",
        type: "text",
        required: true,
        options: [],
      },
      {
        tag: "Appellant",
        label: "Appellant name",
        type: "text",
        required: true,
        options: [],
      },
      {
        tag: "Venue",
        label: "Venue",
        type: "text",
        required: false,
        options: [],
      },
    ],
  },
  {
    id: "22222222-2222-4222-8222-222222222222",
    name: "Short reasons",
    service: null,
    sections: [{ tag: "Findings", label: "Findings" }],
    fields: [
      {
        tag: "Reference",
        label: "Case number",
        type: "text",
        required: true,
        options: [],
      },
      {
        tag: "Outcome",
        label: "Outcome",
        type: "text",
        required: true,
        options: [],
      },
    ],
  },
];

/** jsdom lacks what Radix, the editor and the dock lean on. */
export function stubBrowserApis() {
  Element.prototype.scrollIntoView ??= vi.fn();
  Element.prototype.hasPointerCapture ??= vi.fn(() => false);
  Element.prototype.releasePointerCapture ??= vi.fn();
  Element.prototype.setPointerCapture ??= vi.fn();
  vi.stubGlobal(
    "ResizeObserver",
    class {
      observe() {
        // No-op for jsdom.
      }
      unobserve() {
        // No-op for jsdom.
      }
      disconnect() {
        // No-op for jsdom.
      }
    }
  );
  window.matchMedia ??= ((query: string) => ({
    matches: false,
    media: query,
    onchange: null,
    addEventListener: () => undefined,
    removeEventListener: () => undefined,
    addListener: () => undefined,
    removeListener: () => undefined,
    dispatchEvent: () => false,
  })) as typeof window.matchMedia;
}

/** A hearing with one finished day, two passages and a word to check, so every control draws. */
export function gateHearing() {
  return oneDayHearing(dayJob(HEARING_ID));
}

/** The hearing API answers with the gate hearing (the live page asks for it by id). */
export function serveHearing(fetchMock: ReturnType<typeof vi.fn>) {
  fetchMock.mockImplementation(async (input: unknown) => {
    const url = String(input);
    if (url.includes(`/api/hearings/${HEARING_ID}`)) {
      return {
        ok: true,
        status: 200,
        json: async () => ({ hearing: gateHearing() }),
      };
    }
    return { ok: true, status: 200, json: async () => ({}) };
  });
}

/**
 * The real shell on one of the pages, inside the `<main>` the root layout puts it in, with the live regions
 * and the toast host beside it (as the root layout does). Resolves once the page has drawn its tab.
 */
export async function mountPage(page: GatePage) {
  const view = render(
    <>
      <LiveRegions />
      <main id="main-content">
        <HearingWorkspace hearingId={page.hearingId} />
        <ToastHost />
      </main>
    </>
  );
  await waitFor(() => {
    if (view.container.querySelector('[data-slot="hearing-workspace"]')) return;
    throw new Error("the workspace has not drawn yet");
  });
  await act(async () => {
    for (let i = 0; i < 8; i += 1) await Promise.resolve();
  });
  return view;
}
