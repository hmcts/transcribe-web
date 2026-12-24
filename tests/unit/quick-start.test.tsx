import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MeResponse } from "@/lib/access/types";
import { type ShippedScreens, shippedScreensFrom } from "@/lib/help-screens";
import { ME } from "../access-helpers";

// content-4 (DIAAT-567c, S-1.7): the Quick start steps follow the shipped screens, the
// role and the dictation flag; the card works from the keyboard and says the step once.

let persona: MeResponse = ME.judge;
let screens: ShippedScreens;

const NONE: ShippedScreens = {
  hearings: false,
  details: false,
  notes: false,
  transcript: false,
  decision: false,
  ask: false,
};
const ALL: ShippedScreens = {
  hearings: true,
  details: true,
  notes: true,
  transcript: true,
  decision: true,
  ask: false,
};

vi.mock("@/providers/access", async () =>
  (await import("../access-helpers")).mockAccessModule(() => persona)
);
vi.mock("@/providers/jurisdiction", () => ({
  useJurisdiction: () => ({ resolved: true, hasHearingRecordings: true }),
}));
vi.mock("@/lib/help-screens", async () => ({
  ...(await vi.importActual<typeof import("@/lib/help-screens")>(
    "@/lib/help-screens"
  )),
  useShippedScreens: () => screens,
}));

import { QUICK_START_STEPS, QuickStart } from "@/components/help/quick-start";
import { LiveRegions } from "@/components/shell/live-regions";
import { ANNOUNCE_DELAY_MS } from "@/lib/announce";

function mount() {
  return render(
    <>
      <LiveRegions />
      <QuickStart />
    </>
  );
}

const next = () => screen.getByRole("button", { name: "Next" });
const previous = () => screen.getByRole("button", { name: "Previous" });
const status = () => document.getElementById("sr-status");
const stepHeading = () => screen.getByRole("heading", { level: 3 });

/** Let the announcer's delayed write land. */
async function flushAnnouncement() {
  await act(async () => {
    await new Promise((resolve) => setTimeout(resolve, ANNOUNCE_DELAY_MS + 20));
  });
}

beforeEach(() => {
  persona = ME.judge;
  screens = ALL;
});
afterEach(() => vi.unstubAllEnvs());

describe("which steps are shown", () => {
  it("is not drawn while no redesigned screen has shipped", () => {
    screens = NONE;
    mount();
    expect(screen.queryByRole("region", { name: "Quick start" })).toBeNull();
    expect(screen.queryByText(/Step \d of \d/)).toBeNull();
  });

  it("shows five steps for a judge when every screen has shipped", () => {
    mount();
    expect(screen.getByRole("region", { name: "Quick start" })).toBeTruthy();
    expect(
      screen.getByRole("heading", { level: 2, name: "Quick start" })
    ).toBeTruthy();
    expect(screen.getByText("Step 1 of 5")).toBeTruthy();
    expect(stepHeading().textContent).toBe("1. Start a new hearing");
  });

  it("leaves out a step whose screen has not shipped, and renumbers", async () => {
    screens = { ...ALL, details: false };
    mount();
    expect(screen.getByText("Step 1 of 4")).toBeTruthy();
    const user = userEvent.setup();
    const seen = [stepHeading().textContent];
    for (let i = 0; i < 3; i++) {
      await user.click(next());
      seen.push(stepHeading().textContent);
    }
    expect(seen).toEqual([
      "1. Start a new hearing",
      "2. Dictate",
      "3. Check the decision",
      "4. Download",
    ]);
  });

  it("is hidden with fewer than three steps", () => {
    // hearings + notes = two steps.
    screens = { ...NONE, hearings: true, notes: true };
    mount();
    expect(screen.queryByRole("region", { name: "Quick start" })).toBeNull();
  });

  it("shows three steps when exactly three apply (no Decision tab: D33)", () => {
    screens = { ...ALL, decision: false };
    mount();
    expect(screen.getByText("Step 1 of 3")).toBeTruthy();
  });

  it("drops the dictation steps where dictation is switched off (D34)", () => {
    vi.stubEnv("NEXT_PUBLIC_DICTATION_ENABLED", "false");
    // Only "Start a new hearing" remains: not enough for a card.
    mount();
    expect(screen.queryByRole("region", { name: "Quick start" })).toBeNull();
  });

  it("drops the steps a role cannot use: an administrator sees no card", () => {
    persona = ME.jurisdictionAdministrator;
    mount();
    expect(screen.queryByRole("region", { name: "Quick start" })).toBeNull();
  });

  it("gates each step on its own screen", () => {
    const ids = (s: ShippedScreens) =>
      QUICK_START_STEPS.filter((step) =>
        step.show({
          can: (p) => ME.judge.permissions.includes(p),
          dictationEnabled: true,
          resolved: true,
          hasHearingRecordings: true,
          screens: s,
        })
      ).map((step) => step.id);
    expect(ids(NONE)).toEqual([]);
    expect(ids({ ...NONE, hearings: true })).toEqual(["start"]);
    expect(ids({ ...NONE, details: true })).toEqual(["details"]);
    expect(ids({ ...NONE, notes: true })).toEqual(["dictate"]);
    expect(ids({ ...NONE, decision: true })).toEqual(["check", "download"]);
  });

  it("shows the card from the real screen flags: five steps with every flag on, none with all off", () => {
    const stepIds = (flag: (name: string) => boolean) =>
      QUICK_START_STEPS.filter((step) =>
        step.show({
          can: (p) => ME.judge.permissions.includes(p),
          dictationEnabled: true,
          resolved: true,
          hasHearingRecordings: true,
          screens: shippedScreensFrom(flag),
        })
      ).map((step) => step.id);
    expect(stepIds(() => false)).toEqual([]);
    expect(stepIds(() => true)).toEqual([
      "start",
      "details",
      "dictate",
      "check",
      "download",
    ]);
    // The workspace without the Decision tab (D33): three steps, so the card still draws.
    const on = new Set(["redesign_hearings", "hearing_workspace"]);
    expect(stepIds((n) => on.has(n))).toEqual(["start", "details", "dictate"]);
  });

  it("names buttons that exist on both Today and Hearings", () => {
    const start = QUICK_START_STEPS.find((step) => step.id === "start");
    expect(start?.text).toMatch(/“Dictate a decision” or “New hearing”/);
  });

  it("uses the prototype's five steps and copy", () => {
    expect(QUICK_START_STEPS.map((step) => step.title)).toEqual([
      "Start a new hearing",
      "Answer the questions",
      "Dictate",
      "Check the decision",
      "Download",
    ]);
    // Never claims a lock: Issued locks nothing in phase 1 (D28).
    for (const step of QUICK_START_STEPS) {
      expect(step.text).not.toMatch(/lock/i);
      expect(step.claims.every((claim) => claim.tag === "S")).toBe(true);
    }
  });
});

describe("the stepper", () => {
  it("starts on step 1 with Previous not operable", () => {
    mount();
    expect((previous() as HTMLButtonElement).disabled).toBe(true);
    expect((next() as HTMLButtonElement).disabled).toBe(false);
  });

  it("changes step with Tab to Next and Enter, and Space", async () => {
    const user = userEvent.setup();
    mount();
    await user.tab();
    expect(document.activeElement).toBe(next());
    await user.keyboard("{Enter}");
    expect(screen.getByText("Step 2 of 5")).toBeTruthy();
    expect(stepHeading().textContent).toBe("2. Answer the questions");
    expect(
      screen.getByText(/In Details, answer the template’s questions/)
    ).toBeTruthy();
    await user.keyboard(" ");
    expect(stepHeading().textContent).toBe("3. Dictate");
  });

  it("goes back with Previous", async () => {
    const user = userEvent.setup();
    mount();
    await user.click(next());
    await user.click(previous());
    expect(screen.getByText("Step 1 of 5")).toBeTruthy();
    expect((previous() as HTMLButtonElement).disabled).toBe(true);
  });

  it("keeps focus on Next while it stays enabled", async () => {
    const user = userEvent.setup();
    mount();
    await user.click(next());
    expect(document.activeElement).toBe(next());
  });

  it("moves focus to Previous when Next disables on the last step", async () => {
    const user = userEvent.setup();
    mount();
    for (let i = 0; i < 4; i++) await user.click(next());
    expect(screen.getByText("Step 5 of 5")).toBeTruthy();
    expect((next() as HTMLButtonElement).disabled).toBe(true);
    expect(document.activeElement).toBe(previous());
    expect(document.activeElement).not.toBe(document.body);
  });

  it("moves focus to Next when Previous disables on the first step", async () => {
    const user = userEvent.setup();
    mount();
    await user.click(next());
    await user.click(previous());
    expect((previous() as HTMLButtonElement).disabled).toBe(true);
    expect(document.activeElement).toBe(next());
  });

  it("keeps focus on Previous while it stays enabled", async () => {
    const user = userEvent.setup();
    mount();
    await user.click(next());
    await user.click(next());
    await user.click(previous());
    expect(screen.getByText("Step 2 of 5")).toBeTruthy();
    expect(document.activeElement).toBe(previous());
  });

  it("fills the progress bars up to the current step, and hides them from assistive technology", async () => {
    const user = userEvent.setup();
    const { container } = mount();
    const list = container.querySelector("ol") as HTMLOListElement;
    expect(list.getAttribute("aria-hidden")).toBe("true");
    const filled = () =>
      [...list.querySelectorAll("li")].map((li) => li.dataset.filled);
    expect(filled()).toEqual(["true", "false", "false", "false", "false"]);
    await user.click(next());
    await user.click(next());
    expect(filled()).toEqual(["true", "true", "true", "false", "false"]);
  });

  it("does not animate the bars", () => {
    const { container } = mount();
    for (const li of container.querySelectorAll("ol li"))
      expect(li.className).not.toMatch(/transition|animate/);
  });

  it("keeps the step in component state only", async () => {
    const user = userEvent.setup();
    const { unmount } = mount();
    await user.click(next());
    unmount();
    mount();
    expect(screen.getByText("Step 1 of 5")).toBeTruthy();
  });

  it("stays on a step that exists if the steps shrink under it", async () => {
    const user = userEvent.setup();
    const { rerender } = mount();
    for (let i = 0; i < 4; i++) await user.click(next());
    screens = { ...ALL, decision: false };
    rerender(
      <>
        <LiveRegions />
        <QuickStart />
      </>
    );
    expect(screen.getByText("Step 3 of 3")).toBeTruthy();
    expect(stepHeading().textContent).toBe("3. Dictate");
  });
});

describe("the announcement", () => {
  it("says nothing on first render", async () => {
    mount();
    await flushAnnouncement();
    expect(status()?.textContent).toBe("");
  });

  it("says the new step once, politely, after each change", async () => {
    const user = userEvent.setup();
    mount();
    await user.click(next());
    await flushAnnouncement();
    expect(status()?.textContent).toBe("Step 2 of 5: Answer the questions");
    await user.click(next());
    await flushAnnouncement();
    expect(status()?.textContent).toBe("Step 3 of 5: Dictate");
    await user.click(previous());
    await flushAnnouncement();
    expect(status()?.textContent).toBe("Step 2 of 5: Answer the questions");
    expect(status()?.getAttribute("aria-live")).toBe("polite");
  });

  it("does not make the counter a live region, so the step is not spoken twice", () => {
    mount();
    const counter = screen.getByText("Step 1 of 5");
    expect(
      counter.closest("[aria-live], [role=status], [role=alert]")
    ).toBeNull();
    const card = screen.getByRole("region", { name: "Quick start" });
    expect(
      card.querySelectorAll("[aria-live], [role=status], [role=alert]")
    ).toHaveLength(0);
    // The one live region on the page is the shell's.
    expect(document.querySelectorAll("[role=status]")).toHaveLength(1);
  });

  it("does not announce when a press changes nothing", async () => {
    const user = userEvent.setup();
    mount();
    // Disabled: a click does nothing and says nothing.
    await user.click(previous());
    await flushAnnouncement();
    expect(status()?.textContent).toBe("");
  });
});

describe("targets and names", () => {
  it("has two buttons of the small size, named Previous and Next", () => {
    mount();
    const buttons = screen.getAllByRole("button");
    expect(buttons.map((b) => b.textContent)).toEqual(["Previous", "Next"]);
    for (const b of buttons) expect(b.getAttribute("type")).toBe("button");
  });
});
