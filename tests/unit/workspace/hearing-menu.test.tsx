import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useMemo } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { toastStore } from "@/lib/toast";
import "./dom-matchers";

// DIAAT-556 (workspace-3): the ⋯ menu. Keyboard (open, arrows, Escape returns focus), Delete last
// and separated, the named confirm, a 502 that leaves the page as it is, success that goes to the
// hearing list, and Discard for the live dictation.

const h = vi.hoisted(() => ({
  push: vi.fn(),
  multiDay: false,
  exportOn: false,
  flags: {} as Record<string, boolean>,
  perms: new Set<string>(),
}));

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: h.push, replace: vi.fn() }),
}));
vi.mock("@/providers/access", () => ({
  useAccess: () => ({ can: (p: string) => h.perms.has(p) }),
}));
vi.mock("@/providers/runtime-flags", () => ({
  useMultiDayHearings: () => h.multiDay,
  useTranscriptExport: () => h.exportOn,
  useRedesignFlag: (name: string) => h.flags[name] === true,
}));

import {
  useProvideWorkspaceExtras,
  type WorkspaceExtras,
  WorkspaceExtrasProvider,
} from "@/components/workspace/extras-context";
import { HearingMenu } from "@/components/workspace/hearing-menu";
import type { JobStatus, TranscriptionJob } from "@/lib/recording/types";
import { hearingOf } from "../../recording/unit/hearing-fixtures";

const REF = "PA/05217/2025";

function job(id: string, status: JobStatus = "COMPLETED"): TranscriptionJob {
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

function Extras({ extras }: { extras: WorkspaceExtras }) {
  const value = useMemo(() => extras, [extras]);
  useProvideWorkspaceExtras(value);
  return null;
}

function renderMenu({
  days = 1,
  subject = "recording",
  extras,
  noDay = false,
}: {
  days?: number;
  subject?: "recording" | "current" | "hearing";
  extras?: WorkspaceExtras;
  /** A hearing entity (subject "hearing") that has no recording day. */
  noDay?: boolean;
} = {}) {
  const hearing =
    subject === "current" || noDay
      ? null
      : hearingOf(Array.from({ length: days }, (_, i) => job(`j${i + 1}`)));
  return render(
    <WorkspaceExtrasProvider>
      {extras ? <Extras extras={extras} /> : null}
      <p id="list-top">outside</p>
      <section>
        <h2 id="add-audio-heading">Add audio to this hearing</h2>
      </section>
      <HearingMenu
        hearingId={subject === "current" ? "current" : "j1"}
        subject={subject}
        reference={noDay ? REF : (hearing?.caseReference ?? "Current hearing")}
        hearing={hearing}
      />
    </WorkspaceExtrasProvider>
  );
}

const trigger = () =>
  screen.getByRole("button", { name: /More actions for/, hidden: true });
const names = (menu: HTMLElement) =>
  within(menu)
    .getAllByRole("menuitem")
    .map((el) => el.textContent?.trim());

beforeEach(() => {
  h.push.mockReset();
  h.multiDay = false;
  h.exportOn = false;
  h.flags = {};
  h.perms = new Set();
  toastStore.reset();
});
afterEach(() => vi.unstubAllGlobals());

describe("HearingMenu: the menu", () => {
  it("opens with Enter, moves with the arrow keys and closes with Escape, returning focus to the button", async () => {
    h.multiDay = true;
    renderMenu({ extras: { openHistory: vi.fn() } });
    const user = userEvent.setup();
    trigger().focus();
    await user.keyboard("{Enter}");
    const menu = await screen.findByRole("menu");
    expect(trigger()).toHaveAttribute("aria-expanded", "true");
    const items = within(menu).getAllByRole("menuitem");
    await waitFor(() => expect(items[0]).toHaveFocus());
    await user.keyboard("{ArrowDown}");
    expect(items[1]).toHaveFocus();
    await user.keyboard("{ArrowUp}");
    expect(items[0]).toHaveFocus();
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
    expect(trigger()).toHaveFocus();
  });

  it("has Delete hearing last, after a separator, and offers no Rename (SD-10)", async () => {
    h.multiDay = true;
    renderMenu({ extras: { openHistory: vi.fn() } });
    await userEvent.click(trigger());
    const menu = await screen.findByRole("menu");
    expect(names(menu)).toEqual([
      "Add a recording (another day)",
      "History",
      "Delete hearing…",
    ]);
    const children = Array.from(menu.children);
    const last = children[children.length - 1];
    expect(last).toHaveTextContent("Delete hearing…");
    expect(children[children.length - 2]).toHaveAttribute("role", "separator");
    expect(screen.queryByRole("menuitem", { name: /rename/i })).toBeNull();
  });

  it("offers only Delete hearing when nothing else applies, with no separator before it", async () => {
    renderMenu();
    await userEvent.click(trigger());
    const menu = await screen.findByRole("menu");
    expect(names(menu)).toEqual(["Delete hearing…"]);
    expect(within(menu).queryByRole("separator")).toBeNull();
  });

  it("offers Add a recording only while multi_day_hearings is on, and goes to the Add audio panel", async () => {
    const { unmount } = renderMenu();
    await userEvent.click(trigger());
    expect(
      screen.queryByRole("menuitem", { name: /Add a recording/ })
    ).toBeNull();
    unmount();

    h.multiDay = true;
    renderMenu();
    const user = userEvent.setup();
    await user.click(trigger());
    await user.click(
      await screen.findByRole("menuitem", {
        name: "Add a recording (another day)",
      })
    );
    const heading = document.getElementById("add-audio-heading");
    await waitFor(() => expect(heading).toHaveFocus());
  });

  it("offers History only when the History drawer supplies a handler, and runs it after the menu closes", async () => {
    const { unmount } = renderMenu();
    await userEvent.click(trigger());
    expect(screen.queryByRole("menuitem", { name: "History" })).toBeNull();
    unmount();

    const openHistory = vi.fn();
    renderMenu({ extras: { openHistory } });
    const user = userEvent.setup();
    await user.click(trigger());
    await user.click(await screen.findByRole("menuitem", { name: "History" }));
    await waitFor(() => expect(openHistory).toHaveBeenCalledOnce());
  });

  it("offers Export transcript only with transcript_export on and a handler", async () => {
    const exportTranscript = vi.fn();
    const { unmount } = renderMenu({ extras: { exportTranscript } });
    await userEvent.click(trigger());
    expect(
      screen.queryByRole("menuitem", { name: "Export transcript" })
    ).toBeNull();
    unmount();

    h.exportOn = true;
    const { unmount: second } = renderMenu();
    await userEvent.click(trigger());
    expect(
      screen.queryByRole("menuitem", { name: "Export transcript" })
    ).toBeNull();
    second();

    renderMenu({ extras: { exportTranscript } });
    const user = userEvent.setup();
    await user.click(trigger());
    await user.click(
      await screen.findByRole("menuitem", { name: "Export transcript" })
    );
    await waitFor(() => expect(exportTranscript).toHaveBeenCalledOnce());
  });

  it("shows no menu for the live dictation until a discard action is supplied", () => {
    const { container } = renderMenu({ subject: "current" });
    expect(
      container.querySelector('[data-slot="hearing-menu-trigger"]')
    ).toBeNull();
  });
});

describe("HearingMenu: Delete hearing", () => {
  async function openConfirm(days = 1) {
    renderMenu({ days });
    const user = userEvent.setup();
    await user.click(trigger());
    await user.click(
      await screen.findByRole("menuitem", { name: "Delete hearing…" })
    );
    const dialog = await screen.findByRole("alertdialog");
    return { user, dialog };
  }

  it("asks in a named confirm that says what is deleted and that it cannot be undone", async () => {
    const { dialog } = await openConfirm(3);
    expect(
      within(dialog).getByRole("heading", { name: `Delete ${REF}?` })
    ).toBeInTheDocument();
    expect(dialog).toHaveTextContent(
      `This will permanently delete all 3 days of audio and their transcripts for “${REF}”. Any notes or decision saved with the hearing are deleted too. This cannot be undone.`
    );
    expect(
      within(dialog).getByRole("button", { name: "Keep hearing" })
    ).toBeInTheDocument();
    expect(
      within(dialog).getByRole("button", { name: "Delete hearing" })
    ).toBeInTheDocument();
    // Named by its title, described by its words.
    expect(screen.getByRole("alertdialog", { name: `Delete ${REF}?` })).toBe(
      dialog
    );
  });

  it("says 'the audio file and transcript' for one recording", async () => {
    const { dialog } = await openConfirm(1);
    expect(dialog).toHaveTextContent("the audio file and transcript for");
  });

  it("puts focus on Keep hearing first, so Enter does not delete", async () => {
    const { dialog } = await openConfirm();
    await waitFor(() =>
      expect(
        within(dialog).getByRole("button", { name: "Keep hearing" })
      ).toHaveFocus()
    );
  });

  it("Keep hearing closes it, deletes nothing and returns focus to the ⋯ button", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);
    const { user, dialog } = await openConfirm();
    await user.click(
      within(dialog).getByRole("button", { name: "Keep hearing" })
    );
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(fetchMock).not.toHaveBeenCalled();
    await waitFor(() => expect(trigger()).toHaveFocus());
  });

  it("Escape closes it and returns focus to the ⋯ button", async () => {
    const { user } = await openConfirm();
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    await waitFor(() => expect(trigger()).toHaveFocus());
  });

  it("deletes through DELETE /api/hearings/<id>, then goes to the hearing list", async () => {
    const fetchMock = vi
      .fn()
      .mockResolvedValue(new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", fetchMock);
    const { user, dialog } = await openConfirm();
    await user.click(
      within(dialog).getByRole("button", { name: "Delete hearing" })
    );
    await waitFor(() => expect(h.push).toHaveBeenCalledWith("/recording"));
    expect(fetchMock).toHaveBeenCalledWith(
      "/api/hearings/j1",
      expect.objectContaining({ method: "DELETE" })
    );
    expect(toastStore.getSnapshot().map((t) => String(t.message))).toContain(
      `"${REF}" deleted`
    );
  });

  // DIAAT-547 (gate B11): the page after a delete is the redesigned list with `redesign_hearings` on.
  it("goes to the redesigned Hearings list after a delete with redesign_hearings on", async () => {
    h.flags = { redesign_hearings: true };
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(new Response(null, { status: 204 }))
    );
    const { user, dialog } = await openConfirm();
    await user.click(
      within(dialog).getByRole("button", { name: "Delete hearing" })
    );
    await waitFor(() => expect(h.push).toHaveBeenCalledWith("/hearings"));
    expect(h.push).not.toHaveBeenCalledWith("/recording");
  });

  it("moves focus to the list's heading once the list has loaded", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(new Response(null, { status: 204 }))
    );
    const { user, dialog } = await openConfirm();
    await user.click(
      within(dialog).getByRole("button", { name: "Delete hearing" })
    );
    await waitFor(() => expect(h.push).toHaveBeenCalled());
    // The list page arrives: a new address and a heading in main.
    const main = document.createElement("main");
    main.innerHTML = '<h1 id="list-h1">Hearings</h1>';
    document.body.append(main);
    window.history.pushState({}, "", "/recording");
    const heading = document.getElementById("list-h1");
    await waitFor(() => expect(heading).toHaveFocus());
    main.remove();
    window.history.pushState({}, "", "/");
  });

  it("on a 502 says not every recording could be deleted, stays open and stays on the page", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(
        new Response(
          JSON.stringify({
            error:
              "Not every recording of this hearing could be deleted. Try again.",
          }),
          { status: 502 }
        )
      )
    );
    const { user, dialog } = await openConfirm();
    await user.click(
      within(dialog).getByRole("button", { name: "Delete hearing" })
    );
    expect(await within(dialog).findByRole("alert")).toHaveTextContent(
      "Not every recording of this hearing could be deleted. Try again."
    );
    expect(screen.getByRole("alertdialog")).toBeInTheDocument();
    expect(h.push).not.toHaveBeenCalled();
    // It can be tried again.
    expect(
      within(dialog).getByRole("button", { name: "Delete hearing" })
    ).toBeEnabled();
  });

  it("clears the message when the confirm is closed and opened again", async () => {
    vi.stubGlobal(
      "fetch",
      vi.fn().mockResolvedValue(new Response("{}", { status: 502 }))
    );
    const { user, dialog } = await openConfirm();
    await user.click(
      within(dialog).getByRole("button", { name: "Delete hearing" })
    );
    await within(dialog).findByRole("alert");
    await user.click(
      within(dialog).getByRole("button", { name: "Keep hearing" })
    );
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    await user.click(trigger());
    await user.click(
      await screen.findByRole("menuitem", { name: "Delete hearing…" })
    );
    const again = await screen.findByRole("alertdialog");
    expect(within(again).queryByRole("alert")).toBeNull();
  });
});

describe("HearingMenu: Delete hearing, hearing_records on (D4)", () => {
  async function openConfirm(opts: Parameters<typeof renderMenu>[0]) {
    renderMenu({ subject: "hearing", ...opts });
    const user = userEvent.setup();
    await user.click(trigger());
    await user.click(
      await screen.findByRole("menuitem", { name: "Delete hearing…" })
    );
    const dialog = await screen.findByRole("alertdialog");
    return { user, dialog };
  }
  const confirmDelete = (
    user: ReturnType<typeof userEvent.setup>,
    d: HTMLElement
  ) => user.click(within(d).getByRole("button", { name: "Delete hearing" }));

  it("a hearing with a day names the transcript, notes and decision draft, and that dictations are kept", async () => {
    const { dialog } = await openConfirm({ days: 1 });
    expect(dialog).toHaveTextContent(
      `This will permanently delete the audio file, transcript, notes and decision draft for “${REF}”, and every saved version of the decision. Dictations linked to it are kept. This cannot be undone.`
    );
  });

  it("a hearing with no recording day can be deleted from the workspace, with no audio named", async () => {
    h.perms = new Set(["hearing.own"]);
    const { dialog } = await openConfirm({ noDay: true });
    expect(dialog).toHaveTextContent(
      `This will permanently delete the notes and decision draft for “${REF}”`
    );
    expect(dialog.textContent).not.toMatch(/audio|transcript/);
  });

  it("offers no Delete without hearing.own for a hearing with no day", async () => {
    renderMenu({ subject: "hearing", noDay: true });
    expect(
      screen.queryByRole("button", { name: /More actions for/ })
    ).toBeNull();
  });

  it("deletes a hearing with no day through DELETE /api/hearing-records/<id> (204), then goes to the list", async () => {
    h.perms = new Set(["hearing.own"]);
    const fetchMock = vi
      .fn()
      .mockResolvedValue(new Response(null, { status: 204 }));
    vi.stubGlobal("fetch", fetchMock);
    const { user, dialog } = await openConfirm({ noDay: true });
    await confirmDelete(user, dialog);
    await waitFor(() => expect(h.push).toHaveBeenCalledWith("/recording"));
    expect(String(fetchMock.mock.calls[0][0])).toMatch(
      /\/api\/hearing-records\/j1$/
    );
    expect(fetchMock.mock.calls[0][1]).toMatchObject({ method: "DELETE" });
    expect(
      fetchMock.mock.calls.some(([url]) =>
        String(url).includes("/api/hearings/")
      )
    ).toBe(false);
  });

  it("a 502 shows the retry message, stays open and stays on the page", async () => {
    h.perms = new Set(["hearing.own"]);
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValue(
          new Response(JSON.stringify({ detail: "x" }), { status: 502 })
        )
    );
    const { user, dialog } = await openConfirm({ noDay: true });
    await confirmDelete(user, dialog);
    expect(await within(dialog).findByRole("alert")).toHaveTextContent(
      "Not every recording of this hearing could be deleted. Try again."
    );
    expect(h.push).not.toHaveBeenCalled();
  });

  it("a 404 is not reported as deleted", async () => {
    h.perms = new Set(["hearing.own"]);
    vi.stubGlobal(
      "fetch",
      vi
        .fn()
        .mockResolvedValue(
          new Response(JSON.stringify({ detail: "no" }), { status: 404 })
        )
    );
    const { user, dialog } = await openConfirm({ noDay: true });
    await confirmDelete(user, dialog);
    expect(await within(dialog).findByRole("alert")).toHaveTextContent(
      "nothing was deleted"
    );
    expect(h.push).not.toHaveBeenCalled();
    expect(toastStore.getSnapshot()).toHaveLength(0);
  });
});

describe("HearingMenu: the live dictation", () => {
  it("offers the discard action it is given, last, and asks in a named confirm", async () => {
    const onClick = vi.fn();
    renderMenu({
      subject: "current",
      extras: { discardAction: { label: "Discard this dictation", onClick } },
    });
    const user = userEvent.setup();
    await user.click(trigger());
    const menu = await screen.findByRole("menu");
    expect(names(menu)).toEqual(["Discard this dictation"]);
    await user.click(
      within(menu).getByRole("menuitem", { name: "Discard this dictation" })
    );
    const dialog = await screen.findByRole("alertdialog");
    expect(
      screen.getByRole("alertdialog", { name: "Discard this dictation?" })
    ).toBe(dialog);
    expect(dialog).toHaveTextContent(
      "It will be deleted now. You can't get it back."
    );
    expect(
      within(dialog).getByRole("button", { name: "Keep it" })
    ).toBeInTheDocument();
    expect(onClick).not.toHaveBeenCalled();
    await user.click(within(dialog).getByRole("button", { name: "Discard" }));
    await waitFor(() => expect(onClick).toHaveBeenCalledOnce());
  });

  it("does not offer Delete hearing or Add a recording for it", async () => {
    h.multiDay = true;
    renderMenu({
      subject: "current",
      extras: {
        discardAction: { label: "Discard this dictation", onClick: vi.fn() },
      },
    });
    await userEvent.click(trigger());
    const menu = await screen.findByRole("menu");
    expect(names(menu)).toEqual(["Discard this dictation"]);
  });

  it("keeps the confirm open when the discard fails", async () => {
    const onClick = vi.fn().mockRejectedValue(new Error("no"));
    renderMenu({
      subject: "current",
      extras: { discardAction: { label: "Discard this dictation", onClick } },
    });
    const user = userEvent.setup();
    await user.click(trigger());
    await user.click(
      await screen.findByRole("menuitem", { name: "Discard this dictation" })
    );
    const dialog = await screen.findByRole("alertdialog");
    await user.click(within(dialog).getByRole("button", { name: "Discard" }));
    await waitFor(() => expect(onClick).toHaveBeenCalled());
    expect(screen.getByRole("alertdialog")).toBeInTheDocument();
  });
});
