import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { DaySeparator } from "@/components/workspace/transcript/day-actions";
import type { HearingDay } from "@/lib/recording/types";
import { chooseFromDayMenu, confirmDelete } from "./day-menu";

// DIAAT-557 (workspace-10): the day separator and its actions. The Transcript heading id is the
// place focus goes after a deletion, so one is mounted in these tests.

vi.mock("@/lib/toast", () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));

import { toast } from "@/lib/toast";

function dayOf(overrides: Partial<HearingDay> = {}): HearingDay {
  return {
    id: "day-2",
    hearingId: "day-1",
    caseReference: "PA/00001/2026",
    tribunal: "First-tier Tribunal",
    audioFileName: "day-2.mp3",
    uploadedAt: "2026-11-10T09:00:00Z",
    status: "COMPLETED",
    hearingDate: "2026-11-11",
    dayNumber: 2,
    ...overrides,
  };
}

function renderSeparator(
  props: Partial<React.ComponentProps<typeof DaySeparator>> = {}
) {
  const handlers = {
    onSelect: vi.fn(),
    onChangeDate: vi.fn().mockResolvedValue(undefined),
    onDelete: vi.fn().mockResolvedValue(undefined),
  };
  render(
    <>
      <h2 id="transcript-heading" tabIndex={-1}>
        Transcript
      </h2>
      <DaySeparator day={dayOf()} selected={false} {...handlers} {...props} />
    </>
  );
  return handlers;
}

beforeEach(() => {
  vi.clearAllMocks();
});

describe("the day separator", () => {
  it("says the day, date, file and status in an h3, with Listen to this day and an options menu", () => {
    renderSeparator();
    expect(
      screen.getByRole("heading", { level: 3, name: "Day 2, 11 November 2026" })
    ).toBeDefined();
    expect(screen.getByText("Day 2 · 11 November 2026")).toBeDefined();
    expect(screen.getByText("day-2.mp3")).toBeDefined();
    expect(screen.getByText("Draft")).toBeDefined();
    expect(
      screen.getByRole("button", { name: "Listen to this day" })
    ).toBeDefined();
    expect(
      screen.getByRole("button", { name: "Options for day 2" })
    ).toBeDefined();
  });

  it("says In the player, disabled, for the day the player is on", () => {
    renderSeparator({ selected: true });
    const button = screen.getByRole("button", { name: "In the player" });
    expect((button as HTMLButtonElement).disabled).toBe(true);
    expect(button.getAttribute("aria-pressed")).toBe("true");
  });

  it("calls a recording on a date shared with another a recording", () => {
    renderSeparator({
      day: dayOf({
        hearingDayNumber: 1,
        recordingNumber: 2,
        recordingsOnDay: 2,
      }),
    });
    expect(
      screen.getByRole("button", { name: "Listen to this recording" })
    ).toBeDefined();
    expect(
      screen.getByRole("button", { name: "Options for day 1, recording 2" })
    ).toBeDefined();
  });

  it("has no menu and no Listen button for a day with nothing to do or to hear", () => {
    renderSeparator({
      onSelect: undefined,
      onChangeDate: undefined,
      onDelete: undefined,
    });
    expect(screen.queryByRole("button")).toBeNull();
  });
});

describe("the options menu", () => {
  it("lists Change date, Listen to this day, a separator and Delete day N last", async () => {
    const user = userEvent.setup();
    renderSeparator();
    await user.click(screen.getByRole("button", { name: "Options for day 2" }));

    const items = screen.getAllByRole("menuitem").map((i) => i.textContent);
    expect(items).toEqual([
      "Change date…",
      "Listen to this day",
      "Delete day 2…",
    ]);
    expect(screen.getByRole("separator")).toBeDefined();
  });

  it("opens with Enter, moves with the arrows and closes with Escape, giving focus back", async () => {
    const user = userEvent.setup();
    renderSeparator();
    const trigger = screen.getByRole("button", { name: "Options for day 2" });
    trigger.focus();
    await user.keyboard("{Enter}");
    expect(await screen.findByRole("menu")).toBeDefined();
    await user.keyboard("{ArrowDown}");
    expect(document.activeElement?.textContent).toBe("Listen to this day");
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
    expect(document.activeElement).toBe(trigger);
  });

  it("offers only what the page allows: no Change date or Delete without multi_day_hearings", async () => {
    const user = userEvent.setup();
    renderSeparator({ onChangeDate: undefined, onDelete: undefined });
    await user.click(screen.getByRole("button", { name: "Options for day 2" }));
    expect(screen.getAllByRole("menuitem").map((i) => i.textContent)).toEqual([
      "Listen to this day",
    ]);
    expect(screen.queryByRole("separator")).toBeNull();
  });

  it("puts the player on the day from the menu", async () => {
    const user = userEvent.setup();
    const { onSelect } = renderSeparator();
    await chooseFromDayMenu(user, "day 2", "Listen to this day");
    expect(onSelect).toHaveBeenCalledTimes(1);
  });
});

describe("the day's status uses the redesigned words (S-2.2.2)", () => {
  it.each([
    ["PENDING", "Transcribing"],
    ["PROCESSING", "Transcribing"],
    ["COMPLETED", "Draft"],
    ["FAILED", "Needs attention"],
  ] as const)("%s shows %s, never an old word", (status, word) => {
    renderSeparator({ day: dayOf({ status }) });
    const badge = document.querySelector("[data-status]") as HTMLElement;
    expect(badge.textContent).toBe(`Status: ${word}`);
    const text = document.body.textContent ?? "";
    for (const old of ["Pending", "Processing", "Completed", "Failed"]) {
      expect(text).not.toContain(old);
    }
  });
});

describe("Change date", () => {
  it("asks in a dialog named for the day, with the date of the hearing, and saves it", async () => {
    const user = userEvent.setup();
    const { onChangeDate } = renderSeparator();
    await chooseFromDayMenu(user, "day 2", /^Change date/);

    const dialog = await screen.findByRole("dialog", {
      name: "Change the date of day 2",
    });
    const field = within(dialog).getByLabelText("Date of the hearing");
    expect((field as HTMLInputElement).value).toBe("2026-11-11");
    await user.clear(field);
    await user.type(field, "2026-11-20");
    await user.click(within(dialog).getByRole("button", { name: "Save" }));

    await waitFor(() =>
      expect(onChangeDate).toHaveBeenCalledWith("2026-11-20")
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(toast.success).toHaveBeenCalledWith(
      "Date changed. Days are ordered by date."
    );
  });

  it("does not send a date that is not one, and says so", async () => {
    const user = userEvent.setup();
    const { onChangeDate } = renderSeparator();
    await chooseFromDayMenu(user, "day 2", /^Change date/);
    const dialog = await screen.findByRole("dialog");
    await user.clear(within(dialog).getByLabelText("Date of the hearing"));
    await user.click(within(dialog).getByRole("button", { name: "Save" }));

    expect((await within(dialog).findByRole("alert")).textContent).toBe(
      "Enter the date of the hearing."
    );
    expect(onChangeDate).not.toHaveBeenCalled();
    expect(
      within(dialog)
        .getByLabelText("Date of the hearing")
        .getAttribute("aria-invalid")
    ).toBe("true");
  });

  it("keeps the dialog open and says why when the date cannot be changed", async () => {
    const user = userEvent.setup();
    renderSeparator({
      onChangeDate: vi.fn().mockRejectedValue(new Error("Not today.")),
    });
    await chooseFromDayMenu(user, "day 2", /^Change date/);
    const dialog = await screen.findByRole("dialog");
    await user.click(within(dialog).getByRole("button", { name: "Save" }));

    expect((await within(dialog).findByRole("alert")).textContent).toBe(
      "Not today."
    );
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("Cancel closes it without saving and focus goes back to the options button", async () => {
    const user = userEvent.setup();
    const { onChangeDate } = renderSeparator();
    await chooseFromDayMenu(user, "day 2", /^Change date/);
    const dialog = await screen.findByRole("dialog");
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(onChangeDate).not.toHaveBeenCalled();
    await waitFor(() =>
      expect(document.activeElement).toBe(
        screen.getByRole("button", { name: "Options for day 2" })
      )
    );
  });
});

describe("Delete day", () => {
  it("asks a named question, says what goes, and does nothing until it is confirmed", async () => {
    const user = userEvent.setup();
    const { onDelete } = renderSeparator();
    await chooseFromDayMenu(user, "day 2", /^Delete day 2/);

    const dialog = await screen.findByRole("alertdialog", {
      name: "Delete day 2?",
    });
    expect(dialog.textContent).toContain(
      "This will permanently delete the audio file and transcript of day 2 (“day-2.mp3”)."
    );
    expect(dialog.textContent).toContain("This cannot be undone.");
    expect(onDelete).not.toHaveBeenCalled();
    // Cancel is where focus starts: Enter does not delete by accident.
    expect(document.activeElement?.textContent).toBe("Cancel");
  });

  it("deletes on confirm and moves focus to the Transcript heading, as the day's buttons are gone", async () => {
    const user = userEvent.setup();
    const { onDelete } = renderSeparator();
    await chooseFromDayMenu(user, "day 2", /^Delete day 2/);
    await confirmDelete(user);

    await waitFor(() => expect(onDelete).toHaveBeenCalledTimes(1));
    await waitFor(() =>
      expect(document.activeElement).toBe(
        screen.getByRole("heading", { name: "Transcript" })
      )
    );
  });

  it("names a recording of a shared date as a recording", async () => {
    const user = userEvent.setup();
    renderSeparator({
      day: dayOf({
        hearingDayNumber: 1,
        recordingNumber: 2,
        recordingsOnDay: 2,
      }),
    });
    await chooseFromDayMenu(user, "day 1, recording 2", /^Delete recording 2/);
    const dialog = await screen.findByRole("alertdialog", {
      name: "Delete recording 2 of day 1?",
    });
    expect(
      within(dialog).getByRole("button", { name: "Delete recording" })
    ).toBeDefined();
  });

  it("stays open with the reason when the day cannot be deleted, and Cancel keeps it", async () => {
    const user = userEvent.setup();
    renderSeparator({
      onDelete: vi
        .fn()
        .mockRejectedValue(new Error("This recording cannot be deleted now.")),
    });
    await chooseFromDayMenu(user, "day 2", /^Delete day 2/);
    await confirmDelete(user);

    const dialog = await screen.findByRole("alertdialog");
    expect((await within(dialog).findByRole("alert")).textContent).toBe(
      "This recording cannot be deleted now."
    );
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(
      screen.getByRole("heading", { name: "Day 2, 11 November 2026" })
    ).toBeDefined();
  });
});
