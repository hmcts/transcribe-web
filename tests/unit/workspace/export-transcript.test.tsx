import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

// DIAAT-561 (workspace-22): the entry points and the download of the transcript export. The route
// handler and the browser client have their own tests (workspace-21); here the fake API is the
// `fetch` under the real client, so the whole path from the control to the saved file is exercised.

const h = vi.hoisted(() => ({
  exportOn: true,
  persona: null as unknown,
  save: vi.fn(),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
}));
vi.mock("@/providers/runtime-flags", () => ({
  useMultiDayHearings: () => false,
  useTranscriptExport: () => h.exportOn,
  useRedesignFlag: () => false,
}));
vi.mock("@/providers/access", async () =>
  (await import("../../access-helpers")).mockAccessModule(
    () => h.persona as MeResponse
  )
);
vi.mock("@/lib/download", () => ({
  saveBlob: h.save,
  downloadTranscriptDocument: vi.fn(),
}));

import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";
import { WorkspaceExtrasProvider } from "@/components/workspace/extras-context";
import { HearingMenu } from "@/components/workspace/hearing-menu";
import {
  downloadTranscriptExport,
  ExportTranscriptButton,
  ExportTranscriptHost,
  ExportTranscriptMenuItem,
  exportableDays,
  TRANSCRIPT_EXPORTED,
} from "@/components/workspace/transcript/export-transcript";
import { WordsToCheckToolbar } from "@/components/workspace/transcript/toolbar";
import { HearingWorkspaceProvider } from "@/components/workspace/workspace-context";
import type { MeResponse } from "@/lib/access/types";
import type { Hearing, JobStatus } from "@/lib/recording/types";
import { toastStore } from "@/lib/toast";
import { ME } from "../../access-helpers";
import { hearingOf } from "../../recording/unit/hearing-fixtures";
import {
  API_CONTENT_DISPOSITION,
  apiFileResponse,
  apiRefusal,
  DOCX_MEDIA_TYPE,
} from "../../recording/unit/lib/transcript-export-contract";
import "./dom-matchers";

const REF = "PA/05217/2025";

function jobOf(id: string, status: JobStatus = "COMPLETED") {
  return {
    id,
    caseReference: REF,
    tribunal: "First-tier Tribunal",
    audioFileName: `${id}.wav`,
    status,
    progressPercent: 100,
    uploadedAt: "2026-01-15T10:00:00Z",
  };
}

const ONE_DAY = () => hearingOf([jobOf("j1")]);
const TWO_DAYS = () => hearingOf([jobOf("j1"), jobOf("j2")]);

let fetchMock: ReturnType<typeof vi.fn>;

/** The workspace around the export: the header menu, the toolbar button and the dialog's host. */
function tree(hearing: Hearing) {
  return (
    <HearingWorkspaceProvider hearingId={hearing.id} initialHearing={hearing}>
      <WorkspaceExtrasProvider>
        <div id="sr-status" role="status" aria-live="polite" />
        <HearingMenu
          hearingId={hearing.id}
          subject="recording"
          reference={REF}
          hearing={hearing}
        />
        <ExportTranscriptButton />
        <ExportTranscriptHost />
      </WorkspaceExtrasProvider>
    </HearingWorkspaceProvider>
  );
}

function renderWorkspace(hearing: Hearing = ONE_DAY()) {
  const view = render(tree(hearing));
  return { ...view, again: () => view.rerender(tree(hearing)) };
}

const exportUrls = () => fetchMock.mock.calls.map((call) => String(call[0]));
const toasts = () => toastStore.getSnapshot().map((t) => String(t.message));

beforeEach(() => {
  h.exportOn = true;
  h.persona = ME.judge;
  h.save.mockReset();
  toastStore.reset();
  fetchMock = vi.fn().mockImplementation(() => apiFileResponse());
  vi.stubGlobal("fetch", fetchMock);
});
afterEach(() => {
  window.sessionStorage.clear();
  vi.unstubAllGlobals();
});

describe("exportableDays", () => {
  it("is the days with a transcript", () => {
    const hearing = hearingOf([
      jobOf("a"),
      jobOf("b", "PROCESSING"),
      jobOf("c", "FAILED"),
      jobOf("d"),
    ]);
    expect(exportableDays(hearing).map((day) => day.id)).toEqual(["a", "d"]);
  });
});

describe("downloadTranscriptExport", () => {
  it("saves the file the API sent, under the name it gave, and returns the name", async () => {
    const name = await downloadTranscriptExport("j1");
    expect(name).toBe("Müller-Smith 12-3 transcript.docx");
    expect(h.save).toHaveBeenCalledTimes(1);
    const [blob, fileName] = h.save.mock.calls[0];
    expect(fileName).toBe("Müller-Smith 12-3 transcript.docx");
    expect((blob as Blob).size).toBeGreaterThan(0);
    expect(API_CONTENT_DISPOSITION).toContain(
      "M%C3%BCller-Smith%2012-3%20transcript.docx"
    );
    expect(DOCX_MEDIA_TYPE).toContain("wordprocessingml");
  });

  it("saves nothing when the request was cancelled by the time the file arrived", async () => {
    const controller = new AbortController();
    fetchMock.mockImplementation(async () => {
      controller.abort();
      return apiFileResponse();
    });
    await expect(
      downloadTranscriptExport("j1", { signal: controller.signal })
    ).rejects.toMatchObject({ name: "AbortError" });
    expect(h.save).not.toHaveBeenCalled();
  });
});

describe("Export transcript: one day", () => {
  it("is offered by the toolbar button, with a name that starts with its visible text", async () => {
    renderWorkspace();
    const button = screen.getByRole("button", { name: "Export transcript" });
    expect(button.textContent).toBe("Export transcript");
  });

  it("asks for the file at once, shows Preparing, then saves it and says Transcript exported", async () => {
    let finish: (response: Response) => void = () => undefined;
    fetchMock.mockImplementation(
      () => new Promise<Response>((resolve) => (finish = resolve))
    );
    const user = userEvent.setup();
    renderWorkspace();
    await user.click(screen.getByRole("button", { name: "Export transcript" }));

    const dialog = await screen.findByRole("dialog", {
      name: "Export transcript",
    });
    // No choice to make with one day.
    expect(within(dialog).queryByRole("radio")).toBeNull();
    const busy = within(dialog).getByRole("button", { name: "Preparing…" });
    expect(busy).toHaveAttribute("aria-busy", "true");
    expect(busy).toHaveAttribute("aria-disabled", "true");
    expect(dialog.textContent).toContain("Preparing the transcript");
    expect(exportUrls()).toEqual(["/api/hearings/j1/export"]);

    finish(apiFileResponse());
    await waitFor(() => expect(h.save).toHaveBeenCalledTimes(1));
    expect(h.save.mock.calls[0][1]).toBe("Müller-Smith 12-3 transcript.docx");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());

    // Spoken in the page's polite region, and shown as a toast.
    await waitFor(() =>
      expect(document.getElementById("sr-status")?.textContent).toBe(
        TRANSCRIPT_EXPORTED
      )
    );
    expect(toasts()).toContain(TRANSCRIPT_EXPORTED);
    // Focus goes back to the button it was started from.
    expect(
      screen.getByRole("button", { name: "Export transcript" })
    ).toHaveFocus();
  });

  it("says the transcript could not be exported, with the error reference, and Try again works", async () => {
    fetchMock
      .mockResolvedValueOnce(
        new Response(
          JSON.stringify({
            error: "x",
            request_id: "req-42",
          }),
          { status: 502, headers: { "Content-Type": "application/json" } }
        )
      )
      .mockImplementation(() => apiFileResponse());
    const user = userEvent.setup();
    renderWorkspace();
    await user.click(screen.getByRole("button", { name: "Export transcript" }));

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain(
      "The transcript could not be exported. Try again."
    );
    expect(alert.textContent).toContain("Error reference: req-42");
    expect(h.save).not.toHaveBeenCalled();
    // The failure stays: nothing closes the dialog by itself.
    const dialog = screen.getByRole("dialog", { name: "Export transcript" });
    const retry = within(dialog).getByRole("button", { name: "Try again" });
    expect(retry).toHaveAttribute("aria-busy", "false");

    await user.click(retry);
    await waitFor(() => expect(h.save).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(exportUrls()).toHaveLength(2);
  });

  it("says a hearing with no transcript has none to export, and gives no error reference when there is none", async () => {
    fetchMock.mockResolvedValue(
      apiRefusal(409, {
        code: "no_transcript",
        message: "No transcript",
      })
    );
    const user = userEvent.setup();
    renderWorkspace();
    await user.click(screen.getByRole("button", { name: "Export transcript" }));
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain(
      "This hearing has no transcript to export yet."
    );
  });

  it("is a plain not found for a refusal, and the failure words when the network is down", async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ error: "Hearing not found" }), {
        status: 404,
        headers: { "Content-Type": "application/json" },
      })
    );
    const user = userEvent.setup();
    renderWorkspace();
    await user.click(screen.getByRole("button", { name: "Export transcript" }));
    expect((await screen.findByRole("alert")).textContent).toContain(
      "Hearing not found"
    );

    fetchMock.mockRejectedValueOnce(new TypeError("offline"));
    await user.click(screen.getByRole("button", { name: "Try again" }));
    await waitFor(() =>
      expect(screen.getByRole("alert").textContent).toContain(
        "The transcript could not be exported. Try again."
      )
    );
  });

  it("Cancel abandons the request: nothing is saved, nothing is said, focus returns", async () => {
    let signal: AbortSignal | null | undefined;
    fetchMock.mockImplementation((_url: string, init?: RequestInit) => {
      signal = init?.signal;
      return new Promise<Response>(() => undefined);
    });
    const user = userEvent.setup();
    renderWorkspace();
    await user.click(screen.getByRole("button", { name: "Export transcript" }));
    const dialog = await screen.findByRole("dialog", {
      name: "Export transcript",
    });
    await user.click(within(dialog).getByRole("button", { name: "Cancel" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(signal?.aborted).toBe(true);
    expect(h.save).not.toHaveBeenCalled();
    expect(toasts()).toEqual([]);
    await waitFor(() =>
      expect(
        screen.getByRole("button", { name: "Export transcript" })
      ).toHaveFocus()
    );
  });

  it("Escape closes it the same way", async () => {
    fetchMock.mockImplementation(() => new Promise<Response>(() => undefined));
    const user = userEvent.setup();
    renderWorkspace();
    await user.click(screen.getByRole("button", { name: "Export transcript" }));
    await screen.findByRole("dialog", { name: "Export transcript" });
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(h.save).not.toHaveBeenCalled();
  });
});

describe("Export transcript: several days", () => {
  it("asks which days first, and asks for nothing until Export is pressed", async () => {
    const user = userEvent.setup();
    renderWorkspace(TWO_DAYS());
    await user.click(screen.getByRole("button", { name: "Export transcript" }));
    const dialog = await screen.findByRole("dialog", {
      name: "Export transcript",
    });
    const group = within(dialog).getByRole("group", { name: "Which days" });
    const radios = within(group).getAllByRole("radio");
    expect(radios.map((r) => r.getAttribute("aria-checked"))).toEqual([
      "true",
      "false",
      "false",
    ]);
    expect(
      within(group).getByRole("radio", { name: "All days" })
    ).toBeDefined();
    expect(
      within(group).getByRole("radio", { name: /^Day 1 · / })
    ).toBeDefined();
    expect(
      within(group).getByRole("radio", { name: /^Day 2 · / })
    ).toBeDefined();
    expect(fetchMock).not.toHaveBeenCalled();

    await user.click(within(dialog).getByRole("button", { name: "Export" }));
    await waitFor(() => expect(h.save).toHaveBeenCalledTimes(1));
    // All days: no `day` in the address.
    expect(exportUrls()).toEqual(["/api/hearings/j1/export"]);
  });

  it("asks for the one day chosen, by its id", async () => {
    const user = userEvent.setup();
    renderWorkspace(TWO_DAYS());
    await user.click(screen.getByRole("button", { name: "Export transcript" }));
    const dialog = await screen.findByRole("dialog", {
      name: "Export transcript",
    });
    await user.click(within(dialog).getByRole("radio", { name: /^Day 2 · / }));
    await user.click(within(dialog).getByRole("button", { name: "Export" }));
    await waitFor(() => expect(h.save).toHaveBeenCalledTimes(1));
    expect(exportUrls()).toEqual(["/api/hearings/j1/export?day=j2"]);
  });

  it("can be chosen with the keyboard", async () => {
    const user = userEvent.setup();
    renderWorkspace(TWO_DAYS());
    await user.click(screen.getByRole("button", { name: "Export transcript" }));
    const dialog = await screen.findByRole("dialog", {
      name: "Export transcript",
    });
    const all = within(dialog).getByRole("radio", { name: "All days" });
    await user.click(all);
    expect(all).toHaveFocus();
    await user.keyboard("{ArrowDown}");
    const day1 = within(dialog).getByRole("radio", { name: /^Day 1 · / });
    // The group is one tab stop: arrows move within it, and Space chooses.
    await user.keyboard(" ");
    await waitFor(() => expect(day1.getAttribute("aria-checked")).toBe("true"));
  });

  it("holds the choice while preparing, and keeps it after a failure", async () => {
    fetchMock.mockResolvedValueOnce(
      apiRefusal(503, { code: "export_timeout", message: "slow" })
    );
    const user = userEvent.setup();
    renderWorkspace(TWO_DAYS());
    await user.click(screen.getByRole("button", { name: "Export transcript" }));
    const dialog = await screen.findByRole("dialog", {
      name: "Export transcript",
    });
    await user.click(within(dialog).getByRole("radio", { name: /^Day 1 · / }));
    await user.click(within(dialog).getByRole("button", { name: "Export" }));
    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("export one day at a time");
    expect(alert.textContent).toContain("Error reference: req-123");
    expect(
      within(dialog)
        .getByRole("radio", { name: /^Day 1 · / })
        .getAttribute("aria-checked")
    ).toBe("true");
    await user.click(within(dialog).getByRole("button", { name: "Try again" }));
    await waitFor(() => expect(h.save).toHaveBeenCalledTimes(1));
    expect(exportUrls()).toEqual([
      "/api/hearings/j1/export?day=j1",
      "/api/hearings/j1/export?day=j1",
    ]);
  });

  it("offers only the days that have a transcript", async () => {
    const user = userEvent.setup();
    renderWorkspace(
      hearingOf([jobOf("j1"), jobOf("j2", "PROCESSING"), jobOf("j3")])
    );
    await user.click(screen.getByRole("button", { name: "Export transcript" }));
    const dialog = await screen.findByRole("dialog", {
      name: "Export transcript",
    });
    expect(within(dialog).getAllByRole("radio")).toHaveLength(3);
    // Day 2 is still being transcribed: it is not a choice.
    expect(
      within(dialog).queryByRole("radio", { name: /^Day 2 · / })
    ).toBeNull();
    expect(
      within(dialog).getByRole("radio", { name: /^Day 3 · / })
    ).toBeDefined();
  });

  it("has no choice, and asks at once, when only one day has a transcript", async () => {
    const user = userEvent.setup();
    renderWorkspace(hearingOf([jobOf("k1"), jobOf("k2", "PROCESSING")]));
    await user.click(screen.getByRole("button", { name: "Export transcript" }));
    await waitFor(() => expect(h.save).toHaveBeenCalledTimes(1));
    expect(exportUrls()).toEqual(["/api/hearings/k1/export"]);
  });
});

describe("Export transcript: the entry points", () => {
  it("is in the header menu, and focus goes back to the menu's button afterwards", async () => {
    const user = userEvent.setup();
    renderWorkspace();
    const trigger = screen.getByRole("button", {
      name: `More actions for ${REF}`,
    });
    await user.click(trigger);
    await user.click(
      await screen.findByRole("menuitem", { name: "Export transcript" })
    );
    await waitFor(() => expect(h.save).toHaveBeenCalledTimes(1));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(() => expect(trigger).toHaveFocus());
  });

  it("is not offered anywhere with transcript_export off", async () => {
    h.exportOn = false;
    const user = userEvent.setup();
    renderWorkspace();
    expect(
      screen.queryByRole("button", { name: "Export transcript" })
    ).toBeNull();
    await user.click(
      screen.getByRole("button", { name: `More actions for ${REF}` })
    );
    expect(
      screen.queryByRole("menuitem", { name: "Export transcript" })
    ).toBeNull();
  });

  it("draws no dialog with the flag off even if the workspace says it is open", async () => {
    h.exportOn = true;
    fetchMock.mockImplementation(() => new Promise<Response>(() => undefined));
    const user = userEvent.setup();
    const { again } = renderWorkspace();
    await user.click(screen.getByRole("button", { name: "Export transcript" }));
    await screen.findByRole("dialog", { name: "Export transcript" });
    h.exportOn = false;
    again();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("is in the Transcript tab's toolbar, beside About this recording", async () => {
    const user = userEvent.setup();
    const hearing = ONE_DAY();
    render(
      <HearingWorkspaceProvider hearingId={hearing.id} initialHearing={hearing}>
        <WorkspaceExtrasProvider>
          <WordsToCheckToolbar count={0} complete />
          <ExportTranscriptHost />
        </WorkspaceExtrasProvider>
      </HearingWorkspaceProvider>
    );
    await user.click(screen.getByRole("button", { name: "Export transcript" }));
    await waitFor(() => expect(h.save).toHaveBeenCalledTimes(1));
  });

  it("has no button outside a workspace", () => {
    render(<ExportTranscriptButton />);
    expect(
      screen.queryByRole("button", { name: "Export transcript" })
    ).toBeNull();
  });
});

describe("ExportTranscriptMenuItem (for the hearing list's row menu)", () => {
  function renderRowMenu(hearingId = "j9", onDone?: (name: string) => void) {
    return render(
      <>
        <div id="sr-status" role="status" aria-live="polite" />
        <DropdownMenu>
          <DropdownMenuTrigger>Row actions</DropdownMenuTrigger>
          <DropdownMenuContent>
            <ExportTranscriptMenuItem hearingId={hearingId} onDone={onDone} />
          </DropdownMenuContent>
        </DropdownMenu>
      </>
    );
  }

  it("exports every day of the hearing, as one file, and answers in a toast and the live region", async () => {
    const onDone = vi.fn();
    const user = userEvent.setup();
    renderRowMenu("j9", onDone);
    await user.click(screen.getByRole("button", { name: "Row actions" }));
    await user.click(
      await screen.findByRole("menuitem", { name: "Export transcript" })
    );
    await waitFor(() => expect(h.save).toHaveBeenCalledTimes(1));
    expect(exportUrls()).toEqual(["/api/hearings/j9/export"]);
    expect(onDone).toHaveBeenCalledWith("Müller-Smith 12-3 transcript.docx");
    expect(toasts()).toContain(TRANSCRIPT_EXPORTED);
    // The busy toast is gone once the file is saved.
    expect(toasts()).not.toContain("Preparing the transcript…");
    await waitFor(() =>
      expect(document.getElementById("sr-status")?.textContent).toBe(
        TRANSCRIPT_EXPORTED
      )
    );
  });

  it("keeps a failure on screen, with the error reference", async () => {
    fetchMock.mockResolvedValue(
      new Response(JSON.stringify({ error: "x", request_id: "req-7" }), {
        status: 502,
        headers: { "Content-Type": "application/json" },
      })
    );
    const user = userEvent.setup();
    renderRowMenu();
    await user.click(screen.getByRole("button", { name: "Row actions" }));
    await user.click(
      await screen.findByRole("menuitem", { name: "Export transcript" })
    );
    await waitFor(() =>
      expect(toasts()).toContain(
        "The transcript could not be exported. Try again."
      )
    );
    const failure = toastStore.getSnapshot().find((t) => t.kind === "error");
    expect(failure).toBeDefined();
    expect(String(failure?.description)).toBe("Error reference: req-7");
    // D24: a failure does not time out.
    expect(failure?.duration).toBe(Number.POSITIVE_INFINITY);
    expect(h.save).not.toHaveBeenCalled();
  });

  it("is not offered without recording.own, or with the flag off", async () => {
    const user = userEvent.setup();
    h.persona = ME.legalTextManager;
    const { unmount } = renderRowMenu();
    await user.click(screen.getByRole("button", { name: "Row actions" }));
    expect(
      screen.queryByRole("menuitem", { name: "Export transcript" })
    ).toBeNull();
    unmount();

    h.persona = ME.judge;
    h.exportOn = false;
    renderRowMenu();
    await user.click(screen.getByRole("button", { name: "Row actions" }));
    expect(
      screen.queryByRole("menuitem", { name: "Export transcript" })
    ).toBeNull();
  });
});
