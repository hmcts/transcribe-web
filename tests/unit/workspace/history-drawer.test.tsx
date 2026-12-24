import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// DIAAT-556 (workspace-8): the History drawer. It replaces the "Modification history" section and
// the audit history of the old page: the changes to the transcript, per day, then who did what.

const h = vi.hoisted(() => ({ persona: null as unknown }));
vi.mock("@/providers/runtime-flags", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/providers/runtime-flags")>()),
  useMultiDayHearings: () => false,
  useTranscriptExport: () => false,
}));
vi.mock("@/providers/access", async () =>
  (await import("../../access-helpers")).mockAccessModule(
    () => h.persona as MeResponse
  )
);

import { useWorkspace } from "@/components/workspace/workspace-context";
import type { MeResponse } from "@/lib/access/types";
import type { Hearing } from "@/lib/recording/types";
import { ME } from "../../access-helpers";
import { hearingOf } from "../../recording/unit/hearing-fixtures";
import { DrawersInWorkspace, dayJob } from "./drawers-harness";
import "./dom-matchers";

let fetchMock: ReturnType<typeof vi.fn>;
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
const entry = (
  id: string,
  action: string,
  over: Record<string, unknown> = {}
) => ({
  id,
  timestamp: "2026-11-05T10:30:00Z",
  action,
  actor_label: "A. Judge",
  actor_role: "Judge",
  outcome: "success",
  ...over,
});

beforeEach(() => {
  h.persona = ME.judge;
  fetchMock = vi.fn().mockImplementation(async (url: string) =>
    String(url).includes("/history")
      ? json({
          items: [
            entry("h-1", "transcript.edit"),
            entry("h-2", "transcript.view", { job_id: "day-2" }),
          ],
          total: 2,
        })
      : json({ items: [], total: 0 })
  );
  vi.stubGlobal("fetch", fetchMock);
  Element.prototype.scrollIntoView = vi.fn();
});
afterEach(() => vi.unstubAllGlobals());

const historyCalls = () =>
  fetchMock.mock.calls.filter(([url]) => String(url).includes("/history"));

async function openHistory(
  hearing: Hearing = hearingOf([dayJob("day-1")]),
  children?: React.ReactNode
) {
  const user = userEvent.setup();
  render(<DrawersInWorkspace hearing={hearing}>{children}</DrawersInWorkspace>);
  const opener = screen.getByRole("button", { name: "Open history" });
  await user.click(opener);
  const drawer = await screen.findByRole("dialog", {
    name: "History of this hearing",
  });
  return { user, drawer, opener };
}

describe("History: changes to the transcript", () => {
  it("is a dialog named History of this hearing, focus on its heading, and the count in the section heading", async () => {
    const { drawer } = await openHistory();
    expect(
      within(drawer).getByRole("heading", { name: "History of this hearing" })
    ).toHaveFocus();
    expect(
      within(drawer).getByRole("heading", {
        name: "Changes to the transcript (1)",
      })
    ).toBeDefined();
  });

  it("has a captioned table with When, Change and By as column headers, and a Go to name that says where", async () => {
    const { drawer } = await openHistory();
    const table = within(drawer).getByRole("table", {
      name: "Changes to the transcript",
    });
    const headers = within(table).getAllByRole("columnheader");
    expect(headers.map((th) => th.textContent)).toEqual([
      "When",
      "Change",
      "By",
      "Go to",
    ]);
    for (const th of headers) expect(th.getAttribute("scope")).toBe("col");
    expect(table.querySelector("caption")?.textContent).toBe(
      "Changes to the transcript"
    );
    // What changed is in words, not only in colour: the kind, then before and after.
    expect(within(table).getByText("Whole-segment edit")).toBeDefined();
    expect(within(table).getByText("Good morning.")).toBeDefined();
    expect(within(table).getByText("Good morning, sir.")).toBeDefined();
    expect(
      within(table).getByText(/Passage at 13:49 · Appellant/)
    ).toBeDefined();
    expect(
      within(table).getByRole("button", { name: "Go to passage at 13:49" })
    ).toBeDefined();
    expect(within(table).getByText("Unknown")).toBeDefined();
  });

  it("says so when there are no changes", async () => {
    const hearing = hearingOf([
      dayJob("day-1", {
        segments: dayJob("day-1").segments?.map((s) => ({
          ...s,
          correctionHistory: undefined,
        })),
      }),
    ]);
    const { drawer } = await openHistory(hearing);
    expect(
      within(drawer).getByText(
        "No changes have been made to this transcript yet."
      )
    ).toBeDefined();
    expect(
      within(drawer).getByRole("heading", {
        name: "Changes to the transcript (0)",
      })
    ).toBeDefined();
  });

  it("Go to closes the drawer, scrolls the passage into view and leaves focus on the opener", async () => {
    const { user, drawer, opener } = await openHistory();
    const scroll = vi.fn();
    Element.prototype.scrollIntoView = scroll;
    await user.click(
      within(drawer).getByRole("button", { name: "Go to passage at 13:49" })
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(() => expect(scroll).toHaveBeenCalled());
    expect((scroll.mock.contexts[0] as HTMLElement).textContent).toContain(
      "Good morning, sir."
    );
    expect(opener).toHaveFocus();
  });

  it("closes with Escape and gives focus back to the opener", async () => {
    const { user, opener } = await openHistory();
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(opener).toHaveFocus();
  });

  it("has one table per day for a hearing of several, each named by its day", async () => {
    const hearing = hearingOf([dayJob("day-1"), dayJob("day-2")]);
    const { drawer } = await openHistory(hearing);
    expect(
      within(drawer).getByRole("heading", {
        name: "Changes to the transcript (2)",
      })
    ).toBeDefined();
    expect(
      within(drawer).getByRole("heading", { name: "Day 1", level: 4 })
    ).toBeDefined();
    expect(
      within(drawer).getByRole("table", {
        name: "Changes to the transcript, Day 2",
      })
    ).toBeDefined();
  });

  it("counts only the days whose transcript is loaded, and says so, until every day is read", async () => {
    const hearing = hearingOf([
      dayJob("day-1"),
      dayJob("day-2", { segments: undefined, accuracy: undefined }),
    ]);
    const { drawer } = await openHistory(hearing);
    expect(
      within(drawer).getByRole("heading", { name: "Changes to the transcript" })
    ).toBeDefined();
    expect(
      within(drawer).getByText(
        /actions taken on the days whose transcript is loaded, newest first\. Show another day's transcript to include its actions\./
      )
    ).toBeDefined();
  });

  it("follows a change made while it is open", async () => {
    function Change() {
      const workspace = useWorkspace();
      return (
        <button
          type="button"
          onClick={() =>
            workspace?.state?.applyJob(
              dayJob("day-1", {
                segments: dayJob("day-1").segments?.map((s, i) =>
                  i === 0
                    ? {
                        ...s,
                        correctionHistory: [
                          {
                            kind: "accept_all" as const,
                            timestamp: "2026-11-12T10:00:00Z",
                            previousText: s.text,
                            newText: s.text,
                          },
                        ],
                      }
                    : s
                ),
              })
            )
          }
        >
          Simulate a change
        </button>
      );
    }
    const { drawer } = await openHistory(undefined, <Change />);
    expect(
      within(drawer).getByRole("heading", {
        name: "Changes to the transcript (1)",
      })
    ).toBeDefined();
    // A button behind the open drawer is out of reach for a person; the page's own code (a poll,
    // a rename) is what applies the job. Click it directly.
    act(() => screen.getByText("Simulate a change").click());
    expect(
      await within(drawer).findByRole("heading", {
        name: "Changes to the transcript (2)",
      })
    ).toBeDefined();
    expect(within(drawer).getByText("Accepted as-is")).toBeDefined();
  });
});

describe("History: who did what", () => {
  it("lists the audit history under its own caption, with columns When, Who, What and Outcome, for a context that may read it", async () => {
    const { drawer } = await openHistory();
    const table = await within(drawer).findByRole("table", {
      name: "Audit history",
    });
    expect(
      within(table)
        .getAllByRole("columnheader")
        .map((th) => th.textContent)
    ).toEqual(["When", "Who", "What", "Outcome"]);
    for (const th of within(table).getAllByRole("columnheader")) {
      expect(th.getAttribute("scope")).toBe("col");
    }
    expect(within(table).getByText("Transcript edited")).toBeDefined();
    expect(within(table).getByText("Transcript viewed")).toBeDefined();
    expect(within(table).getAllByText("as judge").length).toBeGreaterThan(0);
    expect(
      within(drawer).getByRole("heading", { name: "Who did what" })
    ).toBeDefined();
    expect(historyCalls()[0][0]).toBe(
      "/api/hearings/day-1/history?page=1&page_size=20"
    );
  });

  it("adds a Day column for a hearing of several days", async () => {
    const hearing = hearingOf([dayJob("day-1"), dayJob("day-2")]);
    const { drawer } = await openHistory(hearing);
    const table = await within(drawer).findByRole("table", {
      name: "Audit history",
    });
    expect(
      within(table)
        .getAllByRole("columnheader")
        .map((th) => th.textContent)
    ).toEqual(["When", "Who", "What", "Outcome", "Day"]);
    expect(within(table).getByText("Day 2")).toBeDefined();
  });

  it("is not shown, and never asked for, without recording.audit.read", async () => {
    h.persona = ME.jurisdictionAdministrator;
    const { drawer } = await openHistory();
    expect(
      within(drawer).queryByRole("heading", { name: "Who did what" })
    ).toBeNull();
    expect(historyCalls()).toHaveLength(0);
    // The changes to the transcript are still there.
    expect(
      within(drawer).getByRole("table", { name: "Changes to the transcript" })
    ).toBeDefined();
  });

  it("says when nothing has been recorded, and when it could not be loaded", async () => {
    fetchMock.mockImplementation(async () => json({ items: [], total: 0 }));
    const first = await openHistory();
    expect(
      await within(first.drawer).findByText(/Nothing has been recorded/)
    ).toBeDefined();
  });

  it("reports a refusal in words", async () => {
    fetchMock.mockImplementation(async () => json({}, 500));
    const { drawer } = await openHistory();
    expect(
      await within(drawer).findByText(
        "The history could not be loaded. Try again."
      )
    ).toBeDefined();
  });

  it("pages, and reads again when the page's changes are answered", async () => {
    fetchMock.mockImplementation(async () =>
      json({
        items: Array.from({ length: 20 }, (_, i) =>
          entry(`h-${i}`, "transcript.view")
        ),
        total: 45,
      })
    );
    function Note() {
      const workspace = useWorkspace();
      return (
        <button type="button" onClick={() => workspace?.noteHistoryChange()}>
          Note a change
        </button>
      );
    }
    const { user, drawer } = await openHistory(undefined, <Note />);
    expect(await within(drawer).findByText("Page 1 of 3")).toBeDefined();
    await user.click(within(drawer).getByRole("button", { name: "Next" }));
    expect(await within(drawer).findByText("Page 2 of 3")).toBeDefined();
    expect(historyCalls().at(-1)?.[0]).toBe(
      "/api/hearings/day-1/history?page=2&page_size=20"
    );
    const before = historyCalls().length;
    act(() => screen.getByText("Note a change").click());
    await waitFor(() => expect(historyCalls().length).toBeGreaterThan(before));
    // Read in place: the page and its rows stay.
    expect(within(drawer).getByText("Page 2 of 3")).toBeDefined();
  });
});
