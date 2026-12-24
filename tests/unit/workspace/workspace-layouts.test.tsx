import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

const h = vi.hoisted(() => ({ perms: new Set<string>(["recording.own"]) }));
vi.mock("@/providers/access", () => ({
  useAccess: () => ({ can: (p: string) => h.perms.has(p), active: null }),
}));
vi.mock("next/navigation", () => ({ useParams: () => ({}) }));
vi.mock("@/providers/runtime-flags", () => ({
  useRedesignFlag: () => false,
  useHearingAssistant: () => false,
  useHearingWorkspace: () => false,
}));
vi.mock("@/components/workspace/hearing-workspace", () => ({
  HearingWorkspace: ({
    hearingId,
    children,
  }: {
    hearingId: string;
    children: React.ReactNode;
  }) => (
    <div data-testid="workspace" data-id={hearingId}>
      {children}
    </div>
  ),
}));
vi.mock("next/link", () => ({
  default: ({
    href,
    children,
  }: {
    href: string;
    children: React.ReactNode;
  }) => <a href={href}>{children}</a>,
}));

import DecisionPage from "@/app/hearing/[hearingId]/decision/page";
import DetailsPage from "@/app/hearing/[hearingId]/details/page";
import HearingLayout from "@/app/hearing/[hearingId]/layout";
import SectionPage from "@/app/hearing/[hearingId]/notes/[section]/page";
import NotesPage from "@/app/hearing/[hearingId]/notes/page";
import HearingPage from "@/app/hearing/[hearingId]/page";
import TranscriptPage from "@/app/hearing/[hearingId]/transcript/page";
import HearingAreaLayout from "@/app/hearing/layout";
import { AskSlot } from "@/components/workspace/ask-slot";

describe("the /hearing area layout", () => {
  it.each([
    ["recording.own"],
    ["dictation.use"],
  ])("opens for %s", (permission) => {
    h.perms = new Set([permission]);
    render(<HearingAreaLayout>area content</HearingAreaLayout>);
    expect(screen.getByText("area content")).toBeTruthy();
  });

  it("is 'not available in your role' for a role with neither (nothing at the address)", () => {
    h.perms = new Set(["admin.access"]);
    render(<HearingAreaLayout>area content</HearingAreaLayout>);
    expect(screen.queryByText("area content")).toBeNull();
    expect(
      screen.getByRole("heading", {
        name: "This is not available in your role",
      })
    ).toBeTruthy();
  });
});

describe("the hearing's layout", () => {
  it("waits for params and gives the workspace the id from the address, including 'current'", async () => {
    render(
      await HearingLayout({
        children: <i>kid</i>,
        params: Promise.resolve({ hearingId: "current" }),
      })
    );
    expect(screen.getByTestId("workspace").getAttribute("data-id")).toBe(
      "current"
    );
    expect(screen.getByText("kid")).toBeTruthy();
  });
});

describe("the tab pages", () => {
  it.each([
    ["the bare hearing", HearingPage],
    ["transcript", TranscriptPage],
    ["notes", NotesPage],
    ["a notes section", SectionPage],
    ["decision", DecisionPage],
    ["details", DetailsPage],
  ])("%s renders nothing of its own", (_name, Page) => {
    const { container } = render(<Page />);
    expect(container.innerHTML).toBe("");
  });
});

describe("AskSlot", () => {
  it("is a named region that is hidden while empty", () => {
    const { container } = render(<AskSlot tab="transcript" />);
    const region = container.querySelector("aside");
    expect(region?.getAttribute("aria-label")).toBe("Ask about this hearing");
    expect(region?.hasAttribute("hidden")).toBe(true);
    expect(screen.queryByRole("complementary")).toBeNull();
  });

  it("shows what is docked in it", () => {
    render(
      <AskSlot tab="transcript">
        <p>the panel</p>
      </AskSlot>
    );
    const region = screen.getByRole("complementary", {
      name: "Ask about this hearing",
    });
    expect(region.hasAttribute("hidden")).toBe(false);
    expect(region.textContent).toBe("the panel");
  });
});
