import { readFileSync } from "node:fs";
import { fireEvent, render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { expectAccessibleNames } from "../a11y/structure";

// DIAAT-548a: the table of the Hearings list, on its own (the page tests cover
// it as part of the page).

const push = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push }),
}));
vi.mock("next/link", () => ({
  default: ({
    children,
    href,
    ...props
  }: {
    children: React.ReactNode;
    href: string;
    [key: string]: unknown;
  }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));

import { HearingsTable } from "@/components/hearings/hearings-table";
import { rowSubLine } from "@/lib/hearings/sub-line";
import type { HearingListItem } from "@/lib/hearings/types";

const NOW = new Date("2026-12-09T12:00:00Z");

function item(
  key: string,
  over: Partial<HearingListItem> = {}
): HearingListItem {
  const [source, id] = key.split(":") as [HearingListItem["source"], string];
  return {
    key,
    source,
    id,
    reference: `Ref ${id}`,
    hearingTypes: [],
    date: "2026-12-01",
    dateLabel: "1 Dec 2026",
    updatedAt: "2026-12-09T11:00:00Z",
    recording: { state: "none" },
    notes: { words: null, present: false },
    decision: { state: "none", hasDocument: false },
    status: "draft",
    open:
      source === "recording"
        ? { kind: "href", href: `/recording/jobs/${id}` }
        : { kind: "sheet" },
    can: { rename: false, download: false, markIssued: false, delete: false },
    ...over,
  };
}

const DICTATION = item("dictation:d1", { hearingTypes: ["Face to face"] });
const RECORDING = item("recording:r1");

function table(over: Partial<React.ComponentProps<typeof HearingsTable>> = {}) {
  const props = {
    items: [DICTATION, RECORDING],
    caption: "Your hearings in Somewhere, sorted by date",
    referenceLabel: "Case reference",
    sort: "date" as const,
    dir: "desc" as const,
    onSort: vi.fn(),
    selected: new Set<string>(),
    pageSelection: "none" as const,
    onToggle: vi.fn(),
    onTogglePage: vi.fn(),
    onOpenSheet: vi.fn(),
    now: NOW,
    ...over,
  };
  const view = render(<HearingsTable {...props} />);
  return { ...view, props };
}

afterEach(() => push.mockReset());

describe("the reference cell", () => {
  it("is a link for a row that opens an address, a button for one that opens the sheet", () => {
    table();
    expect(
      screen.getByRole("link", { name: "Ref r1" }).getAttribute("href")
    ).toBe("/recording/jobs/r1");
    expect(screen.queryByRole("link", { name: "Ref d1" })).toBeNull();
    expect(screen.getByRole("button", { name: "Ref d1" })).toBeTruthy();
  });

  it("calls onOpenSheet with the row when the dictation button is pressed", () => {
    const { props } = table();
    fireEvent.click(screen.getByRole("button", { name: "Ref d1" }));
    expect(props.onOpenSheet).toHaveBeenCalledWith(DICTATION);
  });

  it("has a sub-line: the types, then the template, else the source word", () => {
    expect(rowSubLine(DICTATION)).toBe("Face to face");
    expect(
      rowSubLine({ ...DICTATION, templateName: "Decision and reasons" })
    ).toBe("Face to face · Decision and reasons");
    expect(rowSubLine({ ...RECORDING, recording: { state: "ready" } })).toBe(
      "Recording"
    );
    // Set up with New hearing: it does not claim a recording it does not have.
    expect(rowSubLine(RECORDING)).toBe("No recording yet");
    expect(rowSubLine(item("dictation:d2"))).toBe("Dictation");
  });
});

describe("clicking a row", () => {
  const rowOf = (name: string) =>
    screen.getByText(name).closest("tr") as HTMLElement;

  it("navigates for a row that opens an address (a mouse convenience)", () => {
    table();
    fireEvent.click(within(rowOf("Ref r1")).getByText("1 Dec 2026"));
    expect(push).toHaveBeenCalledWith("/recording/jobs/r1");
  });

  it("does not navigate for a row that opens the sheet", () => {
    const { props } = table();
    fireEvent.click(within(rowOf("Ref d1")).getByText("1 Dec 2026"));
    expect(push).not.toHaveBeenCalled();
    expect(props.onOpenSheet).not.toHaveBeenCalled();
  });

  it("does not navigate when the checkbox is clicked", () => {
    const { props } = table();
    fireEvent.click(screen.getByRole("checkbox", { name: "Select Ref r1" }));
    expect(push).not.toHaveBeenCalled();
    expect(props.onToggle).toHaveBeenCalledWith("recording:r1", true);
  });

  it("does not navigate when the link itself is clicked (the link does it)", () => {
    table();
    fireEvent.click(screen.getByRole("link", { name: "Ref r1" }));
    expect(push).not.toHaveBeenCalled();
  });

  it("does not navigate when the actions cell is clicked", () => {
    table({
      renderActions: (row) => (
        <button type="button" aria-label={`Actions for ${row.reference}`}>
          ...
        </button>
      ),
    });
    fireEvent.click(screen.getByRole("button", { name: "Actions for Ref r1" }));
    fireEvent.click(
      rowOf("Ref r1").querySelector("td:last-child") as HTMLElement
    );
    expect(push).not.toHaveBeenCalled();
  });
});

describe("keyboard order", () => {
  it("tabs through a row as the checkbox, the reference, then the actions", async () => {
    const user = userEvent.setup();
    table({
      items: [RECORDING],
      renderActions: (row) => (
        <button type="button" aria-label={`Actions for ${row.reference}`}>
          ...
        </button>
      ),
    });
    // The header controls come first; then the row. A table that fits has no
    // region Tab stop of its own (the next test covers one that overflows).
    const names: string[] = [];
    for (let i = 0; i < 7; i++) {
      await user.tab();
      const el = document.activeElement as HTMLElement;
      names.push(
        el.getAttribute("aria-label") ??
          el.textContent?.replace(/[↑↓↕]/g, "").trim() ??
          ""
      );
    }
    expect(names).toEqual([
      "Select all hearings on this page",
      "Case reference",
      "Date",
      "Status",
      "Select Ref r1",
      "Ref r1",
      "Actions for Ref r1",
    ]);
  });

  it("adds no empty Tab stop while the table fits", () => {
    table();
    expect(document.querySelector('[data-slot="table-wrap"]')).not.toBeNull();
    expect(screen.queryByRole("region")).toBeNull();
    expect(
      document
        .querySelector('[data-slot="table-wrap"]')
        ?.getAttribute("tabindex")
    ).toBeNull();
  });

  it("makes the table a labelled, focusable region while it scrolls sideways", () => {
    vi.spyOn(HTMLElement.prototype, "scrollWidth", "get").mockReturnValue(700);
    vi.spyOn(HTMLElement.prototype, "clientWidth", "get").mockReturnValue(320);
    try {
      table();
      const region = screen.getByRole("region", {
        name: "Your hearings in Somewhere, sorted by date (scrolls sideways)",
      });
      expect(region.getAttribute("tabindex")).toBe("0");
      expect(region.className).toContain("overflow-auto");
      // The sr-only text inside is absolutely positioned: without a positioned
      // region it escapes the clipping and widens the page (seen at 320 px).
      expect(region.className).toContain("relative");
    } finally {
      vi.restoreAllMocks();
    }
  });
});

describe("the table's structure", () => {
  it("makes the reference the row's own header (th scope=row), so a row is named by it", () => {
    table();
    const header = screen.getByRole("rowheader", { name: /Ref r1/ });
    expect(header.tagName).toBe("TH");
    expect(header.getAttribute("scope")).toBe("row");
    expect(within(header).getByRole("link", { name: "Ref r1" })).toBeTruthy();
    expect(screen.getAllByRole("rowheader")).toHaveLength(2);
  });

  it("puts aria-sort on the sorted header only and arrows that are hidden", () => {
    table();
    const sorted = (name: string) =>
      screen
        .getByRole("columnheader", { name: new RegExp(`^${name}`) })
        .getAttribute("aria-sort");
    expect(sorted("Date")).toBe("descending");
    expect(sorted("Case reference")).toBe("none");
    expect(sorted("Status")).toBe("none");
    for (const th of screen.getAllByRole("columnheader")) {
      for (const arrow of th.querySelectorAll("button svg")) {
        expect(arrow.getAttribute("aria-hidden")).toBe("true");
      }
    }
  });

  it("sorts by the column's key", () => {
    const { props } = table();
    fireEvent.click(screen.getByRole("button", { name: "Status" }));
    expect(props.onSort).toHaveBeenCalledWith("status");
  });
});

describe("selection", () => {
  it("shows a selected row, and marks the header mixed while only some rows are chosen", () => {
    table({ selected: new Set(["recording:r1"]), pageSelection: "some" });
    expect(
      screen
        .getByRole("checkbox", { name: "Select Ref r1" })
        .getAttribute("aria-checked")
    ).toBe("true");
    expect(
      screen
        .getByRole("checkbox", { name: "Select Ref d1" })
        .getAttribute("aria-checked")
    ).toBe("false");
    expect(
      screen
        .getByRole("checkbox", { name: "Select all hearings on this page" })
        .getAttribute("aria-checked")
    ).toBe("mixed");
  });

  it("checks the header when the whole page is chosen, and leaves it clear when none is", () => {
    const header = () =>
      screen.getByRole("checkbox", {
        name: "Select all hearings on this page",
      });
    const view = table({ pageSelection: "all" });
    expect(header().getAttribute("aria-checked")).toBe("true");
    expect(header().getAttribute("data-state")).toBe("checked");
    view.unmount();
    table({ pageSelection: "none" });
    expect(header().getAttribute("aria-checked")).toBe("false");
  });

  it("draws a dash, not a tick, for the mixed state", () => {
    table({ pageSelection: "some" });
    const header = screen.getByRole("checkbox", {
      name: "Select all hearings on this page",
    });
    expect(header.getAttribute("data-state")).toBe("indeterminate");
    // The dash is shown (and the tick hidden) by the indeterminate state; the
    // shape differs, so the state is not colour alone.
    const dash = header.querySelector('[data-slot="checkbox-dash"]');
    expect(dash?.getAttribute("class")).toContain(
      "group-data-[state=indeterminate]/check:block"
    );
    expect(
      header.querySelector("svg:not([data-slot])")?.getAttribute("class")
    ).toContain("group-data-[state=indeterminate]/check:hidden");
  });

  it("choosing the mixed header selects the page", () => {
    const { props } = table({ pageSelection: "some" });
    fireEvent.click(
      screen.getByRole("checkbox", { name: "Select all hearings on this page" })
    );
    expect(props.onTogglePage).toHaveBeenCalledWith(true);
  });

  it("the header checkbox calls onTogglePage", () => {
    const { props } = table({ pageSelection: "none" });
    fireEvent.click(
      screen.getByRole("checkbox", { name: "Select all hearings on this page" })
    );
    expect(props.onTogglePage).toHaveBeenCalledWith(true);
  });

  it("every checkbox is at least 24 px (AC-X4)", () => {
    table();
    for (const box of screen.getAllByRole("checkbox")) {
      expect(box.className).toContain("size-6");
    }
  });
});

describe("the note under the status badge (parity P-2)", () => {
  it("says how many days are complete for a hearing of several days still running", () => {
    table({
      items: [
        item("recording:r2", {
          status: "transcribing",
          recording: { state: "processing", days: 3, daysComplete: 2 },
          progressNote: "2 of 3 days complete",
        }),
      ],
    });
    expect(screen.getByText("2 of 3 days complete")).toBeTruthy();
  });

  it("shows the progress note beside a failure note, as the Recordings list does", () => {
    table({
      items: [
        item("recording:r2", {
          status: "attention",
          failureNote: "1 day failed",
          progressNote: "1 of 3 days complete",
        }),
      ],
    });
    expect(screen.getByText("1 of 3 days complete")).toBeTruthy();
    expect(screen.getByText("1 day failed")).toBeTruthy();
  });

  it("renders the notes with HearingStatusNotes: a failure has an icon, a progress note has none", () => {
    table({
      items: [
        item("recording:r2", {
          status: "attention",
          failureNote: "1 day failed",
          progressNote: "1 of 3 days complete",
        }),
      ],
    });
    const notes = document.querySelectorAll(".hn-status-note");
    expect(notes).toHaveLength(2);
    expect(notes[0].getAttribute("data-tone")).toBe("neutral");
    expect(notes[0].querySelector("svg")).toBeNull();
    expect(notes[1].getAttribute("data-tone")).toBe("error");
    expect(notes[1].querySelector("svg")?.getAttribute("aria-hidden")).toBe(
      "true"
    );
  });

  it("has the note markup in one place: the table does not inline its own", () => {
    const source = readFileSync(
      "components/hearings/hearings-table.tsx",
      "utf8"
    );
    expect(source).not.toContain("hn-status-note");
    expect(source).toContain("HearingStatusNotes");
  });

  it("has no note for a one-day hearing", () => {
    table({
      items: [
        item("recording:r3", {
          status: "transcribing",
          recording: { state: "processing" },
        }),
      ],
    });
    expect(screen.queryByText(/days? complete/)).toBeNull();
  });
});

describe("the row's content", () => {
  it("leaves the actions cell empty without renderActions (the row menu is hearings-6's)", () => {
    table();
    expect(screen.queryByRole("button", { name: /^Actions for/ })).toBeNull();
    expect(screen.getByRole("columnheader", { name: "Actions" })).toBeTruthy();
  });

  it("says nothing about an update time it does not have", () => {
    table({ items: [item("recording:r9", { updatedAt: null })] });
    expect(screen.queryByText(/^Updated/)).toBeNull();
  });

  it("names every control", () => {
    const { container } = table({
      renderActions: (row) => (
        <button type="button" aria-label={`Actions for ${row.reference}`}>
          ...
        </button>
      ),
    });
    expectAccessibleNames(container);
  });
});
