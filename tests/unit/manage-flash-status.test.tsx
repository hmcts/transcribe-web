import { render, screen } from "@testing-library/react";
import { StrictMode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { FlashStatus } from "@/components/manage/flash-status";
import { FLASH_MS, setFlash, takeFlash } from "@/lib/manage/flash";

// manageother-17: a save that ends by moving to another page leaves its message for that page,
// so the words of the toast also stay on the page (D24).

const SSCS = "/manage/jurisdictions/SSCS";

beforeEach(() => {
  takeFlash("");
});

describe("FlashStatus", () => {
  it("shows the message left for the page in a status, once", async () => {
    setFlash("SSCS added as a Draft. Appoint its administrators next.", SSCS);
    const { unmount } = render(<FlashStatus at={SSCS} />);
    expect((await screen.findByRole("status")).textContent).toBe(
      "SSCS added as a Draft. Appoint its administrators next."
    );
    unmount();
    // Taken: a second visit to the page does not repeat it.
    render(<FlashStatus at={SSCS} />);
    expect(screen.getByRole("status").textContent).toBe("");
  });

  it("keeps the message through Strict Mode's second effect run", async () => {
    setFlash("ET added as a Draft. Appoint its administrators next.", SSCS);
    render(
      <StrictMode>
        <FlashStatus at={SSCS} />
      </StrictMode>
    );
    expect((await screen.findByRole("status")).textContent).toContain(
      "ET added"
    );
  });

  it("never shows a message left for another page, there or later on its own page", () => {
    setFlash("The redesign is now on.", "/manage/flags");
    render(<FlashStatus at={SSCS} />);
    expect(screen.getByRole("status").textContent).toBe("");
    expect(takeFlash("/manage/flags")).toBeNull();
  });

  it("drops a message nobody came for in time", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      setFlash("ET added as a Draft.", SSCS);
      vi.setSystemTime(Date.now() + FLASH_MS + 1);
      expect(takeFlash(SSCS)).toBeNull();
    } finally {
      vi.useRealTimers();
    }
  });

  it("is an empty status when there is nothing to say", () => {
    render(<FlashStatus at={SSCS} />);
    expect(screen.getByRole("status").textContent).toBe("");
  });
});
