import { act, renderHook } from "@testing-library/react";
import {
  afterEach,
  beforeEach,
  describe,
  expect,
  it,
  type Mock,
  vi,
} from "vitest";
import {
  ACTION_FAILED,
  OUT_OF_DATE,
  patchJson,
  SECTION_GONE,
  useSegmentActions,
} from "@/components/workspace/transcript/hooks/use-segment-actions";
import { prepareForJurisdictionSwitch } from "@/lib/jurisdiction-switch";
import type { Hearing, TranscriptionJob } from "@/lib/recording/types";
import { hearingOf } from "../../../recording/unit/hearing-fixtures";

// DIAAT-557 (workspace-5): the hook the legacy page and the Transcript tab share for every change
// to a transcript's sections.

const job = (id: string): TranscriptionJob => ({
  id,
  caseReference: "PA/00001/2026",
  tribunal: "First-tier Tribunal",
  audioFileName: `${id}.mp3`,
  uploadedAt: "2026-11-10T09:00:00Z",
  status: "COMPLETED",
  segments: [
    {
      id: "s1",
      speaker: "Judge",
      speakerColor: "#000000",
      text: "One.",
      startTime: 5,
      duration: 5,
    },
    {
      id: "s2",
      speaker: "Judge",
      speakerColor: "#000000",
      text: "Two.",
      startTime: 10,
      duration: 5,
    },
  ],
});

const segmentsOf = () => job("day-1").segments ?? [];

let fetchMock: ReturnType<typeof vi.fn>;
let applyJob: Mock<(job: TranscriptionJob) => void>;
let hearingRef: { current: Hearing };

const reply = (status: number, body: unknown = { job: job("day-1") }) => ({
  ok: status >= 200 && status < 300,
  status,
  json: () => Promise.resolve(body),
});

function setup() {
  return renderHook(() => useSegmentActions({ applyJob, hearingRef }));
}

beforeEach(() => {
  fetchMock = vi.fn();
  vi.stubGlobal("fetch", fetchMock);
  applyJob = vi.fn();
  hearingRef = { current: hearingOf([job("day-1")]) };
});

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("segmentAction", () => {
  it("sends the change to its day's job and gives the answer to the page", async () => {
    fetchMock.mockResolvedValue(reply(200));
    const { result } = setup();

    await act(() =>
      result.current.segmentAction(
        "day-1",
        "s 1",
        "/words",
        patchJson({ correctedText: "x" })
      )
    );

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("/api/jobs/day-1/segments/s%201/words");
    expect(init.method).toBe("PATCH");
    expect(init.body).toBe('{"correctedText":"x"}');
    expect(applyJob).toHaveBeenCalledWith(job("day-1"));
    expect(result.current.actionError).toBeNull();
  });

  it("queues requests one at a time, so an older copy never overwrites a newer one", async () => {
    const first = Promise.withResolvers<ReturnType<typeof reply>>();
    fetchMock
      .mockImplementationOnce(() => first.promise)
      .mockResolvedValueOnce(
        reply(200, { job: { ...job("day-1"), id: "second" } })
      );
    const { result } = setup();

    let both: Promise<unknown>;
    act(() => {
      both = Promise.all([
        result.current.segmentAction("day-1", "s1", "/accept", {
          method: "POST",
        }),
        result.current.segmentAction("day-1", "s2", "/accept", {
          method: "POST",
        }),
      ]);
    });
    await act(async () => {
      await Promise.resolve();
    });
    // The second waits for the first.
    expect(fetchMock).toHaveBeenCalledTimes(1);
    expect(result.current.saving).toBe(true);

    first.resolve(reply(200));
    await act(() => both);

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(applyJob.mock.calls.map((call) => call[0].id)).toEqual([
      "day-1",
      "second",
    ]);
    expect(result.current.saving).toBe(false);
    // Each answer counts, for the History that reads its rows again.
    expect(result.current.changesAnswered).toBe(2);
  });

  it("goes on after a failed request", async () => {
    fetchMock
      .mockResolvedValueOnce(reply(500, {}))
      .mockResolvedValueOnce(reply(200));
    const { result } = setup();

    await act(async () => {
      await result.current
        .segmentAction("day-1", "s1", "/accept", { method: "POST" })
        .catch(() => undefined);
    });
    expect(result.current.actionError).toBe(ACTION_FAILED);

    await act(() =>
      result.current.segmentAction("day-1", "s2", "/accept", { method: "POST" })
    );
    expect(result.current.actionError).toBeNull();
    expect(applyJob).toHaveBeenCalledTimes(1);
  });

  it("says a changed section is gone on 409, and a day out of reach is out of date on 404", async () => {
    fetchMock.mockResolvedValue(reply(409, {}));
    const { result } = setup();
    await act(async () => {
      await result.current
        .segmentAction("day-1", "s1", "", { method: "PATCH" })
        .catch(() => undefined);
    });
    expect(result.current.actionError).toBe(SECTION_GONE);
    expect(SECTION_GONE).toContain(
      "Reload the page to see the latest transcript"
    );

    fetchMock.mockResolvedValue(reply(404, {}));
    await act(async () => {
      await result.current
        .segmentAction("day-1", "s1", "", { method: "PATCH" })
        .catch(() => undefined);
    });
    expect(result.current.actionError).toBe(OUT_OF_DATE);
  });

  it("treats the statuses a caller names as out of date too", async () => {
    fetchMock.mockResolvedValue(reply(422, {}));
    const { result } = setup();
    await act(async () => {
      await result.current
        .segmentAction("day-1", "s1", "/kind", { method: "PATCH" }, [403, 422])
        .catch(() => undefined);
    });
    expect(result.current.actionError).toBe(OUT_OF_DATE);
  });

  it("holds a jurisdiction switch until the request is done", async () => {
    const answer = Promise.withResolvers<ReturnType<typeof reply>>();
    fetchMock.mockImplementation(() => answer.promise);
    const { result } = setup();

    let done: Promise<unknown>;
    act(() => {
      done = result.current.segmentAction("day-1", "s1", "/accept", {
        method: "POST",
      });
    });

    await expect(prepareForJurisdictionSwitch()).rejects.toThrow("busy");
    answer.resolve(reply(200));
    await act(() => done);
    await expect(prepareForJurisdictionSwitch()).resolves.toBeUndefined();
  });
});

describe("combine", () => {
  it("holds the page while it is saved, and sends the section after", async () => {
    const answer = Promise.withResolvers<ReturnType<typeof reply>>();
    fetchMock.mockImplementation(() => answer.promise);
    const { result } = setup();

    let done: Promise<unknown>;
    act(() => {
      done = result.current.combine("day-1", "s1", "s2");
    });
    expect(result.current.holding).toBe(true);
    expect(result.current.saving).toBe(true);

    answer.resolve(reply(200));
    await act(() => done);

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("/api/jobs/day-1/segments/s1/merge-next");
    expect(init.body).toBe('{"nextSegmentId":"s2"}');
    expect(result.current.holding).toBe(false);
  });

  it("says out of date on 422 and does not throw", async () => {
    fetchMock.mockResolvedValue(reply(422, {}));
    const { result } = setup();
    await act(() => result.current.combine("day-1", "s1", "s2"));
    expect(result.current.actionError).toBe(OUT_OF_DATE);
    expect(result.current.holding).toBe(false);
  });
});

describe("marking announcements", () => {
  it("marks one as an announcement, says so, and holds the page meanwhile", async () => {
    const answer = Promise.withResolvers<ReturnType<typeof reply>>();
    fetchMock.mockImplementation(() => answer.promise);
    const { result } = setup();

    let done: Promise<unknown>;
    act(() => {
      done = result.current.markAnnouncement("day-1", segmentsOf()[1]);
    });
    expect(result.current.holding).toBe(true);
    answer.resolve(reply(200));
    await act(() => done);

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("/api/jobs/day-1/segments/s2/kind");
    expect(init.body).toBe('{"kind":"announcement"}');
    expect(result.current.actionStatus).toBe(
      "Marked as an announcement: the section at 0:10."
    );
    expect(result.current.holding).toBe(false);
  });

  it("marks a heard line as speech", async () => {
    fetchMock.mockResolvedValue(reply(200));
    const { result } = setup();
    await act(() =>
      result.current.markSpeech("day-1", {
        segmentId: "s1",
        phraseIndex: 2,
        startTime: 65,
      } as never)
    );
    expect(fetchMock.mock.calls[0][1].body).toBe(
      '{"kind":"speech","phraseIndex":2}'
    );
    expect(result.current.actionStatus).toBe(
      "Marked as speech: the announcement at 1:05."
    );
  });

  it("marks every section of a run in turn, and says how far it got when one is refused", async () => {
    fetchMock
      .mockResolvedValueOnce(reply(200))
      .mockResolvedValueOnce(reply(500, {}));
    const { result } = setup();
    const run = segmentsOf();

    await act(async () => {
      await result.current.markAllSpeech("day-1", run).catch(() => undefined);
    });

    expect(fetchMock).toHaveBeenCalledTimes(2);
    expect(result.current.actionError).toBe(
      "Only some of the announcements were marked as speech: the rest could not be saved. Try again."
    );
    expect(result.current.holding).toBe(false);
  });

  it("says the whole run was marked when every request is answered", async () => {
    fetchMock.mockResolvedValue(reply(200));
    const { result } = setup();
    await act(() => result.current.markAllSpeech("day-1", segmentsOf()));
    expect(result.current.actionStatus).toBe(
      "Marked as speech: the announcements from 0:05."
    );
  });
});
