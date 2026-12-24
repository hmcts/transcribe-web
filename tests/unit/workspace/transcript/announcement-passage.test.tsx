import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { AnnouncementPassage } from "@/components/workspace/transcript/announcement-passage";
import {
  announcements,
  WORDING,
} from "../../../recording/unit/announcement-fixtures";

// DIAAT-458 parity in the workspace's draw (workspace-9): one line for a run, "Show each time"
// opens each time it was heard, with "Play from <time>" and, when the page offers it, "Mark as
// speech" and "Mark all N as speech". The legacy row's own suite stays on the legacy row.

const toggle = () => screen.getByRole("button", { expanded: false });
const open = async () => {
  await userEvent.click(toggle());
  return within(screen.getByRole("list", { name: "Each time it was heard" }));
};

describe("a run of announcements in the workspace, closed", () => {
  it("is one line with what it is, how many times, that it is left out of the accuracy figures, and the wording once", () => {
    render(<AnnouncementPassage segments={[announcements("run", 12, 40)]} />);

    const row = document.getElementById("run") as HTMLElement;
    expect(row.textContent).toContain("Automated announcement");
    expect(row.textContent).toContain("heard 40 times");
    expect(row.textContent).toContain("left out of the accuracy figures");
    expect(screen.getAllByText(WORDING, { exact: false })).toHaveLength(1);
    expect(screen.queryByRole("list")).toBeNull();
  });

  it("does not say it was heard while waiting to start (not something the service knows, D39)", () => {
    render(<AnnouncementPassage segments={[announcements("run", 12, 4)]} />);

    expect(document.body.textContent).not.toMatch(/waiting to start/i);
  });

  it("gives no count for an announcement heard once", () => {
    render(<AnnouncementPassage segments={[announcements("one", 642, 1)]} />);

    expect(document.body.textContent).not.toContain("heard 1");
    expect(document.body.textContent).not.toMatch(/times/);
  });

  it("has a button that starts with what it shows, names the line and says what it controls", () => {
    render(<AnnouncementPassage segments={[announcements("run", 12, 40)]} />);

    const button = toggle();
    expect(button.textContent).toBe("Show each time");
    expect(button.getAttribute("aria-label")).toBe(
      `Show each time: Automated announcement, 40 times, for 9 minutes 48 seconds: “${WORDING}”`
    );
    expect(button.getAttribute("aria-controls")).not.toBeNull();
  });

  it("plays from its start when its time is clicked", async () => {
    const onSeek = vi.fn();
    render(
      <AnnouncementPassage
        segments={[announcements("run", 12, 3)]}
        onSeek={onSeek}
      />
    );

    await userEvent.click(
      screen.getByRole("button", { name: "Play from 0:12" })
    );

    expect(onSeek).toHaveBeenCalledWith(12);
  });

  it("counts a run that spans two sections as one", () => {
    render(
      <AnnouncementPassage
        segments={[
          announcements("part-1", 5, 3, { speaker: "Part 1 · Speaker 4" }),
          announcements("part-2", 50, 2, { speaker: "Part 2 · Speaker 0" }),
        ]}
      />
    );

    expect(document.body.textContent).toContain("heard 5 times");
    expect(screen.queryByText(/Speaker/)).toBeNull();
  });

  it("says a run marked by hand is that, and says how many times were", () => {
    const run = announcements("mixed", 5, 3);
    run.repeats = run.repeats?.map((line, index) =>
      index === 1 ? { ...line, known: false, text: "Please hold." } : line
    );
    render(<AnnouncementPassage segments={[run]} />);

    expect(document.body.textContent).toContain("1 marked by hand");
  });
});

describe("a run of announcements in the workspace, open", () => {
  it("lists each time with Play from <time> and no Mark as speech without the flag", async () => {
    const onSeek = vi.fn();
    render(
      <AnnouncementPassage
        segments={[announcements("run", 12, 3)]}
        onSeek={onSeek}
      />
    );

    const list = await open();
    const items = list.getAllByRole("listitem");
    expect(items).toHaveLength(3);
    expect(toggle).toThrow();
    const opened = screen.getByRole("button", { expanded: true });
    expect(opened.textContent).toBe("Hide each time");

    await userEvent.click(list.getByRole("button", { name: "Play from 0:27" }));
    expect(onSeek).toHaveBeenCalledWith(27);
    expect(screen.queryByRole("button", { name: /Mark as/ })).toBeNull();
  });

  it("closes with the same button, which keeps focus", async () => {
    render(<AnnouncementPassage segments={[announcements("run", 12, 3)]} />);
    await open();

    const button = screen.getByRole("button", { expanded: true });
    await userEvent.click(button);

    expect(screen.queryByRole("list")).toBeNull();
    expect(document.activeElement).toBe(button);
  });

  it("marks one time as speech and all of them, as the live row does", async () => {
    const onMarkSpeech = vi.fn().mockResolvedValue(undefined);
    const onMarkAllSpeech = vi.fn().mockResolvedValue(undefined);
    render(
      <AnnouncementPassage
        segments={[announcements("run", 12, 3)]}
        onMarkSpeech={onMarkSpeech}
        onMarkAllSpeech={onMarkAllSpeech}
      />
    );

    const list = await open();
    await userEvent.click(
      list.getByRole("button", {
        name: "Mark as speech: the announcement at 0:27",
      })
    );
    await waitFor(() =>
      expect(onMarkSpeech).toHaveBeenCalledWith(
        expect.objectContaining({ startTime: 27, segmentId: "run" })
      )
    );

    await userEvent.click(
      screen.getByRole("button", { name: "Mark all 3 as speech" })
    );
    await waitFor(() => expect(onMarkAllSpeech).toHaveBeenCalledTimes(1));
  });

  it("offers Mark all only for a run of more than one time", async () => {
    render(
      <AnnouncementPassage
        segments={[announcements("one", 12, 1)]}
        onMarkSpeech={vi.fn()}
        onMarkAllSpeech={vi.fn()}
      />
    );
    await open();

    expect(screen.queryByRole("button", { name: /Mark all/ })).toBeNull();
  });

  it("holds every mark while one is saving elsewhere", async () => {
    render(
      <AnnouncementPassage
        segments={[announcements("run", 12, 3)]}
        onMarkSpeech={vi.fn()}
        onMarkAllSpeech={vi.fn()}
        markPending
      />
    );
    await open();

    for (const button of screen.getAllByRole("button", { name: /Mark/ })) {
      expect(button.hasAttribute("disabled")).toBe(true);
    }
  });

  it("marks the time being played with aria-current and an edge, not tint alone", async () => {
    render(
      <AnnouncementPassage
        segments={[announcements("run", 12, 3)]}
        onSeek={vi.fn()}
        activeTime={28}
      />
    );

    const list = await open();
    const current = list
      .getAllByRole("listitem")
      .filter((item) => item.getAttribute("aria-current") === "true");
    expect(current).toHaveLength(1);
    expect(current[0].textContent).toContain("Play from 0:27");
    expect(current[0].className).toContain("border-l-primary");
    expect((document.getElementById("run") as HTMLElement).className).toContain(
      "border-l-primary"
    );
  });

  it("keeps the section's id so a jump from a search result or a history row finds it", () => {
    render(<AnnouncementPassage segments={[announcements("run-id", 5, 2)]} />);

    expect(document.getElementById("run-id")).not.toBeNull();
  });
});
