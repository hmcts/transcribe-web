import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type React from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import ListIdPage from "@/app/manage/lists/[listId]/page";
import ListsLayout from "@/app/manage/lists/layout";
import ListPage from "@/app/manage/lists/page";
import type { ContentList } from "@/lib/admin-api";
import { apiClient } from "@/lib/api-client";

// DIAAT-564 M-4 (manageother-14), review fix: Next gives each page segment, and each value of a
// dynamic segment, its own key, so a page that held the lists would mount again whenever a list
// was picked: it would load every list again, lose the focus intent (the heading) and the status
// line. The lists are held by `app/manage/lists/layout.tsx`, which stays mounted while the address
// under it changes. This test mounts the real layout and the two real pages and moves the address
// the way Next does: the layout gets the new `params` and the page element is replaced by a new
// one (a different key), which is what a remount of the page would be.

let params: { listId?: string } = {};
const push = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, replace: vi.fn() }),
  useParams: () => params,
}));
vi.mock("@/lib/toast", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/lib/api-client", () => ({ apiClient: { request: vi.fn() } }));
vi.mock("@/components/editor/admin-editor", () => ({
  AdminEditor: ({ value }: { value: string }) => <div>{value}</div>,
}));
vi.mock("@/components/manage/section-gate", () => ({
  SectionGate: ({ children }: { children: React.ReactNode }) => <>{children}</>,
}));
vi.mock("@/providers/jurisdiction", () => ({
  useJurisdiction: () => ({
    current: { code: "DT", name: "Decision Tribunal" },
    resolved: true,
  }),
}));

vi.stubGlobal("matchMedia", (query: string) => ({
  matches: false,
  media: query,
  addEventListener: vi.fn(),
  removeEventListener: vi.fn(),
}));

const request = vi.mocked(apiClient.request);

const list = (id: string, name: string): ContentList => ({
  id,
  name,
  parts: [],
  items: [],
  used_by: [],
  parts_used_by: {},
});
const LISTS = [list("a", "Alpha"), list("b", "Beta")];

const loads = () =>
  request.mock.calls.filter(
    ([endpoint]) => endpoint === "/admin/document-content/lists"
  ).length;

/** What Next renders for an address: the layout (kept) around the page for that address (keyed). */
function Route({ listId }: { listId?: string }) {
  const Page = listId ? ListIdPage : ListPage;
  return (
    <ListsLayout>
      {/* The page's own key changes with the address, as a segment's does. */}
      <div key={listId ?? "__PAGE__"}>
        <Page />
      </div>
    </ListsLayout>
  );
}

describe("Content lists keep their state between addresses", () => {
  beforeEach(() => {
    request.mockReset();
    push.mockReset();
    params = {};
    request.mockResolvedValue({ data: { lists: LISTS }, status: 200 });
  });

  it("draws the page in the layout and leaves the pages empty", () => {
    expect(ListPage()).toBeNull();
    expect(
      (ListIdPage as unknown as () => unknown)() // no params needed: it draws nothing
    ).toBeNull();
  });

  it("does not load the lists again, or lose the status line, when another list is picked", async () => {
    const user = userEvent.setup();
    const view = render(<Route />);
    await screen.findByRole("list", { name: "Lists" });
    expect(loads()).toBe(1);
    expect(
      screen.getByRole("heading", { level: 1, name: "Content lists" })
    ).toBeTruthy();

    // Picking a list pushes its address; the layout gets the new params.
    await user.click(
      within(screen.getByRole("list", { name: "Lists" })).getByRole("button", {
        name: /Beta/,
      })
    );
    expect(push).toHaveBeenCalledWith("/manage/lists/b");
    params = { listId: "b" };
    act(() => view.rerender(<Route listId="b" />));

    const heading = await screen.findByRole("heading", {
      level: 2,
      name: "Beta",
    });
    // Not the loading state again, and no second load of the lists.
    expect(screen.queryByText(/Loading/)).toBeNull();
    expect(loads()).toBe(1);
    // The focus intent set when the list was picked reached the new heading.
    await waitFor(() => expect(document.activeElement).toBe(heading));

    // And back to the bare address.
    params = {};
    act(() => view.rerender(<Route />));
    expect(
      await screen.findByRole("heading", { level: 2, name: "Alpha" })
    ).toBeTruthy();
    expect(loads()).toBe(1);
  });
});
