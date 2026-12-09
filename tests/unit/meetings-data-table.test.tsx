import {
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { MeetingsDataTable } from "@/components/meetings-table/data-table";
import type { MeetingRow } from "@/components/meetings-table/types";

// DIAAT-322: these screens as the IAC sees them.
vi.mock("@/providers/jurisdiction", async () =>
  (await import("../jurisdiction-helpers")).mockJurisdictionModule("IAC")
);

const meetings: MeetingRow[] = [
  {
    id: "1",
    title: "Budget hearing",
    createdDatetime: "2026-03-20T10:00:00Z",
    createdLabel: "20 March 2026",
    createdExactLabel: "20/03/2026 at 10:00",
    createdTimestamp: new Date("2026-03-20T10:00:00Z").getTime(),
    hearingTypes: ["Case management"],
    isDone: false,
    documentBlobPath: null,
    source: {
      id: "1",
      title: "Budget hearing",
      created_datetime: "2026-03-20T10:00:00Z",
      is_showable_in_ui: true,
      tags: ["Case management"],
    },
  },
  {
    id: "2",
    title: "Appeal hearing",
    createdDatetime: "2026-03-18T09:30:00Z",
    createdLabel: "18 March 2026",
    createdExactLabel: "18/03/2026 at 09:30",
    createdTimestamp: new Date("2026-03-18T09:30:00Z").getTime(),
    hearingTypes: ["Appeal"],
    isDone: true,
    documentBlobPath: null,
    source: {
      id: "2",
      title: "Appeal hearing",
      created_datetime: "2026-03-18T09:30:00Z",
      is_showable_in_ui: true,
      tags: ["Appeal", "Done"],
    },
  },
];

describe("MeetingsDataTable accessibility", () => {
  it("provides labelled search and contextual filters for recent recordings", () => {
    render(
      <MeetingsDataTable
        data={meetings}
        onOpenMeeting={vi.fn()}
        onRenameMeeting={vi.fn()}
        onDeleteMeeting={vi.fn()}
        onDownloadDocument={vi.fn()}
        onToggleDone={vi.fn()}
        onBulkDelete={vi.fn()}
        onBulkMarkDone={vi.fn()}
        isBulkDeleting={false}
        isBulkMarkingDone={false}
      />
    );

    expect(
      screen
        .getByLabelText("Search recent recordings")
        .getAttribute("aria-controls")
    ).toBe("recent-recordings-table");
    expect(
      screen
        .getByLabelText("Search recent recordings")
        .getAttribute("aria-describedby")
        ?.split(" ")
        .map((id) => document.getElementById(id)?.textContent)
    ).toEqual([
      "Search recent recordings by hearing title or date.",
      "Use these controls to filter the recent recordings table. Results update automatically as you search or apply filters.",
    ]);
    expect(
      screen.getByRole("combobox", {
        name: "Filter recent recordings by hearing type",
      })
    ).toBeTruthy();
    expect(
      screen
        .getByRole("button", {
          name: "Show all recent recordings",
        })
        .getAttribute("aria-pressed")
    ).toBe("true");
    expect(
      screen
        .getByRole("button", {
          name: "Filter recent recordings to today",
        })
        .getAttribute("aria-pressed")
    ).toBe("false");
  });

  it("announces result updates when search changes the recent recordings table", () => {
    render(
      <MeetingsDataTable
        data={meetings}
        onOpenMeeting={vi.fn()}
        onRenameMeeting={vi.fn()}
        onDeleteMeeting={vi.fn()}
        onDownloadDocument={vi.fn()}
        onToggleDone={vi.fn()}
        onBulkDelete={vi.fn()}
        onBulkMarkDone={vi.fn()}
        isBulkDeleting={false}
        isBulkMarkingDone={false}
      />
    );

    fireEvent.change(screen.getByLabelText("Search recent recordings"), {
      target: { value: "Budget" },
    });

    expect(screen.getByRole("status").textContent).toContain(
      "Recent recordings updated. Showing 1 of 2 recordings. Search term: Budget."
    );
  });
});

const rowOf = (
  id: string,
  title: string,
  created: string | null,
  hearingTypes: string[]
): MeetingRow => ({
  id,
  title,
  createdDatetime: created,
  createdLabel: created ? `Label for ${id}` : "Unknown date",
  createdExactLabel: created ? `Exact label for ${id}` : "Unknown date",
  createdTimestamp: created ? new Date(created).getTime() : 0,
  hearingTypes,
  isDone: false,
  documentBlobPath: null,
  source: {
    id,
    title,
    created_datetime: created,
    is_showable_in_ui: true,
    tags: hearingTypes,
  },
});

describe("MeetingsDataTable filters", () => {
  const RECORDINGS = [
    rowOf("today", "Morning bail hearing", "2026-03-20T09:30:00", ["Bail"]),
    rowOf("recent", "Synthetic appeal-hearing", "2026-03-15T14:00:00", [
      "Appeal",
    ]),
    rowOf("older", "Case management review", "2026-03-13T10:00:00", [
      "Case management",
    ]),
    rowOf("undated", "Undated dictation", null, []),
  ];

  const titlesShown = () =>
    within(screen.getByRole("table", { name: /^Recent recordings/ }))
      .getAllByRole("row")
      .slice(1)
      .map(
        (row) =>
          within(row).queryAllByRole("cell")[1]?.textContent ?? row.textContent
      );

  const announced = () =>
    screen
      .getAllByRole("status")
      .find((region) => region.textContent?.startsWith("Recent recordings"))
      ?.textContent;

  const pressed = () =>
    screen
      .queryAllByRole("button", { pressed: true })
      .map((button) => button.getAttribute("aria-label"));

  const chooseDay = (day: RegExp) => {
    fireEvent.click(
      screen.getByRole("button", {
        name: "Filter recent recordings by exact date",
      })
    );
    fireEvent.click(screen.getByRole("button", { name: day }));
  };

  const chooseHearingType = (type: string) => {
    fireEvent.keyDown(
      screen.getByRole("combobox", {
        name: "Filter recent recordings by hearing type",
      }),
      { key: "Enter" }
    );
    fireEvent.click(screen.getByRole("option", { name: type }));
  };

  function renderTable() {
    render(
      <MeetingsDataTable
        data={RECORDINGS}
        onOpenMeeting={vi.fn()}
        onRenameMeeting={vi.fn()}
        onDeleteMeeting={vi.fn()}
        onDownloadDocument={vi.fn()}
        onToggleDone={vi.fn()}
        onBulkDelete={vi.fn()}
        onBulkMarkDone={vi.fn()}
        isBulkDeleting={false}
        isBulkMarkingDone={false}
      />
    );
  }

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-03-20T12:00:00"));
    Element.prototype.hasPointerCapture ??= () => false;
    Element.prototype.scrollIntoView ??= () => undefined;
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("shows only today's recordings, then the last seven days', then all again", () => {
    renderTable();
    expect(pressed()).toEqual(["Show all recent recordings"]);

    fireEvent.click(
      screen.getByRole("button", { name: "Filter recent recordings to today" })
    );
    expect(titlesShown()).toEqual(["Morning bail hearing"]);
    expect(announced()).toBe(
      "Recent recordings updated. Showing 1 of 4 recordings. Date filter: today."
    );
    expect(pressed()).toEqual(["Filter recent recordings to today"]);

    fireEvent.click(
      screen.getByRole("button", {
        name: "Filter recent recordings to the last 7 days",
      })
    );
    expect(titlesShown()).toEqual([
      "Morning bail hearing",
      "Synthetic appeal-hearing",
    ]);
    expect(announced()).toBe(
      "Recent recordings updated. Showing 2 of 4 recordings. Date filter: last 7 days."
    );
    expect(pressed()).toEqual(["Filter recent recordings to the last 7 days"]);

    fireEvent.click(
      screen.getByRole("button", { name: "Show all recent recordings" })
    );
    expect(titlesShown()).toHaveLength(4);
    expect(announced()).toBe(
      "Recent recordings updated. Showing 4 of 4 recordings."
    );
    expect(pressed()).toEqual(["Show all recent recordings"]);
  });

  it("applies one date filter at a time", () => {
    renderTable();
    fireEvent.click(
      screen.getByRole("button", { name: "Filter recent recordings to today" })
    );

    chooseDay(/March 15th, 2026/);

    expect(titlesShown()).toEqual(["Synthetic appeal-hearing"]);
    expect(pressed()).toEqual([
      "Filter recent recordings by exact date, 15/03/2026",
    ]);

    fireEvent.click(
      screen.getByRole("button", {
        name: "Filter recent recordings to the last 7 days",
      })
    );

    expect(titlesShown()).toEqual([
      "Morning bail hearing",
      "Synthetic appeal-hearing",
    ]);
    expect(pressed()).toEqual(["Filter recent recordings to the last 7 days"]);
    expect(
      screen.getByRole("button", {
        name: "Filter recent recordings by exact date",
      }).textContent
    ).toBe("Pick a date");
  });

  it("filters to one day chosen on the calendar, and clears it", () => {
    renderTable();

    fireEvent.click(
      screen.getByRole("button", {
        name: "Filter recent recordings by exact date",
      })
    );
    fireEvent.click(screen.getByRole("button", { name: /March 15th, 2026/ }));

    expect(titlesShown()).toEqual(["Synthetic appeal-hearing"]);
    expect(announced()).toBe(
      "Recent recordings updated. Showing 1 of 4 recordings. Exact date filter: 15/03/2026."
    );
    expect(pressed()).toEqual([
      "Filter recent recordings by exact date, 15/03/2026",
    ]);
    expect(
      screen.getByRole("button", {
        name: "Filter recent recordings by exact date, 15/03/2026",
      }).textContent
    ).toBe("15/03/2026");

    fireEvent.click(
      screen.getByRole("button", {
        name: "Clear exact date filter for recent recordings",
      })
    );

    expect(titlesShown()).toHaveLength(4);
    expect(pressed()).toEqual(["Show all recent recordings"]);
    expect(
      screen.getByRole("button", {
        name: "Filter recent recordings by exact date",
      }).textContent
    ).toBe("Pick a date");
  });

  it("finds recordings by the words of a date as well as by title", () => {
    renderTable();
    const search = screen.getByLabelText("Search recent recordings");

    fireEvent.change(search, { target: { value: "13/03/2026" } });
    expect(titlesShown()).toEqual(["Case management review"]);

    fireEvent.change(search, { target: { value: "Sunday" } });
    expect(titlesShown()).toEqual(["Synthetic appeal-hearing"]);

    fireEvent.change(search, { target: { value: "appeal hearing" } });
    expect(titlesShown()).toEqual(["Synthetic appeal-hearing"]);

    fireEvent.change(search, { target: { value: "no such hearing" } });
    expect(
      screen.getByText("No hearings matched your current search or filters.")
    ).toBeTruthy();
    expect(announced()).toBe(
      "Recent recordings updated. Showing 0 of 4 recordings. Search term: no such hearing."
    );
  });

  it("resets the search and every filter at once", () => {
    renderTable();
    expect(screen.queryByRole("button", { name: /Reset filters/ })).toBeNull();
    fireEvent.change(screen.getByLabelText("Search recent recordings"), {
      target: { value: "hearing" },
    });
    fireEvent.click(
      screen.getByRole("button", { name: "Filter recent recordings to today" })
    );
    expect(titlesShown()).toEqual(["Morning bail hearing"]);

    fireEvent.click(screen.getByRole("button", { name: /Reset filters/ }));

    expect(titlesShown()).toHaveLength(4);
    expect(
      (screen.getByLabelText("Search recent recordings") as HTMLInputElement)
        .value
    ).toBe("");
    expect(announced()).toBe(
      "Recent recordings updated. Showing 4 of 4 recordings."
    );
    expect(screen.queryByRole("button", { name: /Reset filters/ })).toBeNull();
  });

  it.each([
    [
      "a search",
      () =>
        fireEvent.change(screen.getByLabelText("Search recent recordings"), {
          target: { value: "hearing" },
        }),
    ],
    [
      "today",
      () =>
        fireEvent.click(
          screen.getByRole("button", {
            name: "Filter recent recordings to today",
          })
        ),
    ],
    ["an exact date", () => chooseDay(/March 15th, 2026/)],
    ["a hearing type", () => chooseHearingType("Appeal")],
  ] as const)("offers Reset filters for %s alone, which shows every recording again", (_filter, apply) => {
    renderTable();

    apply();
    expect(titlesShown().length).toBeLessThan(4);

    fireEvent.click(screen.getByRole("button", { name: /Reset filters/ }));

    expect(titlesShown()).toHaveLength(4);
    expect(pressed()).toEqual(["Show all recent recordings"]);
    expect(screen.queryByRole("button", { name: /Reset filters/ })).toBeNull();
  });

  it("filters by hearing type, then shows every type again", () => {
    renderTable();
    const typeFilter = screen.getByRole("combobox", {
      name: "Filter recent recordings by hearing type",
    });

    fireEvent.keyDown(typeFilter, { key: "Enter" });
    fireEvent.click(screen.getByRole("option", { name: "Appeal" }));

    expect(titlesShown()).toEqual(["Synthetic appeal-hearing"]);
    expect(announced()).toBe(
      "Recent recordings updated. Showing 1 of 4 recordings. Hearing type filter: Appeal."
    );

    fireEvent.keyDown(typeFilter, { key: "Enter" });
    fireEvent.click(screen.getByRole("option", { name: "All hearing types" }));

    expect(titlesShown()).toHaveLength(4);
  });

  it("offers only the hearing types of the recordings the date filter shows", () => {
    renderTable();
    fireEvent.click(
      screen.getByRole("button", { name: "Filter recent recordings to today" })
    );

    fireEvent.keyDown(
      screen.getByRole("combobox", {
        name: "Filter recent recordings by hearing type",
      }),
      {
        key: "Enter",
      }
    );

    expect(
      screen.getAllByRole("option").map((option) => option.textContent)
    ).toEqual(["All hearing types", "Bail"]);
  });

  it("selects every recording on the page at once", () => {
    renderTable();

    fireEvent.click(
      screen.getByRole("checkbox", { name: "Select all visible rows" })
    );

    expect(screen.getByText("4 selected")).toBeTruthy();
    fireEvent.click(
      screen.getByRole("checkbox", { name: "Select all visible rows" })
    );
    expect(screen.getByText("0 selected")).toBeTruthy();
  });

  it("acts only on the recordings chosen, then clears the choice", async () => {
    const onBulkMarkDone = vi.fn().mockResolvedValue(undefined);
    const onBulkDelete = vi.fn().mockResolvedValue(undefined);
    render(
      <MeetingsDataTable
        data={RECORDINGS}
        onOpenMeeting={vi.fn()}
        onRenameMeeting={vi.fn()}
        onDeleteMeeting={vi.fn()}
        onDownloadDocument={vi.fn()}
        onToggleDone={vi.fn()}
        onBulkDelete={onBulkDelete}
        onBulkMarkDone={onBulkMarkDone}
        isBulkDeleting={false}
        isBulkMarkingDone={false}
      />
    );
    const bulkButtons = () =>
      ["Mark as done", "Delete selected"].map(
        (name) =>
          screen.getByRole<HTMLButtonElement>("button", { name }).disabled
      );
    expect(bulkButtons()).toEqual([true, true]);

    fireEvent.click(
      screen.getByRole("checkbox", { name: "Select Synthetic appeal-hearing" })
    );
    expect(screen.getByText("1 selected")).toBeTruthy();
    expect(bulkButtons()).toEqual([false, false]);

    fireEvent.click(screen.getByRole("button", { name: "Mark as done" }));

    expect(onBulkMarkDone).toHaveBeenCalledExactlyOnceWith([RECORDINGS[1]]);
    await waitFor(() => expect(screen.getByText("0 selected")).toBeTruthy());
    expect(bulkButtons()).toEqual([true, true]);

    fireEvent.click(
      screen.getByRole("checkbox", { name: "Select Case management review" })
    );
    fireEvent.click(screen.getByRole("button", { name: "Delete selected" }));
    fireEvent.click(screen.getByRole("button", { name: "Delete" }));

    expect(onBulkDelete).toHaveBeenCalledExactlyOnceWith([RECORDINGS[2]]);
    await waitFor(() => expect(screen.getByText("0 selected")).toBeTruthy());
  });

  it("opens a recording from its title", () => {
    const onOpenMeeting = vi.fn();
    render(
      <MeetingsDataTable
        data={RECORDINGS}
        onOpenMeeting={onOpenMeeting}
        onRenameMeeting={vi.fn()}
        onDeleteMeeting={vi.fn()}
        onDownloadDocument={vi.fn()}
        onToggleDone={vi.fn()}
        onBulkDelete={vi.fn()}
        onBulkMarkDone={vi.fn()}
        isBulkDeleting={false}
        isBulkMarkingDone={false}
      />
    );

    fireEvent.click(
      screen.getByRole("button", { name: "Case management review" })
    );

    expect(onOpenMeeting).toHaveBeenCalledExactlyOnceWith(RECORDINGS[2]);
  });
});
