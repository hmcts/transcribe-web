import { act, render, renderHook, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { LiveRegions } from "@/components/shell/live-regions";
import { OfflineBanner } from "@/components/states/offline-banner";
import { StatusBanners } from "@/components/states/status-banners";
import { useOnlineStatus } from "@/hooks/use-online-status";
import { ANNOUNCE_DELAY_MS } from "@/lib/announce";

// DIAAT-565a: "Offline". Not in the prototype or a ticket: marked for design review.

const access = vi.hoisted(() => ({
  value: { stale: false, sessionEnded: false },
}));
vi.mock("@/providers/access", () => ({ useAccess: () => access.value }));

function setOnline(online: boolean) {
  vi.spyOn(window.navigator, "onLine", "get").mockReturnValue(online);
}
function fire(type: "online" | "offline") {
  act(() => {
    window.dispatchEvent(new Event(type));
  });
}

beforeEach(() => {
  access.value = { stale: false, sessionEnded: false };
  setOnline(true);
  vi.stubEnv("NEXT_PUBLIC_REDESIGN", "true");
});
afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  vi.useRealTimers();
  document.documentElement.style.removeProperty("--banner-bottom-h");
});

describe("useOnlineStatus", () => {
  it("starts from navigator.onLine and follows the online and offline events", () => {
    setOnline(false);
    const { result } = renderHook(() => useOnlineStatus());
    expect(result.current).toBe(false);

    setOnline(true);
    fire("online");
    expect(result.current).toBe(true);

    setOnline(false);
    fire("offline");
    expect(result.current).toBe(false);
  });

  it("stops listening when it unmounts", () => {
    const remove = vi.spyOn(window, "removeEventListener");
    const { unmount } = renderHook(() => useOnlineStatus());

    unmount();

    expect(remove).toHaveBeenCalledWith("online", expect.any(Function));
    expect(remove).toHaveBeenCalledWith("offline", expect.any(Function));
  });
});

describe("OfflineBanner", () => {
  it("is an amber status (not an alert) with the words and an icon", () => {
    render(<OfflineBanner />);

    const status = screen.getByRole("status");
    expect(status.getAttribute("data-variant")).toBe("amber");
    expect(status.textContent).toContain("You’re offline.");
    expect(status.textContent).toContain(
      "Changes can’t be saved until your connection is back."
    );
    expect(screen.queryByRole("alert")).toBeNull();
    expect(
      status
        .querySelector('[data-slot="notice-icon"]')
        ?.getAttribute("aria-hidden")
    ).toBe("true");
  });

  it("claims nothing is kept safe and offers no action that blocks anything", () => {
    render(<OfflineBanner />);

    expect(screen.getByRole("status").textContent).not.toMatch(
      /saved locally|kept|safe|restore/i
    );
    expect(screen.queryByRole("button")).toBeNull();
  });
});

describe("StatusBanners: offline", () => {
  it("shows the offline banner while offline and removes it on online, saying so", () => {
    vi.useFakeTimers();
    render(
      <>
        <LiveRegions />
        <StatusBanners />
      </>
    );
    expect(screen.queryByTestId("offline-banner")).toBeNull();

    setOnline(false);
    fire("offline");
    expect(screen.getByTestId("offline-banner")).toBeTruthy();

    setOnline(true);
    fire("online");
    expect(screen.queryByTestId("offline-banner")).toBeNull();
    act(() => {
      vi.advanceTimersByTime(ANNOUNCE_DELAY_MS + 1);
    });
    expect(document.getElementById("sr-status")?.textContent).toBe(
      "You’re back online."
    );
  });

  it("tells a screen reader when the connection goes (the banner arrives already filled)", () => {
    vi.useFakeTimers();
    render(
      <>
        <LiveRegions />
        <StatusBanners />
      </>
    );

    setOnline(false);
    fire("offline");
    act(() => {
      vi.advanceTimersByTime(ANNOUNCE_DELAY_MS + 1);
    });

    expect(document.getElementById("sr-status")?.textContent).toBe(
      "You’re offline. Changes can’t be saved until your connection is back."
    );
  });

  it("does not announce 'back online' when the page opened online", () => {
    vi.useFakeTimers();
    render(
      <>
        <LiveRegions />
        <StatusBanners />
      </>
    );
    act(() => {
      vi.advanceTimersByTime(ANNOUNCE_DELAY_MS + 1);
    });

    expect(document.getElementById("sr-status")?.textContent).toBe("");
  });

  it("is shown at once when the page opens offline", () => {
    setOnline(false);
    render(<StatusBanners />);

    expect(screen.getByTestId("offline-banner")).toBeTruthy();
  });

  it("is not shown with redesign_shell off", () => {
    vi.stubEnv("NEXT_PUBLIC_REDESIGN", "false");
    setOnline(false);
    render(<StatusBanners />);

    expect(screen.queryByTestId("offline-banner")).toBeNull();
    expect(screen.queryByRole("status")).toBeNull();
  });
});

describe("StatusBanners: the stack", () => {
  it("renders nothing when there is nothing to say", () => {
    const { container } = render(<StatusBanners />);

    expect(container.firstChild).toBeNull();
  });

  it("is one stack fixed above the dictation dock, with each banner's own role", () => {
    access.value = { stale: true, sessionEnded: true };
    setOnline(false);
    render(<StatusBanners />);

    const stack = document.querySelector(
      '[data-slot="status-banners"]'
    ) as HTMLElement;
    expect(stack.style.bottom).toBe("var(--dock-h, 0px)");
    expect(stack.className).toContain("fixed");
    expect(stack.className).toContain("z-[110]");
    // A border in the text colour keeps each banner's edge in forced-colours mode, where the tint
    // and the shadow are dropped.
    expect(stack.className).toContain("[&>*]:border");
    expect(stack.className).toContain("[&>*]:border-current");
    expect(stack.querySelectorAll('[data-slot="notice"]')).toHaveLength(3);
    expect(
      screen.getByTestId("context-changed-banner").getAttribute("role")
    ).toBe("alert");
    expect(
      screen.getByTestId("session-ended-banner").getAttribute("role")
    ).toBe("alert");
    expect(screen.getByTestId("offline-banner").getAttribute("role")).toBe(
      "status"
    );
  });

  it("publishes its height as --banner-bottom-h and takes it away with the last banner", () => {
    const original = Element.prototype.getBoundingClientRect;
    Element.prototype.getBoundingClientRect = () =>
      ({ height: 87.4 }) as DOMRect;
    try {
      access.value = { stale: false, sessionEnded: true };
      const { rerender, unmount } = render(<StatusBanners />);
      const root = document.documentElement;
      expect(root.style.getPropertyValue("--banner-bottom-h")).toBe("88px");

      access.value = { stale: false, sessionEnded: false };
      rerender(<StatusBanners />);
      expect(root.style.getPropertyValue("--banner-bottom-h")).toBe("");

      access.value = { stale: true, sessionEnded: false };
      rerender(<StatusBanners />);
      expect(root.style.getPropertyValue("--banner-bottom-h")).toBe("88px");
      unmount();
      expect(root.style.getPropertyValue("--banner-bottom-h")).toBe("");
    } finally {
      Element.prototype.getBoundingClientRect = original;
    }
  });

  it("with redesign_shell off shows only today's bar for the other-tab case", () => {
    vi.stubEnv("NEXT_PUBLIC_REDESIGN", "false");
    access.value = { stale: true, sessionEnded: true };
    setOnline(false);
    render(<StatusBanners />);

    expect(screen.getByRole("alert").textContent).toContain(
      "Where or as what you work was changed in another tab"
    );
    expect(screen.queryByTestId("session-ended-banner")).toBeNull();
    expect(screen.queryByTestId("offline-banner")).toBeNull();
    expect(document.querySelector('[data-slot="status-banners"]')).toBeNull();
  });
});
