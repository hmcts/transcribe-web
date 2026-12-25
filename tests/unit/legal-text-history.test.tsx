import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { StrictMode } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import AdminPage from "@/app/admin/page";
import type { MeResponse } from "@/lib/access/types";
import type {
  ContentList,
  LegalTextHistoryPage,
  LegalTextSave,
} from "@/lib/admin-api";
import { apiClient } from "@/lib/api-client";
import { jurisdictionContextValue } from "@/lib/jurisdiction-context";
import { ME } from "../access-helpers";
import { DT } from "../jurisdiction-helpers";

// DIAAT-527: the Legal Text Manager's History tab: who changed the legal wording,
// when, and what each item was before and became, newest first.

const mockContext = jurisdictionContextValue(DT);
const mockPersona: MeResponse = ME.legalTextManager;
// DIAAT-564: /admin shows the tabs once the runtime flags have been read and redesign_manage is off.
vi.mock("@/hooks/use-manage-flag", () => ({
  useManageFlag: () => ({ enabled: false, loaded: true }),
}));
vi.mock("@/providers/access", async () =>
  (await import("../access-helpers")).mockAccessModule(() => mockPersona)
);
vi.mock("@/providers/jurisdiction", () => ({
  useJurisdiction: () => mockContext,
}));
vi.mock("@/lib/toast", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/lib/api-client", () => ({ apiClient: { request: vi.fn() } }));
vi.mock("@/components/admin/jurisdictions-panel", () => ({
  JurisdictionsPanel: () => <div>Jurisdictions panel</div>,
}));
vi.mock("@/components/editor/admin-editor", () => ({
  AdminEditor: ({ value }: { value: string }) => <div>{value}</div>,
}));

const request = vi.mocked(apiClient.request);

vi.stubGlobal("matchMedia", (query: string) => ({
  matches: false,
  media: query,
  addEventListener: vi.fn(),
  removeEventListener: vi.fn(),
}));
Element.prototype.scrollIntoView ??= vi.fn();
Element.prototype.hasPointerCapture ??= vi.fn(() => false);

const HEARINGS: ContentList = {
  id: "hearing_types",
  name: "Hearing types",
  parts: [
    { id: "text", name: "Hearing text", tag: "HearingText", kind: "long_text" },
  ],
  items: [
    {
      id: "video",
      title: "Video (CVP)",
      values: { text: "By video." },
      retired: false,
    },
  ],
  used_by: [],
  parts_used_by: {},
};

const LATEST: LegalTextSave = {
  number: 2,
  saved_at: "2026-12-17T10:30:00Z",
  saved_by: { id: "u2", email: "b.manager@justice.gov.uk", name: "B Manager" },
  changes: [
    {
      list_id: "hearing_types",
      list_name: "Hearing types",
      item_id: "video",
      item_title: "Video (CVP)",
      change: "changed",
      field: "Hearing text",
      before: "In person.",
      after: "By video.",
    },
    {
      list_id: "hearing_types",
      list_name: "Hearing types",
      item_id: "video",
      item_title: "Video (CVP)",
      change: "changed",
      field: "Retired",
      before: true,
      after: false,
    },
  ],
};

const FIRST: LegalTextSave = {
  number: 1,
  saved_at: "2026-12-16T09:00:00Z",
  saved_by: { id: "u1", email: "a.manager@justice.gov.uk", name: null },
  changes: [
    {
      list_id: "hearing_types",
      list_name: "Hearing types",
      item_id: "video",
      item_title: "Video (CVP)",
      change: "added",
      field: "Title",
      before: null,
      after: "Video (CVP)",
    },
  ],
};

function serve(pages: Record<string, LegalTextHistoryPage | 404>) {
  request.mockImplementation(async (endpoint: string) => {
    if (typeof endpoint !== "string")
      return { error: "unexpected request", status: 500 };
    if (/\/templates$/.test(endpoint)) return { data: [], status: 200 };
    if (endpoint === "/admin/document-content/lists")
      return { data: { lists: [HEARINGS] }, status: 200 };
    if (endpoint.startsWith("/admin/document-content/history")) {
      const page = pages[endpoint];
      if (page === 404 || page === undefined)
        return { error: "Not Found", status: 404 };
      return { data: page, status: 200 };
    }
    return { error: `unexpected ${endpoint}`, status: 500 };
  });
}

async function openHistory() {
  const user = userEvent.setup();
  render(<AdminPage />);
  await user.click(await screen.findByRole("tab", { name: "History" }));
  return user;
}

describe("the Legal Text Manager's History tab (DIAAT-527)", () => {
  beforeEach(() => request.mockReset());

  it("shows each change newest first: who, when, the item, and its text before and after", async () => {
    serve({
      "/admin/document-content/history": {
        saves: [LATEST, FIRST],
        more: false,
      },
    });
    await openHistory();

    const saves = within(
      await screen.findByRole("list", { name: "Changes, newest first" })
    ).getAllByRole("listitem", { name: undefined });
    const [latest, first] = saves.filter((li) => li.querySelector("h3"));
    expect(
      within(latest).getByRole("heading", { level: 3 }).textContent
    ).toMatch(/17 December 2026.*, by B Manager/);
    expect(
      within(latest).getByText("Hearing types › Video (CVP)")
    ).toBeTruthy();
    expect(within(latest).getByText("Hearing text")).toBeTruthy();
    expect(within(latest).getByText("In person.")).toBeTruthy();
    expect(within(latest).getByText("By video.")).toBeTruthy();
    expect(within(latest).getByText("Yes")).toBeTruthy();
    expect(within(latest).getByText("No")).toBeTruthy();
    // No name: the email. Added: only what it became.
    expect(
      within(first).getByRole("heading", { level: 3 }).textContent
    ).toMatch(/by a\.manager@justice\.gov\.uk/);
    expect(within(first).getByText("Added")).toBeTruthy();
    expect(within(first).queryByText("Previous")).toBeNull();
  });

  it("loads older changes on request, after those shown", async () => {
    serve({
      "/admin/document-content/history": { saves: [LATEST], more: true },
      "/admin/document-content/history?before=2": {
        saves: [FIRST],
        more: false,
      },
    });
    const user = await openHistory();

    await user.click(
      await screen.findByRole("button", { name: "Show older changes" })
    );

    expect(
      await screen.findByText(/by a\.manager@justice\.gov\.uk/)
    ).toBeTruthy();
    expect(screen.getByText(/by B Manager/)).toBeTruthy();
    expect(
      screen.queryByRole("button", { name: "Show older changes" })
    ).toBeNull();
  });

  it("says when nothing has changed yet, or the API has no history", async () => {
    serve({ "/admin/document-content/history": { saves: [], more: false } });
    await openHistory();
    expect(
      await screen.findByText(
        "No changes have been made since the history began."
      )
    ).toBeTruthy();
  });

  it("tells an API from before the history apart", async () => {
    serve({ "/admin/document-content/history": 404 });
    await openHistory();
    expect(
      await screen.findByText(
        "The history needs the latest version of the API."
      )
    ).toBeTruthy();
  });

  it("keeps an item's unsaved edits after a look at the history", async () => {
    serve({
      "/admin/document-content/history": { saves: [LATEST], more: false },
    });
    const user = userEvent.setup();
    render(<AdminPage />);
    await user.click(
      await screen.findByRole("button", { name: "Hearing types" })
    );
    await user.click(screen.getByRole("button", { name: "Video (CVP)" }));
    const title = within(
      screen.getByRole("group", { name: "Edit “Video (CVP)”" })
    ).getByLabelText(/^Title/) as HTMLInputElement;
    await user.click(title);
    await user.paste(" hearing");

    await user.click(screen.getByRole("tab", { name: "History" }));
    await screen.findByText(/by B Manager/);
    await user.click(screen.getByRole("tab", { name: "Content lists" }));

    expect(
      (
        within(
          screen.getByRole("group", { name: "Edit “Video (CVP)”" })
        ).getByLabelText(/^Title/) as HTMLInputElement
      ).value
    ).toBe("Video (CVP) hearing");
  });

  it("loads in Strict Mode, which runs its effects twice", async () => {
    serve({
      "/admin/document-content/history": { saves: [LATEST], more: false },
    });
    const user = userEvent.setup();
    render(
      <StrictMode>
        <AdminPage />
      </StrictMode>
    );
    await user.click(await screen.findByRole("tab", { name: "History" }));
    expect(await screen.findByText(/by B Manager/)).toBeTruthy();
  });
});
