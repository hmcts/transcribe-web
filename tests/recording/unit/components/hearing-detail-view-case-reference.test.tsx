import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { HearingDetailView } from "@/components/recording/transcript/hearing-detail-view";
import type { TranscriptionJob } from "@/lib/recording/types";
import { hearingOf, oneDayHearing } from "../hearing-fixtures";

// DIAAT-459: a hearing's case reference is changed on its page, whether
// multi_day_hearings is on or off.

vi.mock("@/providers/runtime-flags", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/providers/runtime-flags")>()),
  useMultiDayHearings: () => false,
}));

vi.mock("@/lib/toast", () => ({
  toast: { success: vi.fn(), error: vi.fn() },
}));

function job(
  id: string,
  overrides: Partial<TranscriptionJob> = {}
): TranscriptionJob {
  return {
    id,
    caseReference: "PA/00001/2026",
    tribunal: "First-tier Tribunal",
    audioFileName: `${id}.mp3`,
    uploadedAt: "2026-11-10T09:00:00Z",
    status: "COMPLETED",
    segments: [
      {
        id: `${id}-s1`,
        speaker: "Judge",
        speakerColor: "#000000",
        text: `Said on ${id}.`,
        startTime: 3,
        duration: 5,
      },
    ],
    ...overrides,
  };
}

const renamed = (caseReference: string) => ({
  ok: true,
  status: 200,
  json: () => Promise.resolve({ hearing: { id: "day-1", caseReference } }),
});

let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  fetchMock = vi.fn().mockResolvedValue(renamed("PA/12345/2026"));
  vi.stubGlobal("fetch", fetchMock);
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

const title = () => screen.getByRole("heading", { level: 1 });
const opener = () =>
  screen.getByRole("button", { name: "Change case reference" });
const field = () => screen.getByLabelText("Case reference") as HTMLInputElement;
const patches = () =>
  fetchMock.mock.calls.filter(([, init]) => init?.method === "PATCH");

describe("changing a hearing's case reference", () => {
  it.each([
    ["a recording with a transcript", oneDayHearing(job("day-1"))],
    [
      "a recording still being transcribed",
      oneDayHearing(job("day-1", { status: "PROCESSING", segments: [] })),
    ],
    ["a hearing of several days", hearingOf([job("day-1"), job("day-2")])],
  ])("changes it on the page of %s, then gives the cursor back to the button", async (_label, hearing) => {
    const user = userEvent.setup();
    render(<HearingDetailView initialHearing={hearing} />);

    expect(title().textContent).toBe("PA/00001/2026");
    await user.click(opener());
    expect(document.activeElement).toBe(field());
    expect(field().value).toBe("PA/00001/2026");
    await user.clear(field());
    await user.type(field(), " PA/12345/2026 ");
    await user.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() => expect(title().textContent).toBe("PA/12345/2026"));
    const [[url, init]] = patches() as [
      [string, RequestInit & { body: string }],
    ];
    expect(url).toBe("/api/hearings/day-1/case-reference");
    expect(JSON.parse(init.body)).toEqual({ caseReference: "PA/12345/2026" });
    expect(document.activeElement).toBe(opener());
  });

  it("checks the reference before sending it", async () => {
    const user = userEvent.setup();
    render(<HearingDetailView initialHearing={oneDayHearing(job("day-1"))} />);

    await user.click(opener());
    await user.clear(field());
    await user.click(screen.getByRole("button", { name: "Save" }));

    const error = screen.getByRole("alert");
    expect(error.textContent).toBe("Enter a case reference");
    expect(field().getAttribute("aria-invalid")).toBe("true");
    expect(field().getAttribute("aria-describedby")).toBe(error.id);
    expect(document.activeElement).toBe(field());
    expect(patches()).toHaveLength(0);
  });

  it("puts the same message up again as a new alert, so that it is read out again", async () => {
    const user = userEvent.setup();
    render(<HearingDetailView initialHearing={oneDayHearing(job("day-1"))} />);

    await user.click(opener());
    await user.clear(field());
    await user.keyboard("{Enter}");
    const first = screen.getByRole("alert");
    await user.keyboard("{Enter}");

    const again = screen.getByRole("alert");
    expect(again.textContent).toBe("Enter a case reference");
    expect(again).not.toBe(first);
  });

  it.each([
    ["changed", renamed("PA/22222/2026")],
    [
      "not changed",
      {
        ok: false,
        status: 502,
        json: () =>
          Promise.resolve({
            error: "The case reference could not be changed. Try again.",
          }),
      },
    ],
  ])("leaves the cursor where the judge moved it while it was being %s", async (_label, answer) => {
    let answerNow: ((value: unknown) => void) | undefined;
    fetchMock.mockImplementation((_url: string, init?: RequestInit) =>
      init?.method === "PATCH"
        ? new Promise((resolve) => {
            answerNow = resolve;
          })
        : Promise.resolve({
            ok: true,
            status: 200,
            json: () => Promise.resolve({}),
          })
    );
    const user = userEvent.setup();
    render(<HearingDetailView initialHearing={oneDayHearing(job("day-1"))} />);

    await user.click(opener());
    await user.clear(field());
    await user.type(field(), "PA/22222/2026");
    await user.keyboard("{Enter}");
    const elsewhere = screen.getByRole("button", {
      name: /Modification history/,
    });
    await user.click(elsewhere);
    await act(async () => answerNow?.(answer));

    await waitFor(() =>
      expect(screen.queryByRole("button", { name: "Saving…" })).toBeNull()
    );
    expect(document.activeElement).toBe(elsewhere);
  });

  it("says why it was not changed, and keeps what was typed", async () => {
    fetchMock.mockResolvedValue({
      ok: false,
      status: 502,
      json: () =>
        Promise.resolve({
          error: "The case reference could not be changed. Try again.",
        }),
    });
    const user = userEvent.setup();
    render(<HearingDetailView initialHearing={oneDayHearing(job("day-1"))} />);

    await user.click(opener());
    await user.clear(field());
    await user.type(field(), "PA/12345/2026");
    await user.click(screen.getByRole("button", { name: "Save" }));

    expect((await screen.findByRole("alert")).textContent).toBe(
      "The case reference could not be changed. Try again."
    );
    expect(field().value).toBe("PA/12345/2026");
    await waitFor(() => expect(document.activeElement).toBe(field()));
    expect(title().textContent).toBe("PA/00001/2026");
  });

  it("puts nothing back and sends nothing on Cancel", async () => {
    const user = userEvent.setup();
    render(<HearingDetailView initialHearing={oneDayHearing(job("day-1"))} />);

    await user.click(opener());
    await user.type(field(), " more");
    await user.click(screen.getByRole("button", { name: "Cancel" }));

    expect(title().textContent).toBe("PA/00001/2026");
    expect(document.activeElement).toBe(opener());
    expect(patches()).toHaveLength(0);
    await user.click(opener());
    expect(field().value).toBe("PA/00001/2026");
  });

  it("has no Escape key on this page: Escape is the hearing workspace's (flag off keeps the old behaviour)", async () => {
    const user = userEvent.setup();
    render(<HearingDetailView initialHearing={oneDayHearing(job("day-1"))} />);

    await user.click(opener());
    await user.keyboard("{Escape}");

    expect(field()).toBeDefined();
    expect(document.activeElement).toBe(field());
  });

  it("keeps what is being typed, and the cursor in it, when the recording's transcript arrives", async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const user = userEvent.setup();
    render(
      <HearingDetailView
        initialHearing={oneDayHearing(
          job("day-1", { status: "PROCESSING", segments: undefined })
        )}
      />
    );
    await user.click(opener());
    await user.clear(field());
    await user.type(field(), "PA/99999/2026");
    fetchMock.mockResolvedValue({
      ok: true,
      status: 200,
      json: () => Promise.resolve({ job: job("day-1") }),
    });

    await act(async () => {
      await vi.advanceTimersByTimeAsync(5000);
    });

    expect(screen.getByText("Said on day-1.")).toBeDefined();
    expect(field().value).toBe("PA/99999/2026");
    expect(document.activeElement).toBe(field());
  });
});
