import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { TITLE } from "@/components/feedback/feedback-dialog";
import { AppFooter } from "@/components/shell/app-footer";
import { AppHeader } from "@/components/shell/app-header";
import type { MeResponse } from "@/lib/access/types";
import { FeedbackProvider } from "@/providers/feedback";
import { ME } from "../access-helpers";

// manageother-7 (F-1, S-7.1): the entry points in the new shell, against the real
// FeedbackProvider and dialog (not a stub): present only while `feedback_reports` is on, open
// the one form, and give focus back to the entry that opened it, or to the first one shown.
// The header's "Feedback" button and the footer's "Give feedback" button are here; the avatar
// menu's item has its own tests (`account-menu.test.tsx`).

let mockReportsOn = true;
let mockPersona: MeResponse = ME.judge;

vi.mock("next/navigation", () => ({
  usePathname: () => "/",
  useRouter: () => ({ push: vi.fn() }),
}));
vi.mock("next/link", () => ({
  default: ({
    children,
    href,
    ...props
  }: {
    children: React.ReactNode;
    href: string;
    [key: string]: unknown;
  }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));
vi.mock("next-themes", () => ({
  useTheme: () => ({ resolvedTheme: "light", setTheme: vi.fn() }),
}));
vi.mock("@/providers/jurisdiction", async () =>
  (await import("../jurisdiction-helpers")).mockJurisdictionModule("IAC")
);
vi.mock("@/providers/access", async () =>
  (await import("../access-helpers")).mockAccessModule(() => mockPersona)
);
vi.mock("@/providers/transcripts", () => ({
  useTranscripts: () => ({
    isRecording: false,
    selectedRecordingMode: null,
    isProcessingTranscription: false,
    // The palette (shell-14) in the header reads the dictations through the hearing feed.
    transcriptsMetadata: [],
    isLoading: false,
    metadataError: null,
    refreshMetadata: () => Promise.resolve(),
  }),
}));
vi.mock("@/providers/runtime-flags", () => ({
  useFeedbackReports: () => mockReportsOn,
  useDictationEnabled: () => true,
  useRedesignFlag: () => false,
  // The command palette's hearing list reads it; off by default.
  useHearingWorkspace: () => false,
}));
vi.mock("@/lib/api-client", () => ({ apiClient: { request: vi.fn() } }));
vi.mock("@/lib/toast", () => ({
  toast: { success: vi.fn(), error: vi.fn(), info: vi.fn() },
}));

// Radix's radios inside a form measure themselves; jsdom has no ResizeObserver.
vi.stubGlobal(
  "ResizeObserver",
  class {
    observe = vi.fn();
    unobserve = vi.fn();
    disconnect = vi.fn();
  }
);

function shell() {
  return (
    <FeedbackProvider webVersion="a4002ba">
      <AppHeader />
      <main>
        <h1>A page</h1>
      </main>
      <AppFooter />
    </FeedbackProvider>
  );
}

const header = () => screen.getByRole("banner");
const footer = () => screen.getByRole("contentinfo");
const headerEntry = () =>
  // Scoped by role and name: the Menu button also carries data-feedback-entry.
  Array.from(header().querySelectorAll("button")).find(
    (b) => b.textContent === "Feedback"
  ) as HTMLElement;
const footerEntry = () =>
  Array.from(footer().querySelectorAll("button")).find(
    (b) => b.textContent === "Give feedback"
  ) as HTMLElement;

beforeEach(() => {
  mockReportsOn = true;
  mockPersona = ME.judge;
});
afterEach(() => {
  document.body.innerHTML = "";
});

describe("feedback entry points in the new shell", () => {
  it("shows the header and footer entries while feedback_reports is on, and mounts no dialog until one is used", () => {
    render(shell());
    expect(headerEntry()).toBeTruthy();
    expect(footerEntry()).toBeTruthy();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("shows no entry anywhere while feedback_reports is off", () => {
    mockReportsOn = false;
    render(shell());
    expect(screen.queryByRole("button", { name: "Feedback" })).toBeNull();
    expect(screen.queryByRole("button", { name: "Give feedback" })).toBeNull();
    expect(document.querySelector('[data-slot="feedback"]')).toBeNull();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it.each([
    ["header", headerEntry],
    ["footer", footerEntry],
  ])("the %s entry opens the form, and closing it gives focus back to that entry", async (_where, entry) => {
    render(shell());
    const opener = entry();
    opener.focus();
    fireEvent.click(opener);

    const dialog = screen.getByRole("dialog", { name: TITLE });
    expect(dialog).toBeTruthy();

    fireEvent.click(screen.getByRole("button", { name: "Close" }));
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(opener));
  });

  it("closing with Escape gives focus back to the entry that opened it", async () => {
    render(shell());
    const opener = footerEntry();
    opener.focus();
    fireEvent.click(opener);
    fireEvent.keyDown(screen.getByRole("dialog"), { key: "Escape" });

    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
    await waitFor(() => expect(document.activeElement).toBe(opener));
  });

  it("gives focus to the first entry still shown when the one that opened it has gone (the header's, hidden at a narrow width)", async () => {
    render(shell());
    const opener = headerEntry();
    fireEvent.click(opener);
    // The header button is `display: none` from 760 px down: no longer shown, so not focusable.
    opener.checkVisibility = () => false;
    fireEvent.click(screen.getByRole("button", { name: "Close" }));

    // The Menu button is first in the document and also marked as an entry; it is shown.
    const entries = Array.from(
      document.querySelectorAll<HTMLElement>("[data-feedback-entry]")
    );
    const firstShown = entries.find((e) => e !== opener) as HTMLElement;
    await waitFor(() => expect(document.activeElement).toBe(firstShown));
  });
});
