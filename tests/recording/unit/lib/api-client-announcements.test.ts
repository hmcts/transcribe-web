import { beforeEach, describe, expect, it, vi } from "vitest";
import { getJob, setSegmentKind } from "@/lib/recording/api-client";

// DIAAT-458: automated announcements in the transcript the API returns.

beforeEach(() => {
  vi.unstubAllGlobals();
});

function mockFetchOnce(body: unknown) {
  const fetchMock = vi.fn().mockResolvedValue({
    ok: true,
    status: 200,
    json: () => Promise.resolve(body),
    text: () => Promise.resolve(JSON.stringify(body)),
  });
  vi.stubGlobal("fetch", fetchMock);
  return fetchMock;
}

const WORDING = "Waiting for the conference host to join.";
const RUN_ID = "seg_00000000000000000000000000000000";

const BACKEND_JOB = {
  job_id: "11111111-1111-1111-1111-111111111111",
  status: "succeeded",
  created_at: "2026-07-01T09:00:00Z",
  updated_at: "2026-07-01T09:30:00Z",
  dialogue_entries: [
    {
      id: RUN_ID,
      speaker: "Speaker 0",
      text: `${WORDING} ${WORDING}`,
      start_time: 5,
      end_time: 23,
      kind: "announcement",
      repeat_count: 2,
      repeats: [
        { text: WORDING, start_time: 5, end_time: 8, known: true },
        { text: WORDING, start_time: 20, end_time: 23, known: false },
      ],
      words: null,
      alternatives: null,
    },
    {
      id: "seg_00000000000000000000000000000001",
      speaker: "Speaker 1",
      text: WORDING,
      start_time: 35,
      end_time: 38,
      kind: "speech",
      repeat_count: null,
      repeats: null,
    },
    {
      id: "seg_00000000000000000000000000000002",
      speaker: "Speaker 1",
      text: "Good morning.",
      start_time: 60,
      end_time: 62,
      kind: "something new",
    },
    {
      id: "seg_00000000000000000000000000000003",
      speaker: "Speaker 2",
      text: "Good morning, Judge.",
      start_time: 62,
      end_time: 64,
    },
  ],
};

describe("a transcript with announcements", () => {
  it("maps an announcement section, each time it was heard, and a section marked as speech", async () => {
    mockFetchOnce(BACKEND_JOB);

    const job = await getJob(BACKEND_JOB.job_id, null);
    const [run, marked, unknownKind, older] = job?.segments ?? [];

    expect(run).toMatchObject({
      kind: "announcement",
      repeatCount: 2,
      repeats: [
        { text: WORDING, startTime: 5, endTime: 8, known: true },
        { text: WORDING, startTime: 20, endTime: 23, known: false },
      ],
      words: undefined,
    });
    expect(marked).toMatchObject({ kind: "speech" });
    expect(marked.repeatCount).toBeUndefined();
    expect(marked.repeats).toBeUndefined();
    // A kind this app does not know, and an API from before kinds: speech.
    expect(unknownKind.kind).toBeUndefined();
    expect(older.kind).toBeUndefined();
  });
});

describe("setSegmentKind", () => {
  it("PATCHes the segment's kind with the phrase and maps the returned job", async () => {
    const fetchMock = mockFetchOnce(BACKEND_JOB);

    const job = await setSegmentKind(
      BACKEND_JOB.job_id,
      RUN_ID,
      "speech",
      1,
      null
    );

    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toContain(
      `/api/v1/jobs/${BACKEND_JOB.job_id}/segments/${RUN_ID}/kind`
    );
    expect(init.method).toBe("PATCH");
    expect(JSON.parse(init.body)).toEqual({ kind: "speech", phrase_index: 1 });
    expect(job.segments?.[0].kind).toBe("announcement");
  });

  it("sends no phrase when the whole section is marked", async () => {
    const fetchMock = mockFetchOnce(BACKEND_JOB);

    await setSegmentKind(
      BACKEND_JOB.job_id,
      RUN_ID,
      "announcement",
      undefined,
      null
    );

    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toEqual({
      kind: "announcement",
      phrase_index: null,
    });
  });

  it("keeps URL syntax in a job id inside its own part of the path", async () => {
    const fetchMock = mockFetchOnce(BACKEND_JOB);

    await setSegmentKind(
      "x/../../health?a=1#b",
      RUN_ID,
      "speech",
      undefined,
      null
    );

    expect(fetchMock.mock.calls[0][0]).toContain(
      `/api/v1/jobs/x%2F..%2F..%2Fhealth%3Fa%3D1%23b/segments/${RUN_ID}/kind`
    );
  });
});
