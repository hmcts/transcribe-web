import { act, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type ApiResponse, apiClient } from "@/lib/api-client";
import { getEnv } from "@/lib/env";
import { parseRuntimeFlags } from "@/lib/flags/runtime-flags";
import {
  RuntimeFlagsProvider,
  useDecisionTab,
  useFlagsRead,
  useHearingWorkspace,
  useRuntimeFlags,
  useTranscriptExport,
} from "@/providers/runtime-flags";
import { ME } from "../access-helpers";

// DIAAT-556, 558, 561 (workspace-1-flags): `hearing_workspace`, `decision_tab` and
// `transcript_export`, off unless the API (or the deploy default) says on, and `flagsRead`.

vi.mock("@/lib/api-client", () => ({ apiClient: { request: vi.fn() } }));
const access: { me: unknown } = { me: ME.judge };
vi.mock("@/providers/access", () => ({ useAccess: () => access }));

const request = vi.mocked(apiClient.request);

let reload: () => Promise<void> = async () => undefined;
function Probe() {
  reload = useRuntimeFlags().reload;
  return (
    <p>
      {[
        `workspace ${useHearingWorkspace() ? "on" : "off"}`,
        `decision ${useDecisionTab() ? "on" : "off"}`,
        `export ${useTranscriptExport() ? "on" : "off"}`,
        useFlagsRead() ? "read" : "not read",
      ].join(", ")}
    </p>
  );
}
const mount = () =>
  render(
    <RuntimeFlagsProvider>
      <Probe />
    </RuntimeFlagsProvider>
  );
const ALL_OFF = "workspace off, decision off, export off";

beforeEach(() => request.mockReset());
afterEach(() => vi.unstubAllEnvs());

describe("parseRuntimeFlags, the workspace flags", () => {
  it("reads the three when the API sends booleans", () => {
    const parsed = parseRuntimeFlags({
      dictation_enabled: true,
      hearing_workspace: true,
      decision_tab: false,
      transcript_export: true,
    });
    expect(parsed).toMatchObject({
      hearing_workspace: true,
      decision_tab: false,
      transcript_export: true,
    });
    expect(parsed?.named).toMatchObject({
      hearing_workspace: true,
      decision_tab: false,
      transcript_export: true,
    });
  });

  it("leaves them out when an older API sends none, or sends something that is not a boolean", () => {
    const none = parseRuntimeFlags({ dictation_enabled: true });
    expect(none).not.toHaveProperty("hearing_workspace");
    expect(none).not.toHaveProperty("decision_tab");
    expect(none).not.toHaveProperty("transcript_export");
    const odd = parseRuntimeFlags({
      dictation_enabled: true,
      hearing_workspace: "true",
      decision_tab: 1,
      transcript_export: null,
    });
    expect(odd).not.toHaveProperty("hearing_workspace");
    expect(odd).not.toHaveProperty("decision_tab");
    expect(odd).not.toHaveProperty("transcript_export");
  });
});

describe("the workspace flags in the UI", () => {
  it("are off, and not read, until the flags load, then follow the API", async () => {
    let flags: (value: ApiResponse<unknown>) => void = () => undefined;
    request.mockReturnValue(
      new Promise<ApiResponse<unknown>>((resolve) => {
        flags = resolve;
      })
    );
    mount();
    expect(screen.getByText(`${ALL_OFF}, not read`)).toBeTruthy();

    flags({
      data: {
        dictation_enabled: true,
        hearing_workspace: true,
        decision_tab: false,
        transcript_export: true,
      },
    });
    expect(
      await screen.findByText("workspace on, decision off, export on, read")
    ).toBeTruthy();
  });

  it("are off, and read, when an older API sends none", async () => {
    request.mockResolvedValue({ data: { dictation_enabled: true } });
    mount();
    expect(await screen.findByText(`${ALL_OFF}, read`)).toBeTruthy();
  });

  it("are off, and read, when the first read fails (the safe, legacy side)", async () => {
    request.mockResolvedValue({ error: "down", status: 503 });
    mount();
    expect(await screen.findByText(`${ALL_OFF}, read`)).toBeTruthy();
  });

  it("each can be on without the others", async () => {
    request.mockResolvedValue({
      data: { dictation_enabled: true, decision_tab: true },
    });
    mount();
    expect(
      await screen.findByText("workspace off, decision on, export off, read")
    ).toBeTruthy();
  });

  it("are off with no provider, and nothing is read", () => {
    function Bare() {
      return (
        <p>
          {`${useHearingWorkspace()} ${useDecisionTab()} ${useTranscriptExport()} ${useFlagsRead()}`}
        </p>
      );
    }
    render(<Bare />);
    expect(screen.getByText("false false false false")).toBeTruthy();
    expect(request).not.toHaveBeenCalled();
  });

  it("take the deploy default (NEXT_PUBLIC_<NAME>=true) until read, and when the API sends none", async () => {
    vi.stubEnv("NEXT_PUBLIC_REDESIGN", "true");
    vi.stubEnv("NEXT_PUBLIC_DECISION_TAB", "TRUE");
    request.mockResolvedValue({ data: { dictation_enabled: true } });
    mount();
    expect(
      screen.getByText("workspace on, decision on, export off, not read")
    ).toBeTruthy();
    expect(
      await screen.findByText("workspace on, decision on, export off, read")
    ).toBeTruthy();
  });

  it("the API's false wins over a deploy default of true", async () => {
    vi.stubEnv("NEXT_PUBLIC_REDESIGN", "true");
    vi.stubEnv("NEXT_PUBLIC_TRANSCRIPT_EXPORT", "true");
    request.mockResolvedValue({
      data: {
        dictation_enabled: true,
        hearing_workspace: false,
        transcript_export: false,
      },
    });
    mount();
    expect(await screen.findByText(`${ALL_OFF}, read`)).toBeTruthy();
  });

  it("follow a later change when the tab comes back into view, and keep the last value when a read fails", async () => {
    request.mockResolvedValueOnce({
      data: { dictation_enabled: true, hearing_workspace: false },
    });
    mount();
    expect(await screen.findByText(`${ALL_OFF}, read`)).toBeTruthy();

    request.mockResolvedValueOnce({
      data: { dictation_enabled: true, hearing_workspace: true },
    });
    await act(async () => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    expect(
      await screen.findByText("workspace on, decision off, export off, read")
    ).toBeTruthy();

    request.mockResolvedValue({ error: "down", status: 503 });
    await act(async () => {
      await reload();
    });
    expect(
      screen.getByText("workspace on, decision off, export off, read")
    ).toBeTruthy();
  });
});

// SD-23: a screen must not redirect before the first read, and a reload must not reset it.
describe("flagsRead", () => {
  it("flips from false to true once and stays true across reloads, successful or failed", async () => {
    const seen: boolean[] = [];
    function Watch() {
      seen.push(useFlagsRead());
      reload = useRuntimeFlags().reload;
      return null;
    }
    request.mockResolvedValueOnce({ data: { dictation_enabled: true } });
    render(
      <RuntimeFlagsProvider>
        <Watch />
      </RuntimeFlagsProvider>
    );
    await waitFor(() => expect(seen).toContain(true));

    request.mockResolvedValueOnce({
      data: { dictation_enabled: true, hearing_workspace: true },
    });
    await act(async () => {
      await reload();
    });
    request.mockResolvedValueOnce({ error: "down", status: 503 });
    await act(async () => {
      await reload();
    });

    const firstTrue = seen.indexOf(true);
    expect(firstTrue).toBeGreaterThan(0);
    expect(seen.slice(0, firstTrue).every((value) => value === false)).toBe(
      true
    );
    expect(seen.slice(firstTrue).every((value) => value === true)).toBe(true);
  });

  it("is true after a failed first read, and stays true when a later read succeeds", async () => {
    request.mockResolvedValueOnce({ error: "down", status: 503 });
    mount();
    expect(await screen.findByText(`${ALL_OFF}, read`)).toBeTruthy();

    request.mockResolvedValueOnce({
      data: { dictation_enabled: true, hearing_workspace: true },
    });
    await act(async () => {
      await reload();
    });
    expect(
      screen.getByText("workspace on, decision off, export off, read")
    ).toBeTruthy();
  });

  it("does not become true because the user is not known yet", async () => {
    const signedOut = access.me;
    access.me = null;
    try {
      mount();
      await act(async () => undefined);
      expect(screen.getByText(`${ALL_OFF}, not read`)).toBeTruthy();
      expect(request).not.toHaveBeenCalled();
    } finally {
      access.me = signedOut;
    }
  });
});

describe("the deploy-time defaults in lib/env.ts", () => {
  it.each([
    ["NEXT_PUBLIC_REDESIGN"],
    ["NEXT_PUBLIC_DECISION_TAB"],
    ["NEXT_PUBLIC_TRANSCRIPT_EXPORT"],
  ] as const)("%s is unset by default and read from the environment", (key) => {
    expect(getEnv(key)).toBeUndefined();
    vi.stubEnv(key, "true");
    expect(getEnv(key)).toBe("true");
  });
});
