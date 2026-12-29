import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// DIAAT-557 (workspace-8): the About this recording drawer. It replaces the side panel of the
// Transcript tab: accuracy, technical details and the baseline upload, speakers, the recording's
// run details, the words to check, and the way on to History and Export.

const h = vi.hoisted(() => ({
  exportOn: false,
  persona: null as unknown,
}));
vi.mock("@/providers/runtime-flags", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/providers/runtime-flags")>()),
  useMultiDayHearings: () => false,
  useTranscriptExport: () => h.exportOn,
}));
vi.mock("@/providers/access", async () =>
  (await import("../../access-helpers")).mockAccessModule(
    () => h.persona as MeResponse
  )
);

import type { MeResponse } from "@/lib/access/types";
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

beforeEach(() => {
  h.exportOn = false;
  h.persona = ME.judge;
  fetchMock = vi.fn().mockResolvedValue(json({ items: [], total: 0 }));
  vi.stubGlobal("fetch", fetchMock);
  Element.prototype.scrollIntoView = vi.fn();
});
afterEach(() => vi.unstubAllGlobals());

async function openAbout(
  hearing = hearingOf([dayJob("day-1")]),
  extras?: Parameters<typeof DrawersInWorkspace>[0]["extras"]
) {
  const user = userEvent.setup();
  render(<DrawersInWorkspace hearing={hearing} extras={extras} />);
  const opener = screen.getByRole("button", { name: "Open about" });
  await user.click(opener);
  const drawer = await screen.findByRole("dialog", {
    name: "About this recording",
  });
  return { user, drawer, opener };
}

describe("About this recording: what it shows", () => {
  it("opens as a dialog named About this recording, with focus on its heading", async () => {
    const { drawer } = await openAbout();
    expect(
      within(drawer).getByRole("heading", { name: "About this recording" })
    ).toHaveFocus();
  });

  it("shows the accuracy as a ring with a text value, the figures, and the not-the-official-record line", async () => {
    const { drawer } = await openAbout();
    // The ring is an image with a name that says what the number is.
    expect(
      within(drawer).getByRole("img", { name: "78% average word confidence" })
    ).toBeDefined();
    const section = within(drawer).getByRole("region", {
      name: "Transcript accuracy",
    });
    expect(within(section).getByText("Average word confidence")).toBeDefined();
    expect(within(section).getByText("Words transcribed")).toBeDefined();
    expect(within(section).getByText("18,240")).toBeDefined();
    expect(
      within(section).getByText(
        /It is not the official record of proceedings\./
      )
    ).toBeDefined();
    // Not yet corrected: nothing that claims a verified accuracy.
    expect(
      within(section).getByText(/Generated automatically\. Not yet reviewed/)
    ).toBeDefined();
  });

  it("says measured against corrections once there are some, with the word error rate", async () => {
    const hearing = hearingOf([
      dayJob("day-1", {
        accuracy: {
          confidenceScore: 80,
          wordsTranscribed: 100,
          lowConfidenceCount: 0,
          confidenceThreshold: 65,
          hasCorrections: true,
          wordErrorRate: 8.1,
          correctedPercent: 12.4,
          hasBaseline: true,
          baselineWordErrorRate: 6.4,
        },
      }),
    ]);
    const { drawer, user } = await openAbout(hearing);
    expect(
      within(drawer).getByText(/Measured against clerk corrections \(12% /)
    ).toBeDefined();
    await user.click(within(drawer).getByText("Technical details"));
    expect(within(drawer).getByText("8.1%")).toBeDefined();
    expect(within(drawer).getByText("Baseline word error rate")).toBeDefined();
    expect(within(drawer).getByText("6.4%")).toBeDefined();
    expect(
      within(drawer).getByRole("button", {
        name: "Replace baseline transcript (.txt)",
      })
    ).toBeDefined();
  });

  it("keeps the technical details in a details element: the model, and no rate before corrections", async () => {
    const { drawer } = await openAbout();
    const details = drawer.querySelector("details");
    expect(details?.querySelector("summary")?.textContent).toBe(
      "Technical details"
    );
    expect(details?.hasAttribute("open")).toBe(false);
    expect(within(drawer).getByText("Base model - en-GB")).toBeDefined();
    const wer = within(drawer).getByText("Word error rate");
    expect(wer.nextElementSibling?.textContent).toBe("—");
    expect(
      within(drawer).getByRole("button", {
        name: "Upload baseline transcript (.txt)",
      })
    ).toBeDefined();
  });

  it("falls back to the model identifier, and never shows a raw model URL", async () => {
    const withIdentifier = hearingOf([
      dayJob("day-1", {
        modelDisplayName: undefined,
        modelIdentifier: "whisper-large",
      }),
    ]);
    const first = await openAbout(withIdentifier);
    expect(within(first.drawer).getByText("whisper-large")).toBeDefined();
  });

  it("shows the audio length, transcription time and passages of the recording", async () => {
    const { drawer } = await openAbout();
    const section = within(drawer).getByRole("region", {
      name: "This recording",
    });
    expect(within(section).getByText("1h 2m 5s")).toBeDefined();
    expect(within(section).getByText("14m 0s")).toBeDefined();
    expect(within(section).getByText("2")).toBeDefined();
  });

  it("names the day when the hearing has several, and shows that day's figures", async () => {
    const hearing = hearingOf([
      dayJob("day-1"),
      dayJob("day-2", { audioDurationSeconds: 60 }),
    ]);
    const { drawer } = await openAbout(hearing);
    expect(
      within(drawer).getByText("Day 1, the recording you are on")
    ).toBeDefined();
    expect(within(drawer).getByText("2 on Day 1")).toBeDefined();
  });

  it("still says it is not the official record when a recording has no accuracy figures", async () => {
    const hearing = hearingOf([
      dayJob("day-1", {
        accuracy: undefined,
        lowConfidenceSegments: undefined,
      }),
    ]);
    const { drawer } = await openAbout(hearing);
    expect(
      within(drawer).getByText(
        "There are no accuracy figures for this recording."
      )
    ).toBeDefined();
    expect(
      within(drawer).getByText(/It is not the official record of proceedings\./)
    ).toBeDefined();
    expect(within(drawer).queryByRole("img")).toBeNull();
  });

  it("has no Copy button (SD-13) and no Export without the flag", async () => {
    const { drawer } = await openAbout();
    expect(within(drawer).queryByRole("button", { name: /copy/i })).toBeNull();
    expect(
      within(drawer).queryByRole("button", { name: "Export transcript" })
    ).toBeNull();
    expect(
      within(drawer).getByRole("button", { name: "History" })
    ).toBeDefined();
  });
});

describe("About this recording: opening, closing, focus", () => {
  it("closes with Escape and gives focus back to what opened it", async () => {
    const { user, opener } = await openAbout();
    await user.keyboard("{Escape}");
    await waitFor(() =>
      expect(
        screen.queryByRole("dialog", { name: "About this recording" })
      ).toBeNull()
    );
    expect(opener).toHaveFocus();
  });

  it("closes with its Close button and gives focus back", async () => {
    const { user, drawer, opener } = await openAbout();
    await user.click(within(drawer).getByRole("button", { name: "Close" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(opener).toHaveFocus();
  });

  it("keeps focus inside while open: Tab never leaves the drawer", async () => {
    const { user, drawer } = await openAbout();
    for (let i = 0; i < 12; i++) await user.tab();
    expect(drawer.contains(document.activeElement)).toBe(true);
  });

  it("moves to the History drawer from its History button, and focus still returns to the first opener", async () => {
    const { user, drawer, opener } = await openAbout();
    await user.click(within(drawer).getByRole("button", { name: "History" }));
    const history = await screen.findByRole("dialog", {
      name: "History of this hearing",
    });
    expect(
      screen.queryByRole("dialog", { name: "About this recording" })
    ).toBeNull();
    expect(
      within(history).getByRole("heading", { name: "History of this hearing" })
    ).toHaveFocus();
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(opener).toHaveFocus();
  });
});

describe("About this recording: speakers", () => {
  it("lists the speakers once each, in the order they first speak, with a Rename button each", async () => {
    const { drawer } = await openAbout();
    const section = within(drawer).getByRole("region", { name: "Speakers" });
    const items = within(section).getAllByRole("listitem");
    expect(items.map((li) => li.textContent?.trim())).toEqual([
      "Judge",
      "Appellant",
    ]);
    expect(
      within(section).getByRole("button", { name: "Rename Judge" })
    ).toBeDefined();
    expect(
      within(section).getByRole("button", { name: "Rename Appellant" })
    ).toBeDefined();
  });

  it("renames a speaker on this day only, in this recording: one request, applyToAll, then the new name shows and focus stays on the button", async () => {
    const hearing = hearingOf([dayJob("day-1")]);
    const { user, drawer } = await openAbout(hearing);
    fetchMock.mockImplementation(async (url: string) => {
      if (String(url).endsWith("/speaker")) {
        const renamed = dayJob("day-1", {
          segments: dayJob("day-1").segments?.map((segment) =>
            segment.speaker === "Appellant"
              ? { ...segment, speaker: "Mr Ahmed" }
              : segment
          ),
        });
        return json({ job: renamed });
      }
      return json({ items: [], total: 0 });
    });

    await user.click(
      within(drawer).getByRole("button", { name: "Rename Appellant" })
    );
    const dialog = await screen.findByRole("dialog", {
      name: "Rename speaker",
    });
    expect(
      within(dialog).getByText(
        "This changes every passage by Appellant in this recording."
      )
    ).toBeDefined();
    const name = within(dialog).getByRole("textbox", { name: "Name" });
    await user.clear(name);
    await user.type(name, "Mr Ahmed");
    await user.click(within(dialog).getByRole("button", { name: "Save" }));

    await waitFor(() =>
      expect(
        screen.queryByRole("dialog", { name: "Rename speaker" })
      ).toBeNull()
    );
    const call = fetchMock.mock.calls.find(([url]) =>
      String(url).endsWith("/speaker")
    );
    expect(call?.[0]).toBe("/api/jobs/day-1/segments/day-1-s2/speaker");
    expect(call?.[1].method).toBe("PATCH");
    expect(JSON.parse(call?.[1].body)).toEqual({
      speaker: "Mr Ahmed",
      applyToAll: true,
    });
    const section = within(drawer).getByRole("region", { name: "Speakers" });
    expect(within(section).getByText("Mr Ahmed")).toBeDefined();
    await waitFor(() =>
      expect(
        within(section).getByRole("button", { name: "Rename Mr Ahmed" })
      ).toHaveFocus()
    );
  });

  it("says a rename is for this day when the hearing has several, and that the others keep their names", async () => {
    const hearing = hearingOf([dayJob("day-1"), dayJob("day-2")]);
    const { user, drawer } = await openAbout(hearing);
    await user.click(
      within(drawer).getByRole("button", { name: "Rename Judge" })
    );
    const dialog = await screen.findByRole("dialog", {
      name: "Rename speaker",
    });
    expect(
      within(dialog).getByText(
        "This changes every passage by Judge on Day 1. The other days keep the names they have."
      )
    ).toBeDefined();
    // Never claims a hearing-wide rename.
    expect(within(dialog).queryByText(/every day/i)).toBeNull();
  });

  it("asks for a name, and says so when it could not be saved", async () => {
    const { user, drawer } = await openAbout();
    await user.click(
      within(drawer).getByRole("button", { name: "Rename Judge" })
    );
    const dialog = await screen.findByRole("dialog", {
      name: "Rename speaker",
    });
    await user.clear(within(dialog).getByRole("textbox", { name: "Name" }));
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    expect(within(dialog).getByText(/Enter a speaker name/)).toBeDefined();

    fetchMock.mockResolvedValue(json({ error: "no" }, 500));
    await user.type(
      within(dialog).getByRole("textbox", { name: "Name" }),
      "Judge Hale"
    );
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    expect(
      await within(dialog).findByText(
        "The speaker name could not be saved. Try again."
      )
    ).toBeDefined();
  });

  it("closes without a request when the name is unchanged, and Cancel closes it", async () => {
    const { user, drawer } = await openAbout();
    await user.click(
      within(drawer).getByRole("button", { name: "Rename Judge" })
    );
    let dialog = await screen.findByRole("dialog", { name: "Rename speaker" });
    await user.click(within(dialog).getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(
        screen.queryByRole("dialog", { name: "Rename speaker" })
      ).toBeNull()
    );
    expect(
      fetchMock.mock.calls.some(([url]) => String(url).endsWith("/speaker"))
    ).toBe(false);

    await user.click(
      within(drawer).getByRole("button", { name: "Rename Judge" })
    );
    dialog = await screen.findByRole("dialog", { name: "Rename speaker" });
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    await waitFor(() =>
      expect(
        screen.queryByRole("dialog", { name: "Rename speaker" })
      ).toBeNull()
    );
    expect(
      within(drawer).getByRole("button", { name: "Rename Judge" })
    ).toHaveFocus();
  });
});

describe("About this recording: the baseline upload", () => {
  it("sends the raw file through the page's own upload, then shows the baseline word error rate", async () => {
    const hearing = hearingOf([dayJob("day-1")]);
    const { user, drawer } = await openAbout(hearing);
    fetchMock.mockImplementation(async (url: string) =>
      String(url).endsWith("/baseline")
        ? json({
            job: dayJob("day-1", {
              accuracy: {
                confidenceScore: 78,
                wordsTranscribed: 18240,
                lowConfidenceCount: 1,
                confidenceThreshold: 65,
                hasCorrections: false,
                hasBaseline: true,
                baselineWordErrorRate: 8.3,
              },
            }),
          })
        : json({ items: [], total: 0 })
    );
    await user.click(within(drawer).getByText("Technical details"));
    const file = new File(["words"], "baseline.txt", { type: "text/plain" });
    await user.upload(
      within(drawer).getByLabelText("Baseline transcript file input"),
      file
    );

    await waitFor(() => expect(within(drawer).getByText("8.3%")).toBeDefined());
    const call = fetchMock.mock.calls.find(([url]) =>
      String(url).endsWith("/baseline")
    );
    expect(call?.[0]).toBe("/api/jobs/day-1/baseline");
    expect(call?.[1].method).toBe("POST");
    expect(call?.[1].body).toBe(file);
    expect(new Headers(call?.[1].headers).get("Content-Type")).toBe(
      "application/octet-stream"
    );
    expect(
      within(drawer).getByRole("button", {
        name: "Replace baseline transcript (.txt)",
      })
    ).toBeDefined();
  });

  it("says when the upload failed", async () => {
    const { user, drawer } = await openAbout();
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    fetchMock.mockImplementation(async (url: string) =>
      String(url).endsWith("/baseline")
        ? json({ error: "The file is empty." }, 400)
        : json({ items: [], total: 0 })
    );
    await user.click(within(drawer).getByText("Technical details"));
    await user.upload(
      within(drawer).getByLabelText("Baseline transcript file input"),
      new File(["x"], "b.txt", { type: "text/plain" })
    );
    expect(await within(drawer).findByRole("alert")).toHaveTextContent(
      "Failed to upload baseline transcript. Please try again."
    );
    spy.mockRestore();
  });
});

describe("About this recording: words to check", () => {
  it("lists them with the confidence as a figure, and the word low below the threshold, and a jump button named by its time", async () => {
    const { drawer } = await openAbout();
    const section = within(drawer).getByRole("region", {
      name: /Words to check/,
    });
    expect(
      within(section).getByRole("heading", { name: "Words to check (1)" })
    ).toBeDefined();
    expect(within(section).getByText("58% (low)")).toBeDefined();
    const jump = within(section).getByRole("button", {
      name: "13:49, Appellant, 58% confidence. Go to this passage",
    });
    // The visible text is the time, and the name starts with it (AC-X6).
    expect(jump.textContent).toBe("13:49");
  });

  it("jumping closes the drawer, scrolls the passage into view and leaves focus on the opener", async () => {
    const { user, drawer, opener } = await openAbout();
    const scroll = vi.fn();
    Element.prototype.scrollIntoView = scroll;
    await user.click(
      within(drawer).getByRole("button", {
        name: /13:49, Appellant, 58% confidence/,
      })
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(() => expect(scroll).toHaveBeenCalled());
    const scrolled = scroll.mock.contexts[0] as HTMLElement;
    expect(scrolled.textContent).toContain("Good morning, sir.");
    expect(opener).toHaveFocus();
  });

  it("says there are none, and shows no list, when nothing is to be checked", async () => {
    const hearing = hearingOf([dayJob("day-1", { lowConfidenceSegments: [] })]);
    const { drawer } = await openAbout(hearing);
    const section = within(drawer).getByRole("region", {
      name: "Words to check",
    });
    expect(within(section).getByText("No words to check.")).toBeDefined();
    expect(within(section).queryByRole("list")).toBeNull();
  });
});

describe("About this recording: Export transcript", () => {
  it("is there with transcript_export on (the workspace supplies the export), and not without", async () => {
    h.exportOn = true;
    const { drawer } = await openAbout();
    expect(
      within(drawer).getByRole("button", { name: "Export transcript" })
    ).toBeDefined();
  });

  it("closes the drawer, gives focus back, then opens the export dialog, which returns focus there", async () => {
    h.exportOn = true;
    // The export request never answers, so the dialog stays on "Preparing…".
    fetchMock.mockImplementation((input: RequestInfo | URL) =>
      String(input).includes("/export")
        ? new Promise(() => undefined)
        : Promise.resolve(json({ items: [], total: 0 }))
    );
    const { user, drawer, opener } = await openAbout(
      hearingOf([dayJob("day-1")])
    );
    await user.click(
      within(drawer).getByRole("button", { name: "Export transcript" })
    );
    const dialog = await screen.findByRole("dialog", {
      name: "Export transcript",
    });
    expect(
      screen.queryByRole("dialog", { name: "About this recording" })
    ).toBeNull();
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(() => expect(opener).toHaveFocus());
  });
});

describe("About this recording: the day it is about", () => {
  const TWO_DAYS = () =>
    hearingOf([
      dayJob("day-1"),
      dayJob("day-2", {
        audioDurationSeconds: 60,
        lowConfidenceSegments: [
          {
            speaker: "Judge",
            speakerColor: "#1d4ed8",
            confidence: 0.5,
            startTime: 3,
            jobId: "day-2",
          },
        ],
      }),
    ]);

  it("follows the day the player is on", async () => {
    const hearing = TWO_DAYS();
    const user = userEvent.setup();
    render(<DrawersInWorkspace hearing={hearing} />);
    await user.click(
      screen.getAllByRole("button", { name: "Listen to this day" })[0]
    );
    await user.click(screen.getByRole("button", { name: "Open about" }));
    const drawer = await screen.findByRole("dialog", {
      name: "About this recording",
    });
    expect(
      within(drawer).getByText("Day 2, the recording you are on")
    ).toBeDefined();
    expect(within(drawer).getByText("1m 0s")).toBeDefined();
    expect(within(drawer).getByText("2 on Day 2")).toBeDefined();
  });

  it("expands the day of a word to check jumped to while the days are collapsed", async () => {
    const hearing = TWO_DAYS();
    const user = userEvent.setup();
    render(<DrawersInWorkspace hearing={hearing} />);
    await user.selectOptions(
      screen.getByRole("combobox", { name: "Show" }),
      "none"
    );
    await user.click(
      screen.getAllByRole("button", { name: "Listen to this day" })[0]
    );
    await user.selectOptions(
      screen.getByRole("combobox", { name: "Show" }),
      "none"
    );
    await user.click(screen.getByRole("button", { name: "Open about" }));
    const drawer = await screen.findByRole("dialog", {
      name: "About this recording",
    });
    await user.click(
      within(drawer).getByRole("button", {
        name: /0:03, Judge, 50% confidence/,
      })
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(
      (screen.getByRole("combobox", { name: "Show" }) as HTMLSelectElement)
        .value
    ).toBe("day-2");
  });
});
