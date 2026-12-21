import { render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DictationOnly } from "@/components/flags/dictation-only";
import { type ApiResponse, apiClient } from "@/lib/api-client";
import { parseRuntimeFlags, resolveDictationEnabled } from "@/lib/flags/runtime-flags";
import {
  RuntimeFlagsProvider,
  useDictationEnabled,
  useFeedbackReports,
  useHearingAssistant,
  useMultiDayHearings,
  useRecordingLimitSeconds,
  useTranscriptAnnouncements,
} from "@/providers/runtime-flags";
import { ME } from "../access-helpers";

// DIAAT-392: the UI reads the dictation flag at runtime (GET /api/flags). The
// deploy-time NEXT_PUBLIC_DICTATION_ENABLED is the default until it loads, and
// whenever it cannot be read.

vi.mock("@/lib/api-client", () => ({ apiClient: { request: vi.fn() } }));
let access: { me: unknown } = { me: ME.judge };
vi.mock("@/providers/access", () => ({ useAccess: () => access }));

const request = vi.mocked(apiClient.request);
const ENV = "NEXT_PUBLIC_DICTATION_ENABLED";

function Probe() {
  return <p>{useDictationEnabled() ? "dictation on" : "dictation off"}</p>;
}
const mount = () =>
  render(
    <RuntimeFlagsProvider>
      <Probe />
      <DictationOnly>
        <a href="/record">Dictation</a>
      </DictationOnly>
    </RuntimeFlagsProvider>
  );

beforeEach(() => {
  access = { me: ME.judge };
  request.mockReset();
});
afterEach(() => vi.unstubAllEnvs());

describe("parseRuntimeFlags", () => {
  it("accepts the promised shape and nothing else", () => {
    expect(parseRuntimeFlags({ dictation_enabled: false })).toEqual({ dictation_enabled: false });
    for (const bad of [null, undefined, {}, { dictation_enabled: "true" }, { dictation_enabled: 1 }, "x", []]) {
      expect(parseRuntimeFlags(bad)).toBeNull();
    }
  });

  it("resolves to the flag if read, else the deploy default", () => {
    expect(resolveDictationEnabled({ dictation_enabled: false }, true)).toBe(false);
    expect(resolveDictationEnabled({ dictation_enabled: true }, false)).toBe(true);
    expect(resolveDictationEnabled(null, false)).toBe(false);
    expect(resolveDictationEnabled(undefined, true)).toBe(true);
  });
});

describe("the dictation flag in the UI", () => {
  it("hides dictation when the flag is off, though the deploy value says on", async () => {
    vi.stubEnv(ENV, "true");
    request.mockResolvedValue({ data: { dictation_enabled: false } });
    mount();

    // On the deploy value until the flag has loaded.
    expect(screen.getByText("dictation on")).toBeTruthy();
    expect(await screen.findByText("dictation off")).toBeTruthy();
    expect(screen.queryByRole("link", { name: "Dictation" })).toBeNull();
    expect(request).toHaveBeenCalledWith("/flags", expect.anything());
  });

  it("shows dictation when the flag is on, though the deploy value says off", async () => {
    vi.stubEnv(ENV, "false");
    request.mockResolvedValue({ data: { dictation_enabled: true } });
    mount();

    expect(screen.getByText("dictation off")).toBeTruthy();
    expect(await screen.findByText("dictation on")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Dictation" })).toBeTruthy();
  });

  describe("fails to the deploy-time value when the flag cannot be read", () => {
    it.each([
      ["a refusal", { error: "Forbidden", status: 403 }],
      ["the API being down", { error: "HTTP error! status: 503", status: 503 }],
      ["a body that is not the flags", { data: { dictation_enabled: "yes" } }],
      ["no body", { data: undefined }],
    ])("after %s", async (_, answer) => {
      for (const [env, shown] of [
        ["false", "dictation off"],
        ["true", "dictation on"],
      ]) {
        vi.stubEnv(ENV, env);
        request.mockReset();
        request.mockResolvedValue(answer);
        const { unmount } = mount();
        await waitFor(() => expect(request).toHaveBeenCalled());
        expect(screen.getByText(shown)).toBeTruthy();
        expect(screen.queryByRole("link", { name: "Dictation" }) !== null).toBe(env === "true");
        unmount();
      }
    });

    it("keeps what it last knew when a later read fails", async () => {
      vi.stubEnv(ENV, "true");
      request.mockResolvedValueOnce({ data: { dictation_enabled: false } });
      mount();
      expect(await screen.findByText("dictation off")).toBeTruthy();

      request.mockResolvedValue({ error: "down", status: 503 });
      document.dispatchEvent(new Event("visibilitychange"));
      await waitFor(() => expect(request).toHaveBeenCalledTimes(2));
      expect(screen.getByText("dictation off")).toBeTruthy();
    });
  });

  it("reads the flag again when the tab comes back into view, so a change reaches an open tab", async () => {
    vi.stubEnv(ENV, "true");
    request.mockResolvedValueOnce({ data: { dictation_enabled: true } });
    mount();
    expect(await screen.findByText("dictation on")).toBeTruthy();

    request.mockResolvedValueOnce({ data: { dictation_enabled: false } });
    document.dispatchEvent(new Event("visibilitychange"));
    expect(await screen.findByText("dictation off")).toBeTruthy();
  });

  it("ignores a read that was superseded: a late first answer cannot put back a value an administrator just changed", async () => {
    vi.stubEnv(ENV, "true");
    let answerFirst!: (value: unknown) => void;
    request.mockReturnValueOnce(new Promise((resolve) => (answerFirst = resolve)) as never); // the first read: slow
    mount();
    await waitFor(() => expect(request).toHaveBeenCalledTimes(1));

    // The administrator switches dictation off; the reload after the save answers first.
    request.mockResolvedValueOnce({ data: { dictation_enabled: false } });
    document.dispatchEvent(new Event("visibilitychange"));
    expect(await screen.findByText("dictation off")).toBeTruthy();

    // Then the slow first read finishes, with the old value.
    answerFirst({ data: { dictation_enabled: true } });
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(screen.getByText("dictation off")).toBeTruthy();
  });

  it("does not ask before it knows who the user is", async () => {
    access = { me: null };
    mount();
    await new Promise((resolve) => setTimeout(resolve, 20));
    expect(request).not.toHaveBeenCalled();
  });

  it("uses the deploy-time value where there is no provider at all", () => {
    vi.stubEnv(ENV, "false");
    render(<Probe />);
    expect(screen.getByText("dictation off")).toBeTruthy();
  });
});

describe("a dictation route refused with 403 dictation_disabled", () => {
  const original = window.fetch;
  afterEach(() => {
    window.fetch = original;
  });

  it("makes the tab read the flag again, once, so dictation is hidden at once", async () => {
    vi.stubEnv(ENV, "true");
    request.mockResolvedValueOnce({ data: { dictation_enabled: true } });
    window.fetch = vi.fn(
      async () =>
        new Response(JSON.stringify({ detail: { code: "dictation_disabled", message: "Dictation is switched off." } }), {
          status: 403,
        })
    ) as typeof fetch;
    mount();
    expect(await screen.findByText("dictation on")).toBeTruthy();

    request.mockResolvedValue({ data: { dictation_enabled: false } });
    await fetch("/api/transcriptions-metadata");
    await fetch("/api/transcriptions-metadata");

    expect(await screen.findByText("dictation off")).toBeTruthy();
    expect(request).toHaveBeenCalledTimes(2); // the first read, and one more however many calls were refused
  });
});

// DIAAT-428: whether a hearing can have recordings of several days added,
// deleted one at a time and redated. Off unless the API says it is on.
describe("the multi_day_hearings flag", () => {
  function MultiDayProbe() {
    return <p>{useMultiDayHearings() ? "multi-day on" : "multi-day off"}</p>;
  }

  it("is read when the API sends it, and false when it does not or sends something else", () => {
    expect(
      parseRuntimeFlags({ dictation_enabled: true, multi_day_hearings: true })
    ).toEqual({ dictation_enabled: true, multi_day_hearings: true });
    for (const value of [undefined, "true", 1, null]) {
      expect(
        parseRuntimeFlags({ dictation_enabled: true, multi_day_hearings: value })
          ?.multi_day_hearings
      ).toBeUndefined();
    }
  });

  it("is off until the flags load, then follows them", async () => {
    request.mockResolvedValue({
      data: { dictation_enabled: true, multi_day_hearings: true },
    });
    render(
      <RuntimeFlagsProvider>
        <MultiDayProbe />
      </RuntimeFlagsProvider>
    );
    expect(screen.getByText("multi-day off")).toBeTruthy();
    expect(await screen.findByText("multi-day on")).toBeTruthy();
  });

  it("is off where there is no provider", () => {
    render(<MultiDayProbe />);
    expect(screen.getByText("multi-day off")).toBeTruthy();
  });
});

// DIAAT-458: whether a transcript section can be marked as an automated
// announcement. Off unless the API says it is on.
describe("the transcript_announcements flag", () => {
  function AnnouncementsProbe() {
    return (
      <p>
        {useTranscriptAnnouncements() ? "announcements on" : "announcements off"}
      </p>
    );
  }

  it("is read when the API sends it, and false when it does not or sends something else", () => {
    expect(
      parseRuntimeFlags({
        dictation_enabled: true,
        transcript_announcements: true,
      })
    ).toEqual({ dictation_enabled: true, transcript_announcements: true });
    for (const value of [undefined, "true", 1, null]) {
      expect(
        parseRuntimeFlags({
          dictation_enabled: true,
          transcript_announcements: value,
        })?.transcript_announcements
      ).toBeUndefined();
    }
  });

  it("is off until the flags load, then follows them", async () => {
    request.mockResolvedValue({
      data: { dictation_enabled: true, transcript_announcements: true },
    });
    render(
      <RuntimeFlagsProvider>
        <AnnouncementsProbe />
      </RuntimeFlagsProvider>
    );
    expect(screen.getByText("announcements off")).toBeTruthy();
    expect(await screen.findByText("announcements on")).toBeTruthy();
  });

  it("is off where there is no provider", () => {
    render(<AnnouncementsProbe />);
    expect(screen.getByText("announcements off")).toBeTruthy();
  });
});

// DIAAT-460: the recording page refuses a recording for its length only by a
// limit the API has said.
describe("the recording limit to refuse by", () => {
  function LimitProbe() {
    const limit = useRecordingLimitSeconds();
    return <p>{limit === null ? "limit unknown" : `limit ${limit}`}</p>;
  }

  it("is unknown until the flags are read, then the API's", async () => {
    let flags: (value: ApiResponse<unknown>) => void = () => undefined;
    request.mockReturnValue(
      new Promise<ApiResponse<unknown>>((resolve) => {
        flags = resolve;
      })
    );
    render(
      <RuntimeFlagsProvider>
        <LimitProbe />
      </RuntimeFlagsProvider>
    );
    expect(screen.getByText("limit unknown")).toBeTruthy();

    flags({ data: { dictation_enabled: true, max_recording_seconds: 28_800 } });

    expect(await screen.findByText("limit 28800")).toBeTruthy();
  });

  it("stays unknown when the flags cannot be read", async () => {
    request.mockResolvedValue({ error: "Backend unavailable", status: 502 });
    render(
      <RuntimeFlagsProvider>
        <LimitProbe />
      </RuntimeFlagsProvider>
    );

    await waitFor(() => expect(request).toHaveBeenCalled());
    expect(screen.getByText("limit unknown")).toBeTruthy();
  });

  it("is 4 hours where there is no provider", () => {
    render(<LimitProbe />);

    expect(screen.getByText("limit 14400")).toBeTruthy();
  });
});

// DIAAT-461: whether a report of a problem, or feedback, can be sent from
// inside BenchNotes. Off unless the API says it is on.
describe("the feedback_reports flag", () => {
  function FeedbackProbe() {
    return <p>{useFeedbackReports() ? "reports on" : "reports off"}</p>;
  }

  it("is read when the API sends it, and false when it does not or sends something else", () => {
    expect(
      parseRuntimeFlags({ dictation_enabled: true, feedback_reports: true })
    ).toEqual({ dictation_enabled: true, feedback_reports: true });
    for (const value of [undefined, "true", 1, null]) {
      expect(
        parseRuntimeFlags({ dictation_enabled: true, feedback_reports: value })
          ?.feedback_reports
      ).toBeUndefined();
    }
  });

  it("is off until the flags load, then follows them", async () => {
    request.mockResolvedValue({
      data: { dictation_enabled: true, feedback_reports: true },
    });
    render(
      <RuntimeFlagsProvider>
        <FeedbackProbe />
      </RuntimeFlagsProvider>
    );
    expect(screen.getByText("reports off")).toBeTruthy();
    expect(await screen.findByText("reports on")).toBeTruthy();
  });

  it("is off where there is no provider", () => {
    render(<FeedbackProbe />);
    expect(screen.getByText("reports off")).toBeTruthy();
  });

  it("is read again when a report is refused because it was switched off", async () => {
    const original = window.fetch;
    request.mockResolvedValueOnce({
      data: { dictation_enabled: true, feedback_reports: true },
    });
    window.fetch = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            detail: { code: "feedback_reports_disabled", message: "Off." },
          }),
          { status: 403 }
        )
    ) as typeof fetch;
    try {
      render(
        <RuntimeFlagsProvider>
          <FeedbackProbe />
        </RuntimeFlagsProvider>
      );
      expect(await screen.findByText("reports on")).toBeTruthy();

      request.mockResolvedValue({ data: { dictation_enabled: true } });
      await fetch("/api/feedback", { method: "POST" });

      expect(await screen.findByText("reports off")).toBeTruthy();
    } finally {
      window.fetch = original;
    }
  });
});

describe("the hearing_assistant flag (DIAAT-531)", () => {
  function AskProbe() {
    return <p>{useHearingAssistant() ? "ask on" : "ask off"}</p>;
  }

  it("is read when the API sends it, and false when it does not or sends something else", () => {
    expect(
      parseRuntimeFlags({ dictation_enabled: true, hearing_assistant: true })
    ).toEqual({ dictation_enabled: true, hearing_assistant: true });
    for (const value of [undefined, "true", 1, null]) {
      expect(
        parseRuntimeFlags({ dictation_enabled: true, hearing_assistant: value })
          ?.hearing_assistant
      ).toBeUndefined();
    }
  });

  it("is off until the flags load, then follows them", async () => {
    request.mockResolvedValue({
      data: { dictation_enabled: true, hearing_assistant: true },
    });
    render(
      <RuntimeFlagsProvider>
        <AskProbe />
      </RuntimeFlagsProvider>
    );
    expect(screen.getByText("ask off")).toBeTruthy();
    expect(await screen.findByText("ask on")).toBeTruthy();
  });

  it("is off where there is no provider", () => {
    render(<AskProbe />);
    expect(screen.getByText("ask off")).toBeTruthy();
  });

  it("is read again when a question is refused because it was switched off", async () => {
    const original = window.fetch;
    request.mockResolvedValueOnce({
      data: { dictation_enabled: true, hearing_assistant: true },
    });
    window.fetch = vi.fn(
      async () =>
        new Response(
          JSON.stringify({
            error: "Ask about this hearing is switched off.",
            code: "hearing_assistant_disabled",
          }),
          { status: 403 }
        )
    ) as typeof fetch;
    try {
      render(
        <RuntimeFlagsProvider>
          <AskProbe />
        </RuntimeFlagsProvider>
      );
      expect(await screen.findByText("ask on")).toBeTruthy();

      request.mockResolvedValue({ data: { dictation_enabled: true } });
      await fetch("/api/hearings/h1/ask", { method: "POST" });

      expect(await screen.findByText("ask off")).toBeTruthy();
    } finally {
      window.fetch = original;
    }
  });
});
