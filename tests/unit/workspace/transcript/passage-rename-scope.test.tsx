import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type {
  TranscriptionJob,
  TranscriptSegment,
} from "@/lib/recording/types";
import {
  hearingOf,
  oneDayHearing,
} from "../../../recording/unit/hearing-fixtures";
import { choosePassageItem, passageMenuItems } from "./passage-menu";
import { TranscriptTabInWorkspace as Tab } from "./render-tab";

// DIAAT-557 / DIAAT-428: speaker names are kept per day. The prototype says a rename applies "on
// every day"; the live API (`PATCH .../segments/<i>/speaker` with `applyToAll`) renames the
// passages of the day the passage is in, and nothing else. The dialog says so, with the number of
// passages it will rename, and the request goes to that day's own job (BD-workspace-7-3).

function seg(
  id: string,
  speaker: string,
  startTime: number,
  text = `Said at ${startTime}.`
): TranscriptSegment {
  return {
    id,
    speaker,
    speakerColor: "#334455",
    text,
    startTime,
    duration: 5,
  };
}

function job(
  id: string,
  segments: TranscriptSegment[],
  overrides: Partial<TranscriptionJob> = {}
): TranscriptionJob {
  return {
    id,
    caseReference: "PA/00001/2026",
    tribunal: "First-tier Tribunal",
    audioFileName: `${id}.mp3`,
    uploadedAt: "2026-11-10T09:00:00Z",
    status: "COMPLETED",
    segments,
    accuracy: {
      confidenceScore: 90,
      wordsTranscribed: 100,
      lowConfidenceCount: 0,
      confidenceThreshold: 85,
      hasCorrections: false,
      hasBaseline: false,
    },
    ...overrides,
  };
}

const DAY_1 = () =>
  job("day-1", [
    seg("d1-s1", "Judge", 1),
    seg("d1-s2", "Appellant", 10),
    seg("d1-s3", "Judge", 20),
  ]);
const DAY_2 = () =>
  job("day-2", [
    seg("d2-s1", "Judge", 1),
    seg("d2-s2", "Judge", 10),
    seg("d2-s3", "Judge", 20),
    seg("d2-s4", "Judge", 30),
  ]);

let fetchMock: ReturnType<typeof vi.fn>;
beforeEach(() => {
  fetchMock = vi.fn().mockResolvedValue({
    ok: true,
    status: 200,
    json: () => Promise.resolve({}),
  });
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  vi.unstubAllGlobals();
});

const rowOf = (id: string) => document.getElementById(id) as HTMLElement;
const openRename = async (id: string, speaker: string) => {
  await userEvent.click(
    within(rowOf(id)).getByRole("button", { name: `Rename speaker ${speaker}` })
  );
  return screen.findByRole("dialog", { name: "Rename speaker" });
};

describe("Rename speaker, per day", () => {
  it("says 'on this day' and counts that day's passages for a hearing of several days", async () => {
    render(<Tab initialHearing={hearingOf([DAY_1(), DAY_2()])} />);

    const day1 = await openRename("d1-s1", "Judge");
    expect(
      within(day1).getByRole("radio", {
        name: "Every passage by this speaker on this day (2)",
      })
    ).toBeDefined();
    await userEvent.click(within(day1).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    const day2 = await openRename("d2-s1", "Judge");
    expect(
      within(day2).getByRole("radio", {
        name: "Every passage by this speaker on this day (4)",
      })
    ).toBeDefined();
    expect(day2.textContent).not.toMatch(/every day|all days|hearing/i);
  });

  it("says 'in this recording' when the hearing has one day", async () => {
    render(<Tab initialHearing={oneDayHearing(DAY_1())} />);
    const dialog = await openRename("d1-s2", "Appellant");
    expect(
      within(dialog).getByRole("radio", {
        name: "Every passage by this speaker in this recording (1)",
      })
    ).toBeDefined();
  });

  it("renames every passage of that day, through that day's own job, and never asks for another day", async () => {
    render(<Tab initialHearing={hearingOf([DAY_1(), DAY_2()])} />);
    const dialog = await openRename("d2-s2", "Judge");
    await userEvent.click(
      within(dialog).getByRole("radio", {
        name: "Every passage by this speaker on this day (4)",
      })
    );
    const input = within(dialog).getByLabelText("Name");
    await userEvent.clear(input);
    await userEvent.type(input, "Judge Smith");
    await userEvent.click(
      within(dialog).getByRole("button", { name: "Rename" })
    );

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("/api/jobs/day-2/segments/d2-s2/speaker");
    expect(init.method).toBe("PATCH");
    expect(JSON.parse(init.body)).toEqual({
      speaker: "Judge Smith",
      applyToAll: true,
    });
  });

  it("renames just the passage when that is chosen", async () => {
    render(<Tab initialHearing={hearingOf([DAY_1(), DAY_2()])} />);
    const dialog = await openRename("d1-s1", "Judge");
    await userEvent.click(
      within(dialog).getByRole("radio", { name: "Just this passage" })
    );
    const input = within(dialog).getByLabelText("Name");
    await userEvent.clear(input);
    await userEvent.type(input, "Counsel");
    await userEvent.click(
      within(dialog).getByRole("button", { name: "Rename" })
    );

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("/api/jobs/day-1/segments/d1-s1/speaker");
    expect(JSON.parse(init.body)).toEqual({
      speaker: "Counsel",
      applyToAll: false,
    });
  });
});

describe("the passage menu in the tab", () => {
  it("gives the first passage of a day no Combine above and the last no Combine below", async () => {
    render(<Tab initialHearing={oneDayHearing(DAY_1())} />);
    const user = userEvent.setup();
    expect(await passageMenuItems(user, rowOf("d1-s1"))).toEqual([
      "Edit section",
      "Combine with section below",
    ]);
    expect(await passageMenuItems(user, rowOf("d1-s3"))).toEqual([
      "Edit section",
      "Combine with section above",
    ]);
  });

  it("edits through the day's own job with Ctrl+Enter", async () => {
    render(<Tab initialHearing={hearingOf([DAY_1(), DAY_2()])} />);
    const user = userEvent.setup();
    await choosePassageItem(user, rowOf("d2-s3"), "Edit section");
    const box = within(rowOf("d2-s3")).getByRole("textbox", {
      name: "Judge · editing",
    });
    await user.clear(box);
    await user.type(box, "Corrected.");
    await user.keyboard("{Control>}{Enter}{/Control}");

    await waitFor(() => expect(fetchMock).toHaveBeenCalledTimes(1));
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("/api/jobs/day-2/segments/d2-s3");
    expect(init.method).toBe("PATCH");
    expect(JSON.parse(init.body)).toEqual({ correctedText: "Corrected." });
  });

  it("returns focus to the passage menu button when Escape cancels an edit", async () => {
    render(<Tab initialHearing={oneDayHearing(DAY_1())} />);
    const user = userEvent.setup();
    await choosePassageItem(user, rowOf("d1-s1"), "Edit section");
    await user.keyboard("{Escape}");
    await waitFor(() =>
      expect(within(rowOf("d1-s1")).queryByRole("textbox")).toBeNull()
    );
    expect(document.activeElement).toBe(
      within(rowOf("d1-s1")).getByRole("button", {
        name: /^More for passage at /,
      })
    );
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
