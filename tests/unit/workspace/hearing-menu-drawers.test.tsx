import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";

// DIAAT-556 (workspace-8): the header's ⋯ menu opens the About this recording and History drawers,
// and focus comes back to the button that opened the menu.

const h = vi.hoisted(() => ({ persona: null as unknown }));
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
}));
vi.mock("@/providers/runtime-flags", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/providers/runtime-flags")>()),
  useMultiDayHearings: () => false,
  useTranscriptExport: () => false,
}));
vi.mock("@/providers/access", async () =>
  (await import("../../access-helpers")).mockAccessModule(
    () => h.persona as MeResponse
  )
);

import { HearingMenu } from "@/components/workspace/hearing-menu";
import type { MeResponse } from "@/lib/access/types";
import { ME } from "../../access-helpers";
import { hearingOf } from "../../recording/unit/hearing-fixtures";
import { DrawersInWorkspace, dayJob } from "./drawers-harness";
import "./dom-matchers";

beforeEach(() => {
  h.persona = ME.judge;
  vi.stubGlobal(
    "fetch",
    vi.fn().mockResolvedValue(
      new Response(JSON.stringify({ items: [], total: 0 }), {
        headers: { "Content-Type": "application/json" },
      })
    )
  );
  Element.prototype.scrollIntoView = vi.fn();
});

const trigger = () =>
  screen.getByRole("button", { name: /More actions for/, hidden: true });

function renderMenu() {
  const hearing = hearingOf([dayJob("day-1")]);
  return render(
    <DrawersInWorkspace hearing={hearing}>
      <HearingMenu
        hearingId={hearing.id}
        subject="recording"
        reference={hearing.caseReference}
        hearing={hearing}
      />
    </DrawersInWorkspace>
  );
}

describe("the actions menu and the drawers", () => {
  it("offers About this recording and History, before Delete", async () => {
    renderMenu();
    await userEvent.click(trigger());
    const menu = await screen.findByRole("menu");
    expect(
      within(menu)
        .getAllByRole("menuitem")
        .map((item) => item.textContent?.trim())
    ).toEqual(["About this recording", "History", "Delete hearing…"]);
  });

  it("opens About this recording from the menu, and Escape returns focus to the menu button", async () => {
    renderMenu();
    const user = userEvent.setup();
    await user.click(trigger());
    await user.click(
      await screen.findByRole("menuitem", { name: "About this recording" })
    );
    const drawer = await screen.findByRole("dialog", {
      name: "About this recording",
    });
    expect(
      within(drawer).getByRole("heading", { name: "About this recording" })
    ).toHaveFocus();
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(trigger()).toHaveFocus();
  });

  it("opens History from the menu with the keyboard, and Escape returns focus to the menu button", async () => {
    renderMenu();
    const user = userEvent.setup();
    trigger().focus();
    await user.keyboard("{Enter}");
    await screen.findByRole("menu");
    await user.click(await screen.findByRole("menuitem", { name: "History" }));
    await screen.findByRole("dialog", { name: "History of this hearing" });
    await user.keyboard("{Escape}");
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    expect(trigger()).toHaveFocus();
  });
});
