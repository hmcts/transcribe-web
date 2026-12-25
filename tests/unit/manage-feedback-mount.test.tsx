import { render, screen } from "@testing-library/react";
import type React from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { MeResponse } from "@/lib/access/types";
import { jurisdictionContextValue } from "@/lib/jurisdiction-context";
import { ME } from "../access-helpers";
import { IAC } from "../jurisdiction-helpers";

// D13: Manage > Feedback stays the unchanged live panel until information governance confirms
// who may read recordings. The restyle is built but not mounted; this holds that line, and
// shows what the page looks like when a person turns the restyle on.

let persona: MeResponse = ME.sysadminOnly;
const restyle = vi.hoisted(() => ({ confirmed: false }));

vi.mock("@/lib/manage/feedback-restyle", () => ({
  get FEEDBACK_RESTYLE_CONFIRMED() {
    return restyle.confirmed;
  },
}));
vi.mock("@/providers/access", async () =>
  (await import("../access-helpers")).mockAccessModule(() => persona)
);
vi.mock("@/providers/jurisdiction", () => ({
  useJurisdiction: () => jurisdictionContextValue(IAC, [IAC]),
}));
vi.mock("next/navigation", () => ({
  notFound: () => {
    throw new Error("NEXT_NOT_FOUND");
  },
  redirect: vi.fn(),
  useRouter: () => ({ replace: vi.fn(), push: vi.fn() }),
  useSearchParams: () => new URLSearchParams(""),
  usePathname: () => "/manage/feedback",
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
vi.mock("@/components/admin/feedback-panel", () => ({
  FeedbackPanel: () => <p>panel:live-feedback</p>,
}));
// The real restyled page is mounted (so its own h1 is counted); only the network is replaced.
vi.mock("@/lib/admin-feedback-api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/admin-feedback-api")>()),
  fetchFeedback: vi.fn(async () => ({
    reports: [],
    counts: { all: 0, problem: 0, idea: 0, praise: 0 },
    page: 1,
    page_size: 50,
    retention_days: 30,
  })),
}));
vi.mock("@/providers/feedback", () => ({
  useFeedback: () => ({
    enabled: false,
    openFeedback: vi.fn(),
    setAbout: vi.fn(),
  }),
}));
// The other panels are not mounted for feedback; these keep the module's imports light.
vi.mock("@/components/admin/approvals-panel", () => ({
  ApprovalsPanel: () => null,
}));
vi.mock("@/components/admin/document-content-tab", () => ({
  DocumentContentTab: () => null,
}));
vi.mock("@/components/admin/feature-flags-panel", () => ({
  FeatureFlagsPanel: () => null,
}));
vi.mock("@/components/admin/jurisdictions-panel", () => ({
  JurisdictionsPanel: () => null,
}));
vi.mock("@/components/manage/admins/super-administrators-page", () => ({
  SuperAdministratorsPage: () => null,
}));
vi.mock("@/components/admin/templates-editor", () => ({
  TemplatesEditor: () => null,
}));
vi.mock("@/components/manage/accounts/accounts-page", () => ({
  AccountsPage: () => null,
}));
vi.mock("@/components/admin/users-panel", () => ({ UsersPanel: () => null }));

import { ManageSectionPage } from "@/components/manage/manage-section-page";

beforeEach(() => {
  persona = ME.sysadminOnly;
  restyle.confirmed = false;
});

describe("Manage > Feedback while D13 is unconfirmed", () => {
  it("shows the unchanged live panel, under the section's one h1", () => {
    render(<ManageSectionPage id="feedback" />);

    expect(screen.getByText("panel:live-feedback")).toBeTruthy();
    expect(
      screen.getAllByRole("heading", { level: 1 }).map((h) => h.textContent)
    ).toEqual(["Feedback"]);
  });

  it("still gives nothing to a role without feedback.read", () => {
    persona = ME.judge;
    render(<ManageSectionPage id="feedback" />);

    expect(screen.queryByText("panel:live-feedback")).toBeNull();
    expect(screen.getByRole("status").textContent).toMatch(
      /^You don’t have access to Feedback/
    );
  });
});

describe("Manage > Feedback once a person has set the restyle on", () => {
  it("shows the real restyled page, which owns the only h1", async () => {
    restyle.confirmed = true;
    render(<ManageSectionPage id="feedback" />);

    expect(screen.queryByText("panel:live-feedback")).toBeNull();
    const headings = screen.getAllByRole("heading", { level: 1 });
    expect(headings.map((h) => h.textContent)).toEqual(["Feedback"]);
    // The restyle's own content is there: its filter group and its empty answer.
    expect(
      await screen.findByText("There is no feedback to show.")
    ).toBeTruthy();
    expect(screen.getByRole("group", { name: "Show" })).toBeTruthy();
    expect(screen.getAllByRole("heading", { level: 1 })).toHaveLength(1);
  });
});

describe("the shipped setting", () => {
  it("is off: the restyle is a placeholder until D13 is answered (TODO(D13))", async () => {
    // The module is mocked above, so read the real one. This fails the day someone turns it
    // on; they then update it with the answer, who confirmed it and when.
    const real = await vi.importActual<
      typeof import("@/lib/manage/feedback-restyle")
    >("@/lib/manage/feedback-restyle");
    expect(real.FEEDBACK_RESTYLE_CONFIRMED).toBe(false);
  });
});
