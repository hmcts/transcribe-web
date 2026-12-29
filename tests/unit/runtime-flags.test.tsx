import { act, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { DictationOnly } from "@/components/flags/dictation-only";
import { useVersionState } from "@/hooks/use-template-versioning";
import { type ApiResponse, apiClient } from "@/lib/api-client";
import {
  parseRuntimeFlags,
  resolveDictationEnabled,
  resolveNamedFlag,
} from "@/lib/flags/runtime-flags";
import type { AdminTemplate } from "@/lib/templates-api";
import {
  PIN_HELD_MS,
  PIN_REDESIGN_MS,
  RuntimeFlagsProvider,
  useDictationEnabled,
  useFeedbackReports,
  useHearingAssistant,
  useMultiDayHearings,
  useRecordingLimitSeconds,
  useRedesignFlag,
  useRedesignManage,
  useRuntimeFlag,
  useRuntimeFlags,
  useTemplatesRedesign,
  useTemplateVersioning,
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
    expect(parseRuntimeFlags({ dictation_enabled: false })).toEqual({
      dictation_enabled: false,
      named: { dictation_enabled: false },
    });
    for (const bad of [
      null,
      undefined,
      {},
      { dictation_enabled: "true" },
      { dictation_enabled: 1 },
      "x",
      [],
    ]) {
      expect(parseRuntimeFlags(bad)).toBeNull();
    }
  });

  it("resolves to the flag if read, else the deploy default", () => {
    expect(resolveDictationEnabled({ dictation_enabled: false }, true)).toBe(
      false
    );
    expect(resolveDictationEnabled({ dictation_enabled: true }, false)).toBe(
      true
    );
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
        expect(screen.queryByRole("link", { name: "Dictation" }) !== null).toBe(
          env === "true"
        );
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
    request.mockReturnValueOnce(
      new Promise((resolve) => (answerFirst = resolve)) as never
    ); // the first read: slow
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
        new Response(
          JSON.stringify({
            detail: {
              code: "dictation_disabled",
              message: "Dictation is switched off.",
            },
          }),
          {
            status: 403,
          }
        )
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
    ).toMatchObject({ dictation_enabled: true, multi_day_hearings: true });
    for (const value of [undefined, "true", 1, null]) {
      expect(
        parseRuntimeFlags({
          dictation_enabled: true,
          multi_day_hearings: value,
        })?.multi_day_hearings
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
        {useTranscriptAnnouncements()
          ? "announcements on"
          : "announcements off"}
      </p>
    );
  }

  it("is read when the API sends it, and false when it does not or sends something else", () => {
    expect(
      parseRuntimeFlags({
        dictation_enabled: true,
        transcript_announcements: true,
      })
    ).toMatchObject({
      dictation_enabled: true,
      transcript_announcements: true,
    });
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
    ).toMatchObject({ dictation_enabled: true, feedback_reports: true });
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

// DIAAT-564: whether the redesigned Manage area is shown. Off unless the API says it is on, and
// no screen may decide by it until the flags have been read once.
describe("the redesign_manage flag", () => {
  function ManageProbe() {
    const { enabled, loaded } = useRedesignManage();
    return (
      <p>
        {`manage ${enabled ? "on" : "off"}, ${loaded ? "loaded" : "not loaded"}`}
      </p>
    );
  }
  const mountProbe = () =>
    render(
      <RuntimeFlagsProvider>
        <ManageProbe />
      </RuntimeFlagsProvider>
    );

  it("is read when the API sends it, and absent when it does not or sends something else", () => {
    expect(
      parseRuntimeFlags({ dictation_enabled: true, redesign_manage: true })
    ).toEqual({
      dictation_enabled: true,
      redesign_manage: true,
      named: { dictation_enabled: true, redesign_manage: true },
    });
    expect(
      parseRuntimeFlags({ dictation_enabled: true, redesign_manage: false })
    ).toEqual({
      dictation_enabled: true,
      redesign_manage: false,
      named: { dictation_enabled: true, redesign_manage: false },
    });
    for (const value of [undefined, "true", 1, null]) {
      expect(
        parseRuntimeFlags({ dictation_enabled: true, redesign_manage: value })
          ?.redesign_manage
      ).toBeUndefined();
    }
  });

  it("is not loaded, and off, until the flags have been read, then follows them", async () => {
    let flags: (value: ApiResponse<unknown>) => void = () => undefined;
    request.mockReturnValue(
      new Promise<ApiResponse<unknown>>((resolve) => {
        flags = resolve;
      })
    );
    mountProbe();
    expect(screen.getByText("manage off, not loaded")).toBeTruthy();

    flags({ data: { dictation_enabled: true, redesign_manage: true } });
    expect(await screen.findByText("manage on, loaded")).toBeTruthy();
  });

  it("is off, and loaded, when the API sends none (an API from before the flag)", async () => {
    request.mockResolvedValue({ data: { dictation_enabled: true } });
    mountProbe();
    expect(await screen.findByText("manage off, loaded")).toBeTruthy();
  });

  it("follows the NEXT_PUBLIC_REDESIGN build default where the API sends none, as useManageFlag does", async () => {
    vi.stubEnv("NEXT_PUBLIC_REDESIGN", "true");
    request.mockResolvedValue({ data: { dictation_enabled: true } });
    mountProbe();
    expect(await screen.findByText("manage on, loaded")).toBeTruthy();
  });

  it("uses the build default before the flags are read and where there is no provider, and the API's own value still wins", async () => {
    vi.stubEnv("NEXT_PUBLIC_REDESIGN", "true");
    const { unmount } = render(<ManageProbe />);
    expect(screen.getByText("manage on, not loaded")).toBeTruthy();
    unmount();

    request.mockResolvedValue({
      data: { dictation_enabled: true, redesign_manage: false },
    });
    mountProbe();
    expect(await screen.findByText("manage off, loaded")).toBeTruthy();
  });

  it("is off, and loaded, when the API says false", async () => {
    request.mockResolvedValue({
      data: { dictation_enabled: true, redesign_manage: false },
    });
    mountProbe();
    expect(await screen.findByText("manage off, loaded")).toBeTruthy();
  });

  it("stays not loaded when the first read fails", async () => {
    request.mockResolvedValue({ error: "Backend unavailable", status: 502 });
    mountProbe();
    await waitFor(() => expect(request).toHaveBeenCalled());
    expect(screen.getByText("manage off, not loaded")).toBeTruthy();
  });

  it("is off and not loaded where there is no provider, and nothing is read", () => {
    render(<ManageProbe />);
    expect(screen.getByText("manage off, not loaded")).toBeTruthy();
    expect(request).not.toHaveBeenCalled();
  });

  it("follows a change when the tab comes back into view (the same read as reload())", async () => {
    request.mockResolvedValueOnce({
      data: { dictation_enabled: true, redesign_manage: true },
    });
    mountProbe();
    expect(await screen.findByText("manage on, loaded")).toBeTruthy();

    request.mockResolvedValueOnce({
      data: { dictation_enabled: true, redesign_manage: false },
    });
    document.dispatchEvent(new Event("visibilitychange"));
    expect(await screen.findByText("manage off, loaded")).toBeTruthy();
  });

  it("keeps the last known value, and stays loaded, when a later read fails", async () => {
    request.mockResolvedValueOnce({
      data: { dictation_enabled: true, redesign_manage: true },
    });
    mountProbe();
    expect(await screen.findByText("manage on, loaded")).toBeTruthy();

    request.mockResolvedValue({ error: "down", status: 503 });
    document.dispatchEvent(new Event("visibilitychange"));
    await waitFor(() => expect(request).toHaveBeenCalledTimes(2));
    expect(screen.getByText("manage on, loaded")).toBeTruthy();
  });

  it("reload() reads it again, so a change made in Manage reaches the screen", async () => {
    let reload: () => Promise<void> = async () => undefined;
    function Reloader() {
      reload = useRuntimeFlags().reload;
      return <ManageProbe />;
    }
    request.mockResolvedValueOnce({
      data: { dictation_enabled: true, redesign_manage: false },
    });
    render(
      <RuntimeFlagsProvider>
        <Reloader />
      </RuntimeFlagsProvider>
    );
    expect(await screen.findByText("manage off, loaded")).toBeTruthy();

    request.mockResolvedValueOnce({
      data: { dictation_enabled: true, redesign_manage: true },
    });
    await act(async () => {
      await reload();
    });
    expect(screen.getByText("manage on, loaded")).toBeTruthy();
  });
});

// DIAAT-547 (D18): any per-surface flag is readable by name, with the deploy-time
// default NEXT_PUBLIC_<NAME> until the flags load and whenever they cannot be read.
describe("named flags", () => {
  function NamedProbe({ name }: { name: string }) {
    return <p>{`${name} ${useRedesignFlag(name) ? "on" : "off"}`}</p>;
  }
  const mountNamed = (name = "redesign_shell") =>
    render(
      <RuntimeFlagsProvider>
        <NamedProbe name={name} />
      </RuntimeFlagsProvider>
    );

  it("parses every boolean of the body into named, and ignores the rest", () => {
    expect(
      parseRuntimeFlags({
        dictation_enabled: true,
        redesign_shell: true,
        redesign_front_door: false,
        x: true,
        label: "true",
        count: 1,
        nothing: null,
      })?.named
    ).toEqual({
      dictation_enabled: true,
      redesign_shell: true,
      redesign_front_door: false,
      x: true,
    });
  });

  it("an unknown boolean changes nothing else", () => {
    const base = parseRuntimeFlags({ dictation_enabled: true });
    const withX = parseRuntimeFlags({ dictation_enabled: true, x: true });
    expect(withX?.named?.x).toBe(true);
    const { named: _a, ...restBase } = base ?? ({} as never);
    const { named: _b, ...restX } = withX ?? ({} as never);
    expect(restX).toEqual(restBase);
  });

  it("does not let a key named __proto__ change the prototype", () => {
    const body = JSON.parse('{"dictation_enabled": true, "__proto__": true}');
    const parsed = parseRuntimeFlags(body);
    expect(Object.getPrototypeOf(parsed?.named)).toBe(Object.prototype);
    expect(Object.keys(parsed?.named ?? {})).toContain("__proto__");
  });

  it("a body with no other boolean is valid", () => {
    expect(parseRuntimeFlags({ dictation_enabled: false })?.named).toEqual({
      dictation_enabled: false,
    });
  });

  it("resolveNamedFlag: the flag if read, else the deploy default", () => {
    vi.stubEnv("NEXT_PUBLIC_REDESIGN", "true");
    expect(
      resolveNamedFlag({ named: { redesign_shell: false } }, "redesign_shell")
    ).toBe(false);
    expect(resolveNamedFlag({ named: {} }, "redesign_shell")).toBe(true);
    expect(resolveNamedFlag(null, "redesign_shell")).toBe(true);
    expect(resolveNamedFlag(undefined, "decision_tab")).toBe(false);
  });

  describe("the NEXT_PUBLIC_REDESIGN fallback (DIAAT-547)", () => {
    const GROUP = [
      "redesign_shell",
      "redesign_front_door",
      "redesign_hearings",
      "redesign_today",
      "redesign_add_recording",
      "redesign_new_hearing",
      "redesign_manage",
      "hearing_workspace",
      "templates_redesign",
    ];

    it("off: a group flag the API does not send is off", () => {
      vi.stubEnv("NEXT_PUBLIC_REDESIGN", "false");
      for (const name of GROUP) {
        expect(resolveNamedFlag(null, name)).toBe(false);
        expect(resolveNamedFlag({ named: {} }, name)).toBe(false);
      }
    });

    it("on: a group flag the API does not send (or before it loads) is on, and nothing outside the group is", () => {
      vi.stubEnv("NEXT_PUBLIC_REDESIGN", "true");
      for (const name of GROUP) {
        expect(resolveNamedFlag(null, name)).toBe(true);
        expect(resolveNamedFlag(undefined, name)).toBe(true);
        expect(resolveNamedFlag({ named: {} }, name)).toBe(true);
      }
      for (const name of [
        "hearing_records",
        "union_roles",
        "hearing_draft_routes",
        "transcript_export",
        "decision_tab",
        "hearing_assistant",
        "template_versioning",
      ])
        expect(resolveNamedFlag({ named: {} }, name)).toBe(false);
    });

    it("on: what the API sends still wins, as for every deploy default", () => {
      vi.stubEnv("NEXT_PUBLIC_REDESIGN", "true");
      expect(
        resolveNamedFlag({ named: { redesign_shell: false } }, "redesign_shell")
      ).toBe(false);
      expect(
        resolveNamedFlag({ named: { redesign_shell: false } }, "redesign_today")
      ).toBe(true);
    });

    it("on: a hook reads the build default before the flags load and when they cannot be read", async () => {
      vi.stubEnv("NEXT_PUBLIC_REDESIGN", "true");
      request.mockResolvedValue({ error: "down", status: 503 });
      mountNamed("hearing_workspace");
      expect(screen.getByText("hearing_workspace on")).toBeTruthy();
      await waitFor(() => expect(request).toHaveBeenCalled());
      expect(screen.getByText("hearing_workspace on")).toBeTruthy();
    });

    it("on: a flag outside the group stays off in the same provider", async () => {
      vi.stubEnv("NEXT_PUBLIC_REDESIGN", "true");
      request.mockResolvedValue({ error: "down", status: 503 });
      mountNamed("decision_tab");
      await waitFor(() => expect(request).toHaveBeenCalled());
      expect(screen.getByText("decision_tab off")).toBeTruthy();
    });

    it("the API's answer, with the master on there, turns the group on through the parser", () => {
      const parsed = parseRuntimeFlags({
        dictation_enabled: true,
        redesign: true,
        redesign_shell: true,
        hearing_records: false,
      });
      expect(parsed?.named).toMatchObject({
        redesign: true,
        redesign_shell: true,
        hearing_records: false,
      });
    });
  });

  it("is off for every name when nothing is set anywhere", async () => {
    request.mockResolvedValue({ data: { dictation_enabled: true } });
    mountNamed("anything_at_all");
    expect(screen.getByText("anything_at_all off")).toBeTruthy();
    await waitFor(() => expect(request).toHaveBeenCalled());
    expect(await screen.findByText("anything_at_all off")).toBeTruthy();
  });

  it("is on after the flags load when the API says so, though the deploy default is off", async () => {
    request.mockResolvedValue({
      data: { dictation_enabled: true, redesign_shell: true },
    });
    mountNamed();
    expect(screen.getByText("redesign_shell off")).toBeTruthy();
    expect(await screen.findByText("redesign_shell on")).toBeTruthy();
  });

  it("is off when the API says false, though the deploy default is on", async () => {
    vi.stubEnv("NEXT_PUBLIC_REDESIGN", "true");
    request.mockResolvedValue({
      data: { dictation_enabled: true, redesign_shell: false },
    });
    mountNamed();
    expect(screen.getByText("redesign_shell on")).toBeTruthy();
    expect(await screen.findByText("redesign_shell off")).toBeTruthy();
  });

  it("falls back to the deploy default when the API does not send that flag", async () => {
    vi.stubEnv("NEXT_PUBLIC_REDESIGN", "true");
    request.mockResolvedValue({ data: { dictation_enabled: true } });
    mountNamed();
    await waitFor(() => expect(request).toHaveBeenCalled());
    expect(await screen.findByText("redesign_shell on")).toBeTruthy();
  });

  it("uses the deploy default when the first read fails", async () => {
    vi.stubEnv("NEXT_PUBLIC_REDESIGN", "true");
    request.mockResolvedValue({ error: "down", status: 503 });
    mountNamed();
    await waitFor(() => expect(request).toHaveBeenCalled());
    expect(screen.getByText("redesign_shell on")).toBeTruthy();
  });

  it("is on after reload(), and keeps the last known value when a later read fails", async () => {
    let reload: () => Promise<void> = async () => undefined;
    function Reloader() {
      reload = useRuntimeFlags().reload;
      return <NamedProbe name="redesign_shell" />;
    }
    request.mockResolvedValueOnce({
      data: { dictation_enabled: true, redesign_shell: false },
    });
    render(
      <RuntimeFlagsProvider>
        <Reloader />
      </RuntimeFlagsProvider>
    );
    await waitFor(() => expect(request).toHaveBeenCalledTimes(1));
    expect(await screen.findByText("redesign_shell off")).toBeTruthy();

    request.mockResolvedValueOnce({
      data: { dictation_enabled: true, redesign_shell: true },
    });
    await act(async () => {
      await reload();
    });
    expect(screen.getByText("redesign_shell on")).toBeTruthy();

    request.mockResolvedValue({ error: "down", status: 503 });
    await act(async () => {
      await reload();
    });
    expect(screen.getByText("redesign_shell on")).toBeTruthy();
  });

  it("reads nothing and returns the deploy default where there is no provider", () => {
    function Bare() {
      return <p>{useRuntimeFlag("redesign_front_door") ? "on" : "off"}</p>;
    }
    const { unmount } = render(<Bare />);
    expect(screen.getByText("off")).toBeTruthy();
    expect(request).not.toHaveBeenCalled();
    unmount();

    vi.stubEnv("NEXT_PUBLIC_REDESIGN", "true");
    render(<Bare />);
    expect(screen.getByText("on")).toBeTruthy();
  });

  // DIAAT-547: the surface flags the API publishes (domain/feature_flags.py) are read by
  // the web app under the same names, with the NEXT_PUBLIC_<NAME> deploy default.
  it.each([
    "redesign_today",
    "redesign_hearings",
  ])("%s reads the value the API published", async (name) => {
    request.mockResolvedValue({
      data: { dictation_enabled: true, [name]: true },
    });
    mountNamed(name);
    expect(screen.getByText(`${name} off`)).toBeTruthy();
    expect(await screen.findByText(`${name} on`)).toBeTruthy();
  });

  it.each([
    ["redesign_today", "NEXT_PUBLIC_REDESIGN"],
    ["redesign_hearings", "NEXT_PUBLIC_REDESIGN"],
  ])("%s: the API's false wins over a deploy default of true", async (name, env) => {
    vi.stubEnv(env, "true");
    request.mockResolvedValue({
      data: { dictation_enabled: true, [name]: false },
    });
    mountNamed(name);
    expect(screen.getByText(`${name} on`)).toBeTruthy();
    expect(await screen.findByText(`${name} off`)).toBeTruthy();
  });

  it("useRedesignFlag is the same hook as useRuntimeFlag", () => {
    expect(useRedesignFlag).toBe(useRuntimeFlag);
  });
});

// DIAAT-563 (D18, D32): templates_redesign and template_versioning. Off unless the API says on; an
// older API sends neither, a newer one sends more keys than this reads.
describe("the templates_redesign and template_versioning flags", () => {
  function TemplateProbe() {
    const flags = useRuntimeFlags();
    return (
      <>
        <p>{useTemplatesRedesign() ? "redesign on" : "redesign off"}</p>
        <p>{useTemplateVersioning() ? "versioning on" : "versioning off"}</p>
        <p>{flags.flagsRead ? "read" : "not read"}</p>
      </>
    );
  }
  const mountProbe = () =>
    render(
      <RuntimeFlagsProvider>
        <TemplateProbe />
      </RuntimeFlagsProvider>
    );

  it("is read when the API sends them, and absent when it does not or sends something else", () => {
    expect(
      parseRuntimeFlags({
        dictation_enabled: true,
        templates_redesign: true,
        template_versioning: false,
      })
    ).toMatchObject({
      templates_redesign: true,
      template_versioning: false,
      named: { templates_redesign: true, template_versioning: false },
    });
    const older = parseRuntimeFlags({ dictation_enabled: true });
    expect(older).not.toHaveProperty("templates_redesign");
    expect(older).not.toHaveProperty("template_versioning");
    for (const value of [undefined, "true", 1, null]) {
      const parsed = parseRuntimeFlags({
        dictation_enabled: true,
        templates_redesign: value,
        template_versioning: value,
      });
      expect(parsed?.templates_redesign).toBeUndefined();
      expect(parsed?.template_versioning).toBeUndefined();
    }
  });

  it("an API with other keys than this knows still parses (a newer API, an older web)", () => {
    expect(
      parseRuntimeFlags({
        dictation_enabled: true,
        templates_redesign: true,
        a_flag_from_the_future: true,
        a_setting_from_the_future: { nested: 1 },
      })
    ).toMatchObject({ dictation_enabled: true, templates_redesign: true });
  });

  it("are off until the flags are read, then follow them", async () => {
    request.mockResolvedValue({
      data: {
        dictation_enabled: true,
        templates_redesign: true,
        template_versioning: true,
      },
    });
    mountProbe();
    expect(screen.getByText("redesign off")).toBeTruthy();
    expect(screen.getByText("versioning off")).toBeTruthy();
    expect(screen.getByText("not read")).toBeTruthy();
    expect(await screen.findByText("redesign on")).toBeTruthy();
    expect(screen.getByText("versioning on")).toBeTruthy();
    expect(screen.getByText("read")).toBeTruthy();
  });

  it("are off, and the flags are read, when the API sends neither (an API from before them)", async () => {
    request.mockResolvedValue({ data: { dictation_enabled: true } });
    mountProbe();
    expect(await screen.findByText("read")).toBeTruthy();
    expect(screen.getByText("redesign off")).toBeTruthy();
    expect(screen.getByText("versioning off")).toBeTruthy();
  });

  it("versioning on with templates_redesign off is off here too (it has no effect without it)", async () => {
    request.mockResolvedValue({
      data: {
        dictation_enabled: true,
        templates_redesign: false,
        template_versioning: true,
      },
    });
    mountProbe();
    expect(await screen.findByText("read")).toBeTruthy();
    expect(screen.getByText("redesign off")).toBeTruthy();
    expect(screen.getByText("versioning off")).toBeTruthy();
  });

  it("redesign on with versioning off leaves versioning off", async () => {
    request.mockResolvedValue({
      data: { dictation_enabled: true, templates_redesign: true },
    });
    mountProbe();
    expect(await screen.findByText("redesign on")).toBeTruthy();
    expect(screen.getByText("versioning off")).toBeTruthy();
  });

  it("are off where there is no provider, and when the first read fails", async () => {
    const { unmount } = render(<TemplateProbe />);
    expect(screen.getByText("redesign off")).toBeTruthy();
    expect(screen.getByText("versioning off")).toBeTruthy();
    unmount();
    request.mockResolvedValue({ error: "down" } as ApiResponse<unknown>);
    mountProbe();
    expect(await screen.findByText("read")).toBeTruthy();
    expect(screen.getByText("redesign off")).toBeTruthy();
  });

  it("follow their NEXT_PUBLIC_ deploy defaults until the API says otherwise (no provider, and before the read)", async () => {
    vi.stubEnv("NEXT_PUBLIC_REDESIGN", "true");
    vi.stubEnv("NEXT_PUBLIC_TEMPLATE_VERSIONING", "true");
    const { unmount } = render(<TemplateProbe />);
    expect(screen.getByText("redesign on")).toBeTruthy();
    expect(screen.getByText("versioning on")).toBeTruthy();
    unmount();
    // The API's value wins once it is read.
    request.mockResolvedValue({
      data: {
        dictation_enabled: true,
        templates_redesign: false,
        template_versioning: true,
      },
    });
    mountProbe();
    expect(await screen.findByText("read")).toBeTruthy();
    expect(screen.getByText("redesign off")).toBeTruthy();
    expect(screen.getByText("versioning off")).toBeTruthy();
  });

  it("the versioning default does nothing without the redesign default", () => {
    vi.stubEnv("NEXT_PUBLIC_TEMPLATE_VERSIONING", "true");
    render(<TemplateProbe />);
    expect(screen.getByText("redesign off")).toBeTruthy();
    expect(screen.getByText("versioning off")).toBeTruthy();
  });

  // The Templates screens read versioning through useVersionState: with template_versioning on
  // and templates_redesign off it must show no version state at all.
  it("useVersionState is null for a Live template while templates_redesign is off", async () => {
    const live = {
      stage: "live",
      version_number: 3,
      live_version: null,
      revision_stage: null,
    } as unknown as AdminTemplate;
    function StateProbe() {
      const state = useVersionState(live);
      return <p>{state ? `state ${state.kind}` : "no state"}</p>;
    }
    request.mockResolvedValue({
      data: {
        dictation_enabled: true,
        templates_redesign: false,
        template_versioning: true,
      },
    });
    const { unmount } = render(
      <RuntimeFlagsProvider>
        <StateProbe />
      </RuntimeFlagsProvider>
    );
    await waitFor(() => expect(request).toHaveBeenCalled());
    await act(async () => undefined);
    expect(screen.getByText("no state")).toBeTruthy();
    unmount();
    request.mockResolvedValue({
      data: {
        dictation_enabled: true,
        templates_redesign: true,
        template_versioning: true,
      },
    });
    render(
      <RuntimeFlagsProvider>
        <StateProbe />
      </RuntimeFlagsProvider>
    );
    expect(await screen.findByText("state live")).toBeTruthy();
  });

  it("are also readable by name, like every redesign flag", async () => {
    request.mockResolvedValue({
      data: { dictation_enabled: true, templates_redesign: true },
    });
    function ByName() {
      return (
        <p>
          {useRedesignFlag("templates_redesign") ? "by name on" : "by name off"}
        </p>
      );
    }
    render(
      <RuntimeFlagsProvider>
        <ByName />
      </RuntimeFlagsProvider>
    );
    expect(await screen.findByText("by name on")).toBeTruthy();
  });
});

// DIAAT-531, 532: the Ask flag is a setting of its own, read from the API only.
describe("the hearing_assistant flag", () => {
  function AssistantProbe() {
    const flags = useRuntimeFlags();
    return (
      <>
        <p>{useHearingAssistant() ? "ask on" : "ask off"}</p>
        <p>{flags.flagsRead ? "read" : "not read"}</p>
      </>
    );
  }
  const mountProbe = () =>
    render(
      <RuntimeFlagsProvider>
        <AssistantProbe />
      </RuntimeFlagsProvider>
    );

  it("is read when the API sends it, and absent when it does not or sends something else", () => {
    expect(
      parseRuntimeFlags({ dictation_enabled: true, hearing_assistant: true })
    ).toMatchObject({
      hearing_assistant: true,
      named: { hearing_assistant: true },
    });
    expect(
      parseRuntimeFlags({ dictation_enabled: true, hearing_assistant: false })
    ).toMatchObject({ hearing_assistant: false });
    // An API from before the flag sends none: absent, which means off.
    expect(parseRuntimeFlags({ dictation_enabled: true })).not.toHaveProperty(
      "hearing_assistant"
    );
    for (const value of [undefined, "true", 1, null]) {
      expect(
        parseRuntimeFlags({ dictation_enabled: true, hearing_assistant: value })
          ?.hearing_assistant
      ).toBeUndefined();
    }
  });

  it("is off until the flags are read, then follows the API", async () => {
    request.mockResolvedValue({
      data: { dictation_enabled: true, hearing_assistant: true },
    });
    mountProbe();
    expect(screen.getByText("ask off")).toBeTruthy();
    expect(screen.getByText("not read")).toBeTruthy();
    expect(await screen.findByText("ask on")).toBeTruthy();
    expect(screen.getByText("read")).toBeTruthy();
  });

  it("is off, and the flags are read, when the API sends nothing (an API that does not know it)", async () => {
    request.mockResolvedValue({ data: { dictation_enabled: true } });
    mountProbe();
    expect(await screen.findByText("read")).toBeTruthy();
    expect(screen.getByText("ask off")).toBeTruthy();
  });

  it("is off when the API says false", async () => {
    request.mockResolvedValue({
      data: { dictation_enabled: true, hearing_assistant: false },
    });
    mountProbe();
    expect(await screen.findByText("read")).toBeTruthy();
    expect(screen.getByText("ask off")).toBeTruthy();
  });

  it("is off with no provider, and when the first read fails", async () => {
    const { unmount } = render(<AssistantProbe />);
    expect(screen.getByText("ask off")).toBeTruthy();
    unmount();
    request.mockResolvedValue({ error: "down" } as ApiResponse<unknown>);
    mountProbe();
    expect(await screen.findByText("read")).toBeTruthy();
    expect(screen.getByText("ask off")).toBeTruthy();
  });

  it("has no deploy-time default: NEXT_PUBLIC_HEARING_ASSISTANT=true changes nothing", async () => {
    vi.stubEnv("NEXT_PUBLIC_HEARING_ASSISTANT", "true");
    const { unmount } = render(<AssistantProbe />);
    expect(screen.getByText("ask off")).toBeTruthy();
    unmount();
    request.mockResolvedValue({ error: "down" } as ApiResponse<unknown>);
    mountProbe();
    expect(await screen.findByText("read")).toBeTruthy();
    expect(screen.getByText("ask off")).toBeTruthy();
  });

  it("keeps the last known value when a later read fails, and follows reload()", async () => {
    request.mockResolvedValueOnce({
      data: { dictation_enabled: true, hearing_assistant: true },
    });
    let reload: (() => Promise<void>) | undefined;
    function Capture() {
      reload = useRuntimeFlags().reload;
      return null;
    }
    render(
      <RuntimeFlagsProvider>
        <AssistantProbe />
        <Capture />
      </RuntimeFlagsProvider>
    );
    expect(await screen.findByText("ask on")).toBeTruthy();
    request.mockResolvedValueOnce({ error: "down" } as ApiResponse<unknown>);
    await act(async () => reload?.());
    expect(screen.getByText("ask on")).toBeTruthy();
    request.mockResolvedValueOnce({
      data: { dictation_enabled: true, hearing_assistant: false },
    });
    await act(async () => reload?.());
    expect(screen.getByText("ask off")).toBeTruthy();
  });

  it("is off where there is no provider", () => {
    render(<AssistantProbe />);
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
          <AssistantProbe />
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

// DIAAT-547: after the redesign switch is saved, its value is pinned over an API answer that still says the
// old one (another replica holds it for a few seconds), so the next screen does not send the person back.
describe("pinRedesign", () => {
  function PinProbe() {
    const { pinRedesign, reload } = useRuntimeFlags();
    const manage = useRedesignManage();
    const shell = useRedesignFlag("redesign_shell");
    const decision = useRuntimeFlag("decision_tab");
    return (
      <div>
        <p>{`manage ${manage.enabled ? "on" : "off"}, shell ${shell ? "on" : "off"}, decision ${decision ? "on" : "off"}`}</p>
        <button type="button" onClick={() => pinRedesign(false)}>
          pin off
        </button>
        <button type="button" onClick={() => pinRedesign(true)}>
          pin on
        </button>
        <button type="button" onClick={() => void reload()}>
          reload
        </button>
      </div>
    );
  }
  const body = (over: Record<string, unknown>) => ({
    data: {
      dictation_enabled: true,
      redesign: true,
      redesign_manage: true,
      redesign_shell: true,
      decision_tab: true,
      ...over,
    },
  });

  it("pins off: the redesign and the pages read off, and so does a sign-off flag, while the API still says on", async () => {
    request.mockResolvedValue(body({}));
    render(
      <RuntimeFlagsProvider>
        <PinProbe />
      </RuntimeFlagsProvider>
    );
    expect(
      await screen.findByText("manage on, shell on, decision on")
    ).toBeTruthy();
    act(() => screen.getByRole("button", { name: "pin off" }).click());
    expect(
      screen.getByText("manage off, shell off, decision off")
    ).toBeTruthy();
    // a read that still disagrees (a replica with the old cache) does not undo it
    act(() => screen.getByRole("button", { name: "reload" }).click());
    await waitFor(() => expect(request.mock.calls.length).toBeGreaterThan(1));
    expect(
      screen.getByText("manage off, shell off, decision off")
    ).toBeTruthy();
  });

  const OLD = {
    redesign: false,
    redesign_manage: false,
    redesign_shell: false,
    decision_tab: false,
  };
  const mountPinProbe = () =>
    render(
      <RuntimeFlagsProvider>
        <PinProbe />
      </RuntimeFlagsProvider>
    );
  const press = async (name: string) => {
    await act(async () => screen.getByRole("button", { name }).click());
  };
  const later = async (ms: number) => {
    await act(async () => {
      await vi.advanceTimersByTimeAsync(ms);
    });
  };

  it("an answer that agrees does not let go of it while another process may still hold the old value", async () => {
    vi.useFakeTimers();
    try {
      request.mockResolvedValue(body({}));
      mountPinProbe();
      await later(0);
      expect(screen.getByText("manage on, shell on, decision on")).toBeTruthy();
      await press("pin off");
      request.mockResolvedValue(body(OLD));
      await press("reload"); // one process agrees
      request.mockResolvedValue(body({}));
      await later(3000);
      await press("reload"); // another still has the old value
      expect(
        screen.getByText("manage off, shell off, decision off")
      ).toBeTruthy();
      // Every process has it by now: the read that follows by itself lets go, and the API is followed.
      request.mockResolvedValue(body(OLD));
      await later(PIN_HELD_MS);
      request.mockResolvedValue(body({}));
      await press("reload");
      expect(screen.getByText("manage on, shell on, decision on")).toBeTruthy();
    } finally {
      vi.useRealTimers();
    }
  });

  it("reads once more after that time, so the sign-off flags follow without a page load", async () => {
    vi.useFakeTimers();
    try {
      request.mockResolvedValue(body(OLD));
      mountPinProbe();
      await later(0);
      await press("pin on");
      await press("reload"); // the old value, from the cache
      expect(
        screen.getByText("manage on, shell on, decision off")
      ).toBeTruthy();
      request.mockResolvedValue(body({}));
      const before = request.mock.calls.length;
      await later(PIN_HELD_MS);
      expect(request.mock.calls.length).toBe(before + 1);
      expect(screen.getByText("manage on, shell on, decision on")).toBeTruthy();
      // Settled: nothing more is read.
      await later(PIN_REDESIGN_MS * 2);
      expect(request.mock.calls.length).toBe(before + 1);
    } finally {
      vi.useRealTimers();
    }
  });

  it.each([
    ["pin on", "manage on, shell on, decision off"],
    ["pin off", "manage off, shell off, decision off"],
  ])("works when the flags have never been read: %s", async (button, words) => {
    request.mockResolvedValue({ error: "Failed to fetch" });
    // The build default says the opposite of "pin off".
    vi.stubEnv("NEXT_PUBLIC_REDESIGN", button === "pin off" ? "true" : "false");
    mountPinProbe();
    await waitFor(() => expect(request).toHaveBeenCalled());
    await press(button);
    expect(screen.getByText(words)).toBeTruthy();
    await press("reload"); // still failing
    expect(screen.getByText(words)).toBeTruthy();
  });

  it("pins on: the pages read on, and a sign-off flag keeps what the API said", async () => {
    request.mockResolvedValue(
      body({
        redesign: false,
        redesign_manage: false,
        redesign_shell: false,
        decision_tab: false,
      })
    );
    render(
      <RuntimeFlagsProvider>
        <PinProbe />
      </RuntimeFlagsProvider>
    );
    await screen.findByText("manage off, shell off, decision off");
    act(() => screen.getByRole("button", { name: "pin on" }).click());
    expect(screen.getByText("manage on, shell on, decision off")).toBeTruthy();
  });

  it("expires after 30 seconds: a read then follows the API", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      request.mockResolvedValue(body({}));
      render(
        <RuntimeFlagsProvider>
          <PinProbe />
        </RuntimeFlagsProvider>
      );
      await screen.findByText("manage on, shell on, decision on");
      act(() => screen.getByRole("button", { name: "pin off" }).click());
      vi.setSystemTime(Date.now() + 31_000);
      act(() => screen.getByRole("button", { name: "reload" }).click());
      await waitFor(() =>
        expect(
          screen.getByText("manage on, shell on, decision on")
        ).toBeTruthy()
      );
    } finally {
      vi.useRealTimers();
    }
  });
});
