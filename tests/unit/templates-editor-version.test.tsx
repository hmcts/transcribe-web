import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { TemplatesEditor } from "@/components/admin/templates-editor";
import { apiClient } from "@/lib/api-client";
import {
  versionRestoredToast,
  versionUploadedToast,
} from "@/lib/template-versioning";
import type { AdminTemplate } from "@/lib/templates-api";
import { toast } from "@/lib/toast";

// DIAAT-547: with the redesign switched off, this editor meets a Live template whose newer version was
// started while it was on. The API keeps honouring that version, so the editor has to say so.
vi.mock("@/lib/toast", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/lib/api-client", () => ({ apiClient: { request: vi.fn() } }));

const request = vi.mocked(apiClient.request);

describe("A Live template with a version in progress", () => {
  beforeEach(() => {
    request.mockReset();
    vi.mocked(toast.success).mockClear();
    vi.mocked(toast.error).mockClear();
  });

  const field = (label: string) => ({
    tag: "Reference",
    label,
    type: "text" as const,
    required: true,
    options: [],
    source: null,
  });
  const WAITING: AdminTemplate = {
    id: "t1",
    name: "ET judgment",
    service: null,
    file_name: "ET judgment.docx",
    stage: "live",
    sign_off: { service_lead: "A Lead", signed_off_at: "2026-11-12T10:00:00" },
    boxes: [
      {
        key: "Reference",
        label: "Reference",
        kind: "text",
        options: [],
        count: 1,
      },
    ],
    fields: [field("Half done")],
    problems: [],
    version: "v8",
    version_number: 8,
    live_version: 5,
    revision_stage: "draft",
  };
  const DISCARD = "/admin/jurisdictions/ET/templates/t1/revision/discard";

  function serveWaiting(
    template: AdminTemplate = WAITING,
    discard: Record<string, unknown> = {
      data: {
        ...WAITING,
        fields: [field("Reference")],
        version: "v9",
        version_number: 9,
        live_version: null,
        revision_stage: null,
      },
    }
  ) {
    request.mockImplementation(
      async (endpoint: string, options?: RequestInit) => {
        const method = options?.method ?? "GET";
        if (endpoint === DISCARD) return discard;
        if (endpoint.endsWith("/content-lists")) return { data: [] };
        if (endpoint.endsWith("/templates") && method === "GET")
          return { data: [template] };
        if (endpoint.endsWith("/templates/t1") && method === "PUT")
          return { data: { ...template, version: "v8a" } };
        throw new Error(`Unexpected ${method} ${endpoint}`);
      }
    );
  }
  async function open(user: ReturnType<typeof userEvent.setup>) {
    render(<TemplatesEditor code="ET" />);
    await user.click(
      await screen.findByRole("button", { name: "ET judgment" })
    );
    return screen.findByRole("region", { name: "Fields of ET judgment" });
  }
  const notice = () =>
    screen.findByRole("region", {
      name: "Judges still get version 5 of this template. Version 8 is waiting.",
    });

  it("says that judges keep the live version, what is waiting, and what cannot be done here", async () => {
    serveWaiting();
    await open(userEvent.setup());
    const text = (await notice()).textContent;
    expect(text).toContain(
      "This page shows version 8, a draft that no judge gets."
    );
    expect(text).toContain("this page cannot publish it");
    expect(text).toContain("discard version 8 first");
    expect(text).toContain(
      "Deleting the template takes version 5 away from judges too."
    );
    expect(screen.getByText("Version 8 in Draft")).toBeTruthy();
    expect(screen.queryByRole("button", { name: /publish/i })).toBeNull();
  });

  it("says when the waiting version is with the test group", async () => {
    serveWaiting({ ...WAITING, revision_stage: "test" });
    await open(userEvent.setup());
    expect((await notice()).textContent).toContain(
      "version 8, which only your test group gets"
    );
  });

  it("a save says that judges keep the live version", async () => {
    serveWaiting();
    const user = userEvent.setup();
    const fields = await open(user);
    await user.click(within(fields).getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(toast.success).toHaveBeenCalledWith(
        "Saved. Version 8 is still a draft; judges keep version 5."
      )
    );
  });

  it("discards it behind a confirm that says what is lost, then shows the live version, with focus on its heading", async () => {
    serveWaiting();
    const user = userEvent.setup();
    const fields = await open(user);
    await user.type(within(fields).getByDisplayValue("Half done"), "!");
    const discard = within(await notice()).getByRole("button", {
      name: "Discard version 8…",
    });
    await user.click(discard);
    const dialog = await screen.findByRole("alertdialog", {
      name: "Discard version 8?",
    });
    expect(dialog.textContent).toContain(
      "This removes every change made since version 5 to the template’s name, service, Word file and fields. The changes you have not saved are lost and cannot be recovered. Judges carry on with version 5, as now."
    );
    // Keeping it changes nothing, and focus goes back to the button.
    await user.click(within(dialog).getByRole("button", { name: "Keep it" }));
    await waitFor(() => expect(document.activeElement).toBe(discard));
    expect(request.mock.calls.some(([e]) => e === DISCARD)).toBe(false);

    await user.click(discard);
    await user.click(
      within(await screen.findByRole("alertdialog")).getByRole("button", {
        name: "Discard version 8",
      })
    );
    await waitFor(() =>
      expect(toast.success).toHaveBeenCalledWith(
        "Version 8 discarded. Judges carry on with version 5."
      )
    );
    const sent = request.mock.calls.find(([e]) => e === DISCARD);
    expect(sent?.[1]?.method).toBe("POST");
    expect(JSON.parse(String(sent?.[1]?.body))).toEqual({ version: "v8" });
    await waitFor(() =>
      expect(document.activeElement?.textContent).toBe("Fields of ET judgment")
    );
    expect(screen.queryByText(/is waiting/)).toBeNull();
    expect(screen.queryByDisplayValue(/Half done/)).toBeNull();
    expect(screen.queryByText("Version 8 in Draft")).toBeNull();
  });

  it("does not speak of unsaved changes when there are none, and keeps the dialog open with the reason when it is refused", async () => {
    serveWaiting(WAITING, {
      error: "Someone else changed this template. Load it again.",
      status: 409,
    });
    const user = userEvent.setup();
    await open(user);
    await user.click(
      within(await notice()).getByRole("button", { name: "Discard version 8…" })
    );
    const dialog = await screen.findByRole("alertdialog");
    expect(dialog.textContent).not.toContain("have not saved");
    await user.click(
      within(dialog).getByRole("button", { name: "Discard version 8" })
    );
    expect((await within(dialog).findByRole("alert")).textContent).toBe(
      "Someone else changed this template. Load it again."
    );
    expect(toast.success).not.toHaveBeenCalled();
  });

  it("the messages after a new file and after going back are true too, and are the usual ones with nothing in progress", () => {
    expect(
      versionUploadedToast({ ...WAITING, problems: ["x"] }, "a.docx")
    ).toBe(
      "Uploaded a.docx to version 8. Judges keep version 5. Link its new boxes next."
    );
    expect(versionRestoredToast(WAITING, 3)).toBe(
      "Version 8 now has version 3’s settings, as a draft. Judges keep version 5."
    );
    const none = { ...WAITING, live_version: null, revision_stage: null };
    expect(versionUploadedToast(none, "a.docx")).toBeNull();
    expect(versionRestoredToast(none, 3)).toBeNull();
  });

  it("with no version in progress the editor is as it was", async () => {
    serveWaiting({ ...WAITING, live_version: null, revision_stage: null });
    const user = userEvent.setup();
    const fields = await open(user);
    expect(screen.queryByText(/is waiting/)).toBeNull();
    expect(screen.queryByRole("button", { name: /discard/i })).toBeNull();
    expect(screen.queryByText(/^Version \d+ in /)).toBeNull();
    await user.click(within(fields).getByRole("button", { name: "Save" }));
    await waitFor(() =>
      expect(toast.success).toHaveBeenCalledWith("Saved ET judgment")
    );
  });
});
