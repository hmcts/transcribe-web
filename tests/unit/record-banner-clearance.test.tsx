import { render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import RecordPage from "@/app/record/page";
import { StatusBanners } from "@/components/states/status-banners";
import { ToastHost } from "@/components/ui/toast-host";

// DIAAT-547 gate (B11): on /record the status banners (offline, signed out, changed in another
// tab) and the toasts are fixed to the bottom of the screen, where the footer's record/stop
// control and Copy/Submit are. The page publishes its footer's height as --dock-h so they stack
// above it. jsdom has no layout, so the footer's height is a stubbed measurement and "does not
// overlap" is the banner's resolved bottom edge being at or above the footer's top.

const FOOTER_HEIGHT = 64;

const access = vi.hoisted(() => ({
  value: { stale: false, sessionEnded: false },
}));
vi.mock("@/providers/access", () => ({ useAccess: () => access.value }));

vi.mock("@/providers/jurisdiction", async () =>
  (await import("../jurisdiction-helpers")).mockJurisdictionModule(() => "IAC")
);
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn() }),
  useSearchParams: () => new URLSearchParams("mode=mic"),
}));
vi.mock("@/hooks/use-media-query", () => ({ useMediaQuery: () => true }));
vi.mock("@/providers/user-settings", () => ({
  useUserSettings: () => ({
    user: null,
    loading: false,
    updateUserSettings: vi.fn(),
  }),
}));
vi.mock("@/components/editor/tiptap-editor", () => ({
  default: () => <div>Notes editor</div>,
}));
vi.mock("@/components/audio/dictation", () => ({
  SpeechDemo: () => <div>Transcript area</div>,
}));
vi.mock("@/lib/templates-api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/templates-api")>()),
  fetchAvailableTemplates: vi.fn().mockResolvedValue([]),
}));
vi.mock("@/lib/auth-utils", () => ({
  getAuthToken: vi.fn().mockResolvedValue(null),
}));
vi.mock("@/lib/analytics", () => ({ track: vi.fn() }));
vi.mock("@/providers/transcripts", () => ({
  useTranscripts: () => ({ setIsRecording: vi.fn() }),
}));
vi.mock("@/lib/live-draft-api", () => ({
  getLiveDraft: vi.fn().mockResolvedValue(null),
  putLiveDraft: vi.fn().mockResolvedValue(undefined),
  deleteLiveDraft: vi.fn().mockResolvedValue(undefined),
}));

const root = () => document.documentElement;

/** The px a `var(--x, 0px)` bottom resolves to on <html>, as the browser would. */
function resolvedBottomPx(value: string): number {
  const match = /^var\((--[\w-]+),\s*0px\)$/.exec(value);
  if (!match) return Number.parseFloat(value);
  return Number.parseFloat(root().style.getPropertyValue(match[1]) || "0");
}

beforeEach(() => {
  access.value = { stale: false, sessionEnded: false };
  vi.spyOn(window.navigator, "onLine", "get").mockReturnValue(false);
  vi.spyOn(HTMLElement.prototype, "getBoundingClientRect").mockImplementation(
    function (this: HTMLElement) {
      return {
        height: this.tagName === "FOOTER" ? FOOTER_HEIGHT : 40,
      } as DOMRect;
    }
  );
  vi.stubEnv("NEXT_PUBLIC_REDESIGN", "true");
});

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllEnvs();
  root().style.removeProperty("--dock-h");
  root().style.removeProperty("--banner-bottom-h");
});

describe("/record: status banners and toasts clear the control bar", () => {
  it("publishes the footer's height as --dock-h, so the banner stack sits above the footer, not over it", () => {
    render(
      <>
        <StatusBanners />
        <RecordPage />
      </>
    );

    const footer = screen
      .getByRole("button", { name: "Start recording" })
      .closest("footer") as HTMLElement;
    expect(footer).toBeTruthy();
    expect(root().style.getPropertyValue("--dock-h")).toBe(
      `${FOOTER_HEIGHT}px`
    );

    const stack = document.querySelector(
      '[data-slot="status-banners"]'
    ) as HTMLElement;
    expect(stack).toBeTruthy();
    // The stack's bottom edge is at least the footer's height up from the screen's bottom.
    expect(resolvedBottomPx(stack.style.bottom)).toBeGreaterThanOrEqual(
      FOOTER_HEIGHT
    );
  });

  it("does the same for the signed-out and changed-in-another-tab banners", () => {
    access.value = { stale: true, sessionEnded: true };
    render(
      <>
        <StatusBanners />
        <RecordPage />
      </>
    );

    const stack = document.querySelector(
      '[data-slot="status-banners"]'
    ) as HTMLElement;
    expect(stack.querySelectorAll('[data-slot="notice"]')).toHaveLength(3);
    expect(resolvedBottomPx(stack.style.bottom)).toBeGreaterThanOrEqual(
      FOOTER_HEIGHT
    );
  });

  it("lifts the toast container by the same height", () => {
    render(
      <>
        <ToastHost />
        <RecordPage />
      </>
    );

    expect(document.getElementById("toasts")?.className).toContain(
      "var(--dock-h,0px)"
    );
    expect(root().style.getPropertyValue("--dock-h")).toBe(
      `${FOOTER_HEIGHT}px`
    );
  });

  it("takes the height off again when the page goes", () => {
    const { unmount } = render(<RecordPage />);
    expect(root().style.getPropertyValue("--dock-h")).toBe(
      `${FOOTER_HEIGHT}px`
    );

    unmount();

    expect(root().style.getPropertyValue("--dock-h")).toBe("");
  });

  it("with redesign_shell off still publishes the footer's height, so toasts clear Start/Pause, Copy and Submit, and the old bar is where it was", () => {
    vi.stubEnv("NEXT_PUBLIC_REDESIGN", "false");
    access.value = { stale: true, sessionEnded: false };
    render(
      <>
        <StatusBanners />
        <ToastHost />
        <RecordPage />
      </>
    );

    expect(root().style.getPropertyValue("--dock-h")).toBe(
      `${FOOTER_HEIGHT}px`
    );
    // The toast container's bottom is lifted by the same height whatever the flag.
    expect(document.getElementById("toasts")?.className).toContain(
      "var(--dock-h,0px)"
    );
    // The old bar is still fixed to the bottom edge, and now sits above that footer: its
    // `bottom` is the published height, so it cannot cover Record or Submit.
    const bar = screen
      .getAllByRole("alert")
      .find((el) => el.className.includes("fixed"));
    expect(bar).toBeDefined();
    expect(resolvedBottomPx(bar?.style.bottom ?? "")).toBeGreaterThanOrEqual(
      FOOTER_HEIGHT
    );
    expect(bar?.className).not.toContain("bottom-0");
  });

  it("with redesign_shell off takes the height off again when the page goes", () => {
    vi.stubEnv("NEXT_PUBLIC_REDESIGN", "false");
    const { unmount } = render(<RecordPage />);
    expect(root().style.getPropertyValue("--dock-h")).toBe(
      `${FOOTER_HEIGHT}px`
    );

    unmount();

    expect(root().style.getPropertyValue("--dock-h")).toBe("");
  });
});
