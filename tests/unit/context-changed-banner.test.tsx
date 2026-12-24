import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import {
  ContextChangedBanner,
  ContextChangedNotice,
} from "@/components/access/context-changed-banner";

// DIAAT-565a: "Changed in another tab". The live bar is kept word for word while
// `redesign_shell` is off; the redesigned notice has the amber look, the same `alert` role and
// the new sentence. Neither reloads by itself: `window.location.reload()` runs on the button.

const reload = vi.fn();
function stubReload() {
  reload.mockReset();
  vi.stubGlobal("location", { ...window.location, reload });
}
afterEach(() => vi.unstubAllGlobals());

describe("ContextChangedBanner (the live bar, redesign_shell off)", () => {
  it("keeps the live words, role and button", () => {
    render(<ContextChangedBanner />);

    const alert = screen.getByRole("alert");
    expect(alert.textContent).toContain(
      "Where or as what you work was changed in another tab, so this tab is out of date and its changes are not being saved. Reload to continue in the new one."
    );
    expect(
      screen.getByRole("button", { name: "Reload this tab" })
    ).toBeTruthy();
  });

  it("sits at the bottom edge, or above the /record footer by the height it publishes (--dock-h)", () => {
    render(<ContextChangedBanner />);
    const alert = screen.getByRole("alert");
    // Never a fixed `bottom-0`: that would cover Record and Submit on /record.
    expect(alert.className).not.toContain("bottom-0");
    expect(alert.style.bottom).toBe("var(--dock-h, 0px)");
  });

  it("reloads the document only when the button is used", async () => {
    stubReload();
    render(<ContextChangedBanner />);
    expect(reload).not.toHaveBeenCalled();

    await userEvent.click(
      screen.getByRole("button", { name: "Reload this tab" })
    );

    expect(reload).toHaveBeenCalledTimes(1);
  });
});

describe("ContextChangedNotice (redesign_shell on)", () => {
  it("is an amber notice that stays an alert: its changes are not being saved", () => {
    render(<ContextChangedNotice />);

    const alert = screen.getByRole("alert");
    expect(alert.getAttribute("data-variant")).toBe("amber");
    expect(alert.textContent).toContain(
      "You changed jurisdiction or role in another tab. This tab is out of date and its changes are not being saved. Reload this tab to carry on there."
    );
  });

  it("does not say the work is saved (the API refuses this tab's writes)", () => {
    render(<ContextChangedNotice />);

    expect(screen.getByRole("alert").textContent).not.toMatch(
      /work here is saved|is saved|not lost/i
    );
  });

  it("has an icon that is hidden from assistive technology", () => {
    render(<ContextChangedNotice />);

    const icon = screen
      .getByRole("alert")
      .querySelector('[data-slot="notice-icon"]');
    expect(icon?.getAttribute("aria-hidden")).toBe("true");
  });

  it("offers Reload this tab, which reloads the document (not router.refresh)", async () => {
    stubReload();
    render(<ContextChangedNotice />);
    expect(reload).not.toHaveBeenCalled();

    await userEvent.click(
      screen.getByRole("button", { name: "Reload this tab" })
    );

    expect(reload).toHaveBeenCalledTimes(1);
  });
});
