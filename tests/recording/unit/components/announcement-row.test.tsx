import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { AnnouncementRow } from "@/components/recording/transcript/announcement-row";
import { announcements, WORDING } from "../announcement-fixtures";

// DIAAT-458: a run of automated announcements as one line of the transcript.

const toggle = () => screen.getByRole("button", { expanded: false });
const open = async () => {
  await userEvent.click(toggle());
  return within(screen.getByRole("list", { name: "Each time it was heard" }));
};

describe("a run of announcements, closed", () => {
  it("is one line saying what it is, how many times and for how long, with the wording once", () => {
    render(<AnnouncementRow segments={[announcements("run", 12, 40)]} />);

    const row = toggle();
    expect(row.textContent).toBe(
      `Automated announcement· 40 times“${WORDING}”`
    );
    expect(row.getAttribute("aria-label")).toBe(
      `Automated announcement, 40 times, for 9 minutes 48 seconds: “${WORDING}”`
    );
    expect(screen.getAllByText(WORDING, { exact: false })).toHaveLength(1);
    expect(screen.getByText("0:12")).toBeDefined();
    expect(screen.getByText("9m 48s")).toBeDefined();
    expect(screen.queryByRole("list")).toBeNull();
  });

  it("gives no count for an announcement heard once", () => {
    render(<AnnouncementRow segments={[announcements("one", 642, 1)]} />);

    expect(toggle().textContent).not.toContain("times");
  });

  it("counts a run that spans two sections as one", () => {
    render(
      <AnnouncementRow
        segments={[
          announcements("part-1", 5, 3, { speaker: "Part 1 · Speaker 4" }),
          announcements("part-2", 50, 2, { speaker: "Part 2 · Speaker 0" }),
        ]}
      />
    );

    expect(toggle().textContent).toContain("5 times");
    expect(screen.queryByText(/Speaker/)).toBeNull();
  });

  it("plays from its start when its time is clicked", async () => {
    const onSeek = vi.fn();
    render(
      <AnnouncementRow
        segments={[announcements("run", 12, 3)]}
        onSeek={onSeek}
      />
    );

    await userEvent.click(
      screen.getByRole("button", { name: "Play from 0:12" })
    );

    expect(onSeek).toHaveBeenCalledWith(12);
  });

  it("starts at the earliest of its sections, which need not be its first", async () => {
    const onSeek = vi.fn();
    render(
      <AnnouncementRow
        segments={[
          announcements("later", 30, 1),
          announcements("earlier", 20, 1),
        ]}
        onSeek={onSeek}
      />
    );

    await userEvent.click(
      screen.getByRole("button", { name: "Play from 0:20" })
    );

    expect(onSeek).toHaveBeenCalledWith(20);
    expect(screen.getByText("13s")).toBeDefined();
    expect(toggle().getAttribute("aria-label")).toContain("for 13 seconds");
  });

  it("is named with only the start of a long passage marked by hand, though it shows all of it", () => {
    const words = Array.from({ length: 40 }, (_, i) => `word${i + 1}`);
    const passage = words.join(" ");
    render(
      <AnnouncementRow
        segments={[
          announcements("by-hand", 5, 1, {
            text: passage,
            repeats: [
              { text: passage, startTime: 5, endTime: 8, known: false },
            ],
          }),
        ]}
      />
    );

    expect(toggle().getAttribute("aria-label")).toBe(
      `Marked as an announcement, for 3 seconds: “${words.slice(0, 12).join(" ")}…”`
    );
    expect(toggle().textContent).toContain(passage);
  });

  it("is highlighted while the audio is inside it", () => {
    const { rerender } = render(
      <AnnouncementRow segments={[announcements("run", 12, 3)]} />
    );
    const row = document.getElementById("run") as HTMLElement;
    expect(row.className).not.toContain("border-l-primary");

    rerender(
      <AnnouncementRow
        segments={[announcements("run", 12, 3)]}
        activeTime={30}
      />
    );

    expect(row.className).toContain("border-l-primary");
    // It keeps its own background, where its grey text has enough contrast.
    expect(row.className).toContain("bg-muted/40");
    expect(row.className).not.toContain("bg-primary");
  });
});

describe("a run of announcements, opened", () => {
  it("lists each time it was heard with its time, and closes again", async () => {
    render(<AnnouncementRow segments={[announcements("run", 12, 3)]} />);

    const list = await open();

    expect(
      list.getAllByRole("listitem").map((item) => item.textContent)
    ).toEqual([`0:12${WORDING}`, `0:27${WORDING}`, `0:42${WORDING}`]);
    const opened = screen.getByRole("button", { expanded: true });

    await userEvent.click(screen.getByRole("button", { name: "Hide" }));

    expect(screen.queryByRole("list")).toBeNull();
    expect(document.activeElement).toBe(opened);
  });

  it("says in so many words that it is a list, which Safari's VoiceOver needs once the markers are styled away", async () => {
    render(<AnnouncementRow segments={[announcements("run", 12, 3)]} />);

    await open();

    expect(
      screen.getByLabelText("Each time it was heard").getAttribute("role")
    ).toBe("list");
  });

  it("plays from a line when its time is clicked", async () => {
    const onSeek = vi.fn();
    render(
      <AnnouncementRow
        segments={[announcements("run", 12, 3)]}
        onSeek={onSeek}
      />
    );

    const list = await open();
    await userEvent.click(list.getByRole("button", { name: "Play from 0:27" }));

    expect(onSeek).toHaveBeenCalledWith(27);
  });

  it("marks the line the audio is on", async () => {
    render(
      <AnnouncementRow
        segments={[announcements("run", 12, 3)]}
        activeTime={30}
      />
    );

    const list = await open();

    expect(
      list
        .getAllByRole("listitem")
        .map((item) => item.getAttribute("aria-current"))
    ).toEqual([null, "true", null]);
  });

  it("offers nothing to mark where the transcript cannot be changed", async () => {
    render(<AnnouncementRow segments={[announcements("run", 12, 3)]} />);

    const list = await open();

    expect(list.queryByRole("button", { name: /Mark as speech/ })).toBeNull();
  });

  it("shows Mark as speech on every line, without the line having to be pointed at", async () => {
    render(
      <AnnouncementRow
        segments={[announcements("run", 12, 3)]}
        onMarkSpeech={vi.fn()}
      />
    );

    const list = await open();
    const buttons = list.getAllByRole("button", { name: /Mark as speech/ });

    expect(buttons).toHaveLength(3);
    for (const button of buttons) {
      expect(button.className).not.toMatch(/opacity-0|invisible|hidden/);
    }
  });

  it("marks one line as speech, naming its section and its place in it", async () => {
    const onMarkSpeech = vi.fn().mockResolvedValue(undefined);
    render(
      <AnnouncementRow
        segments={[announcements("one", 12, 2), announcements("two", 60, 2)]}
        onMarkSpeech={onMarkSpeech}
      />
    );

    const list = await open();
    await userEvent.click(
      list.getByRole("button", {
        name: "Mark as speech: the announcement at 1:15",
      })
    );

    expect(onMarkSpeech).toHaveBeenCalledTimes(1);
    expect(onMarkSpeech.mock.calls[0][0]).toMatchObject({
      segmentId: "two",
      phraseIndex: 1,
      startTime: 75,
    });
  });

  it("offers to mark the whole run as speech, beside Hide", async () => {
    const onMarkAllSpeech = vi.fn().mockResolvedValue(undefined);
    render(
      <AnnouncementRow
        segments={[announcements("one", 12, 2), announcements("two", 60, 1)]}
        onMarkSpeech={vi.fn()}
        onMarkAllSpeech={onMarkAllSpeech}
      />
    );

    await open();
    await userEvent.click(
      screen.getByRole("button", { name: "Mark all 3 as speech" })
    );

    expect(onMarkAllSpeech).toHaveBeenCalledTimes(1);
  });

  it("does not offer it for a single line, where marking the line is the same thing", async () => {
    render(
      <AnnouncementRow
        segments={[announcements("one", 642, 1)]}
        onMarkSpeech={vi.fn()}
        onMarkAllSpeech={vi.fn()}
      />
    );

    await open();

    expect(screen.queryByRole("button", { name: /Mark all/ })).toBeNull();
    expect(
      screen.getByRole("button", { name: /Mark as speech/ })
    ).toBeDefined();
  });

  it("marks a section heard once as a whole", async () => {
    const onMarkSpeech = vi.fn().mockResolvedValue(undefined);
    render(
      <AnnouncementRow
        segments={[announcements("one", 642, 1)]}
        onMarkSpeech={onMarkSpeech}
      />
    );

    const list = await open();
    await userEvent.click(list.getByRole("button", { name: /Mark as speech/ }));

    expect(onMarkSpeech.mock.calls[0][0]).toMatchObject({
      segmentId: "one",
      phraseIndex: undefined,
    });
  });

  it("stays usable when marking fails: the page reports it", async () => {
    const onMarkSpeech = vi.fn().mockRejectedValue(new Error("refused"));
    render(
      <AnnouncementRow
        segments={[announcements("run", 12, 2)]}
        onMarkSpeech={onMarkSpeech}
      />
    );

    const list = await open();
    const [first] = list.getAllByRole("button", { name: /Mark as speech/ });
    await userEvent.click(first);

    expect((first as HTMLButtonElement).disabled).toBe(false);
  });

  it("counts every time heard in Mark all, as the line itself does, when a section comes as one line", async () => {
    render(
      <AnnouncementRow
        segments={[
          announcements("with-lines", 5, 3),
          announcements("without", 50, 5, { repeats: undefined }),
        ]}
        onMarkSpeech={vi.fn()}
        onMarkAllSpeech={vi.fn()}
      />
    );

    expect(toggle().textContent).toContain("8 times");
    const list = await open();

    expect(list.getAllByRole("listitem")).toHaveLength(4);
    expect(
      screen.getByRole("button", { name: "Mark all 8 as speech" })
    ).toBeDefined();
  });

  describe("when a mark fails", () => {
    // A browser takes focus off a control as it is disabled. jsdom does not,
    // and will not blur a disabled control either: go by way of another one.
    const dropFocus = () => {
      const elsewhere = screen.getByRole("button", { name: "Hide" });
      elsewhere.focus();
      elsewhere.blur();
    };
    const failing = () => {
      let fail: (reason: Error) => void = () => undefined;
      const send = vi.fn(
        () =>
          new Promise<void>((_, reject) => {
            fail = reject;
          })
      );
      return { send, fail: () => fail(new Error("refused")) };
    };

    it("gives focus back to the control that was pressed", async () => {
      const { send, fail } = failing();
      render(
        <AnnouncementRow
          segments={[announcements("run", 12, 2)]}
          onMarkSpeech={send}
          onMarkAllSpeech={send}
        />
      );
      const list = await open();

      for (const control of [
        list.getAllByRole("button", { name: /^Mark as speech/ })[1],
        screen.getByRole("button", { name: "Mark all 2 as speech" }),
      ]) {
        await userEvent.click(control);
        dropFocus();
        expect(document.activeElement).toBe(document.body);

        fail();

        await waitFor(() => expect(document.activeElement).toBe(control));
        expect((control as HTMLButtonElement).disabled).toBe(false);
      }
    });

    it("leaves focus where the person has moved it meanwhile", async () => {
      const { send, fail } = failing();
      render(
        <AnnouncementRow
          segments={[announcements("run", 12, 2)]}
          onMarkSpeech={send}
        />
      );
      const list = await open();
      const [control] = list.getAllByRole("button", {
        name: /^Mark as speech/,
      });
      const hide = screen.getByRole("button", { name: "Hide" });

      await userEvent.click(control);
      hide.focus();
      fail();

      await waitFor(() =>
        expect((control as HTMLButtonElement).disabled).toBe(false)
      );
      expect(document.activeElement).toBe(hide);
    });
  });

  it("offers no mark while one is being saved elsewhere on the page", async () => {
    const onMarkSpeech = vi.fn();
    render(
      <AnnouncementRow
        segments={[announcements("run", 12, 2)]}
        onMarkSpeech={onMarkSpeech}
        onMarkAllSpeech={vi.fn()}
        markPending
      />
    );

    await open();
    const marks = screen.getAllByRole("button", {
      name: /^Mark (as|all)/,
    }) as HTMLButtonElement[];

    expect(marks).toHaveLength(3);
    expect(marks.every((button) => button.disabled)).toBe(true);
    await userEvent.click(marks[0]);
    expect(onMarkSpeech).not.toHaveBeenCalled();
  });
});

describe("announcements marked by hand", () => {
  const garbled = "Waiting for the conference toast to join.";
  const byHand = (id: string, startTime: number) =>
    announcements(id, startTime, 1, {
      text: garbled,
      repeats: [
        { text: garbled, startTime, endTime: startTime + 3, known: false },
      ],
    });

  it("says so, and quotes its own words, when all of it was marked by hand", () => {
    render(<AnnouncementRow segments={[byHand("hand", 30)]} />);

    expect(toggle().textContent).toContain("Marked as an announcement");
    expect(toggle().textContent).toContain(`“${garbled}”`);
    expect(toggle().textContent).not.toContain("Automated announcement");
  });

  it("says how many were marked by hand in a run, and which", async () => {
    render(
      <AnnouncementRow
        segments={[
          announcements("before", 0, 2),
          byHand("hand", 30),
          announcements("after", 45, 1),
        ]}
      />
    );

    expect(toggle().textContent).toBe(
      `Automated announcement· 4 times· 1 marked by hand“${WORDING}”`
    );
    expect(toggle().getAttribute("aria-label")).toBe(
      `Automated announcement, 4 times, 1 marked by hand, for 48 seconds: “${WORDING}”`
    );

    const list = await open();

    expect(list.getAllByRole("listitem")[2].textContent).toBe(
      `0:30${garbled}Marked by hand`
    );
  });
});
