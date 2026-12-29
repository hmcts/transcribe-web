import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import AdminPage from "@/app/admin/page";
import type { MeResponse } from "@/lib/access/types";
import type { ContentList } from "@/lib/admin-api";
import { apiClient } from "@/lib/api-client";
import { jurisdictionContextValue } from "@/lib/jurisdiction-context";
import { ME } from "../access-helpers";
import { DT } from "../jurisdiction-helpers";

// Content lists: a jurisdiction's Legal Text Manager keeps lists of wording its
// templates choose from and print (Legal frameworks, Hearing types, Documents
// considered...), with parts and items of their own, and no release. None is built in.

let mockContext = jurisdictionContextValue(DT);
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

import { toast } from "@/lib/toast";

const request = vi.mocked(apiClient.request);

vi.stubGlobal("matchMedia", (query: string) => ({
  matches: false,
  media: query,
  addEventListener: vi.fn(),
  removeEventListener: vi.fn(),
}));
// Radix Select uses DOM APIs jsdom does not have.
Element.prototype.scrollIntoView ??= vi.fn();
Element.prototype.hasPointerCapture ??= vi.fn(() => false);
Element.prototype.releasePointerCapture ??= vi.fn();
Element.prototype.setPointerCapture ??= vi.fn();

const HEARINGS: ContentList = {
  id: "hearings",
  name: "Hearing types",
  parts: [
    { id: "wording", name: "Wording", tag: "Wording", kind: "long_text" },
    { id: "rooms", name: "Rooms", tag: "Rooms", kind: "lines" },
  ],
  items: [
    {
      id: "cvp",
      title: "Video (CVP)",
      values: { wording: "By video.", rooms: ["1", "2"] },
      retired: false,
    },
    { id: "paper", title: "On the papers", values: {}, retired: false },
  ],
  used_by: ["DT decision"],
  parts_used_by: { wording: ["DT decision"] },
};

const FRAMEWORKS: ContentList = {
  id: "legal_frameworks",
  name: "Legal frameworks",
  parts: [],
  items: [],
  used_by: [],
  parts_used_by: {},
};

/** A fake of the API: the lists, and each change to them. */
function serve(lists: ContentList[] = [FRAMEWORKS, HEARINGS]) {
  let current = lists;
  request.mockImplementation(
    async (endpoint: string, options?: RequestInit) => {
      const method = options?.method ?? "GET";
      if (/\/templates$/.test(endpoint)) return { data: [], status: 200 };
      if (endpoint === "/admin/document-content/lists" && method === "GET")
        return { data: { lists: current }, status: 200 };
      if (endpoint === "/admin/document-content/lists" && method === "POST") {
        const body = JSON.parse(String(options?.body));
        const created: ContentList = {
          id: "documents",
          name: body.name,
          parts: body.parts.map(
            (p: { name: string; kind: string }, i: number) => ({
              ...p,
              id: `p${i}`,
              tag: p.name.replace(/\s/g, ""),
            })
          ),
          items: [],
          used_by: [],
          parts_used_by: {},
        };
        current = [...current, created];
        return { data: created, status: 201 };
      }
      if (method === "PUT" && endpoint.endsWith("/order"))
        return { data: undefined, status: 204 };
      if (method === "PUT" && endpoint.includes("/items/")) {
        const body = JSON.parse(String(options?.body));
        return {
          data: { id: endpoint.split("/").pop(), ...body },
          status: 200,
        };
      }
      if (method === "DELETE" && endpoint.includes("/items/"))
        return {
          error:
            "A judge's unfinished decision has chosen this item, so it cannot be deleted yet. Retire it instead.",
          status: 409,
        };
      throw new Error(`Unexpected ${method} ${endpoint}`);
    }
  );
}

const calls = (method: string) =>
  request.mock.calls
    .filter(([, o]) => o?.method === method)
    .map(([endpoint, o]) => [
      endpoint,
      o?.body ? JSON.parse(String(o.body)) : undefined,
    ]);

describe("Admin area: content lists", () => {
  beforeEach(() => {
    mockContext = jurisdictionContextValue(DT, [DT]);
    request.mockReset();
    vi.mocked(toast.success).mockClear();
    vi.mocked(toast.error).mockClear();
  });

  it("lists the jurisdiction's own lists, and shows what templates use", async () => {
    serve();
    const user = userEvent.setup();
    render(<AdminPage />);

    // Every list is its own, Legal frameworks too.
    expect(
      await screen.findByRole("button", { name: "Legal frameworks" })
    ).toBeTruthy();
    await user.click(screen.getByRole("button", { name: "Hearing types" }));
    expect(
      screen.getByText(/Templates choose from this list: “DT decision”/)
    ).toBeTruthy();
    expect(
      screen.getByRole("button", { name: /Delete list/ }).matches(":disabled")
    ).toBe(true);
    // A part a template prints keeps its kind and stays.
    expect(
      screen
        .getByRole("combobox", { name: "Kind of Wording" })
        .matches(":disabled")
    ).toBe(true);
    expect(
      screen
        .getByRole("button", { name: "Remove Wording" })
        .matches(":disabled")
    ).toBe(true);
    expect(
      screen.getByRole("button", { name: "Remove Rooms" }).matches(":disabled")
    ).toBe(false);
  });

  it("adds a list with its parts", async () => {
    serve();
    const user = userEvent.setup();
    render(<AdminPage />);

    await user.click(await screen.findByRole("button", { name: /Add list/ }));
    await user.click(screen.getByLabelText("Name"));
    await user.paste("Documents considered");
    await user.click(screen.getByLabelText("Name of part 1"));
    await user.paste("Text");
    await user.click(screen.getByRole("button", { name: /Add part/ }));
    await user.click(screen.getByLabelText("Name of part 2"));
    await user.paste("Pages");
    await user.click(screen.getByRole("combobox", { name: "Kind of Pages" }));
    await user.click(await screen.findByRole("option", { name: "Lines" }));
    await user.click(screen.getByRole("button", { name: /Save list/ }));

    await waitFor(() => expect(calls("POST")).toHaveLength(1));
    expect(calls("POST")[0]).toEqual([
      "/admin/document-content/lists",
      {
        name: "Documents considered",
        parts: [
          { name: "Text", kind: "long_text" },
          { name: "Pages", kind: "lines" },
        ],
      },
    ]);
    // It opens, ready for its items.
    expect(
      await screen.findByRole("heading", { name: "Documents considered" })
    ).toBeTruthy();
    expect(screen.getByText("Word box tag: Pages")).toBeTruthy();
  });

  it("edits an item's parts, lines one per line, and retires it", async () => {
    serve();
    const user = userEvent.setup();
    render(<AdminPage />);

    await user.click(
      await screen.findByRole("button", { name: "Hearing types" })
    );
    await user.click(screen.getByRole("button", { name: "Video (CVP)" }));
    const form = screen.getByRole("group", { name: "Edit “Video (CVP)”" });
    expect(
      (within(form).getByLabelText(/^Rooms/) as HTMLTextAreaElement).value
    ).toBe("1\n2");
    await user.click(within(form).getByLabelText(/^Rooms/));
    await user.paste("\n 3 \n");
    await user.click(within(form).getByLabelText(/^Retired/));
    await user.click(within(form).getByRole("button", { name: /Save item/ }));

    await waitFor(() => expect(calls("PUT")).toHaveLength(1));
    expect(calls("PUT")[0]).toEqual([
      "/admin/document-content/lists/hearings/items/cvp",
      {
        title: "Video (CVP)",
        retired: true,
        values: { wording: "By video.", rooms: ["1", "2", "3"] },
      },
    ]);
  });

  it("keeps the list from saving over an item's unsaved changes", async () => {
    serve();
    const user = userEvent.setup();
    render(<AdminPage />);

    await user.click(
      await screen.findByRole("button", { name: "Hearing types" })
    );
    const saveList = screen.getByRole("button", { name: /Save list/ });
    await user.click(screen.getByRole("button", { name: "Video (CVP)" }));
    const form = screen.getByRole("group", { name: "Edit “Video (CVP)”" });
    await user.click(within(form).getByLabelText(/^Retired/));
    // Saving the list loads it again, which would lose the item's change.
    expect(saveList.matches(":disabled")).toBe(true);
    expect(
      screen.getByText(/Save or close the item you are editing/)
    ).toBeTruthy();
    await user.click(within(form).getByRole("button", { name: /Save item/ }));
    await waitFor(() => expect(calls("PUT")).toHaveLength(1));
    // Saved: nothing unsaved is left, so the list can be saved again.
    await waitFor(() => expect(saveList.matches(":disabled")).toBe(false));
    expect(
      screen.queryByText(/Save or close the item you are editing/)
    ).toBeNull();
  });

  it("opens no other item while one is being saved", async () => {
    serve();
    const user = userEvent.setup();
    render(<AdminPage />);

    await user.click(
      await screen.findByRole("button", { name: "Hearing types" })
    );
    await user.click(screen.getByRole("button", { name: "Video (CVP)" }));
    const served = request.getMockImplementation();
    let finish: () => void = () => undefined;
    request.mockImplementation((endpoint: string, options?: RequestInit) =>
      options?.method === "PUT"
        ? new Promise((resolve) => {
            finish = () =>
              resolve({ data: { ...HEARINGS.items[0] }, status: 200 });
          })
        : (served?.(endpoint, options) as ReturnType<typeof request>)
    );
    await user.click(screen.getByRole("button", { name: /Save item/ }));
    const other = screen.getByRole("button", { name: "On the papers" });
    expect(other.matches(":disabled")).toBe(true);
    expect(
      screen.getByRole("button", { name: /Add item/ }).matches(":disabled")
    ).toBe(true);
    finish();
    await waitFor(() => expect(other.matches(":disabled")).toBe(false));
    expect(
      screen.getByRole("group", { name: "Edit “Video (CVP)”" })
    ).toBeTruthy();
  });

  it("stays on the list opened while another one's item was saving", async () => {
    const documents: ContentList = {
      ...HEARINGS,
      id: "documents",
      name: "Documents considered",
      items: [],
      used_by: [],
      parts_used_by: {},
    };
    serve([FRAMEWORKS, HEARINGS, documents]);
    const user = userEvent.setup();
    render(<AdminPage />);

    await user.click(
      await screen.findByRole("button", { name: "Hearing types" })
    );
    await user.click(screen.getByRole("button", { name: "Video (CVP)" }));
    const served = request.getMockImplementation();
    let finish: () => void = () => undefined;
    request.mockImplementation((endpoint: string, options?: RequestInit) =>
      options?.method === "PUT"
        ? new Promise((resolve) => {
            finish = () =>
              resolve({ data: { ...HEARINGS.items[0] }, status: 200 });
          })
        : (served?.(endpoint, options) as ReturnType<typeof request>)
    );
    await user.click(screen.getByRole("button", { name: /Save item/ }));
    await user.click(
      screen.getByRole("button", { name: "Documents considered" })
    );
    expect(
      await screen.findByRole("heading", { name: "Documents considered" })
    ).toBeTruthy();
    const listLoads = () =>
      request.mock.calls.filter(
        ([endpoint]) => endpoint === "/admin/document-content/lists"
      ).length;
    const before = listLoads();
    finish();
    // The save is done once the lists have loaded again.
    await waitFor(() => expect(listLoads()).toBeGreaterThan(before));
    expect(
      screen.getByRole("heading", { name: "Documents considered" })
    ).toBeTruthy();
    expect(screen.queryByRole("heading", { name: "Hearing types" })).toBeNull();
  });

  it("takes the list's name as saved, and locks its open item meanwhile", async () => {
    serve();
    const user = userEvent.setup();
    render(<AdminPage />);

    await user.click(
      await screen.findByRole("button", { name: "Hearing types" })
    );
    await user.click(screen.getByRole("button", { name: "Video (CVP)" }));
    const served = request.getMockImplementation();
    let finish: () => void = () => undefined;
    request.mockImplementation((endpoint: string, options?: RequestInit) =>
      options?.method === "PUT" &&
      endpoint === "/admin/document-content/lists/hearings"
        ? new Promise((resolve) => {
            finish = () => resolve({ data: HEARINGS, status: 200 });
          })
        : (served?.(endpoint, options) as ReturnType<typeof request>)
    );
    const name = screen.getByLabelText("Name") as HTMLInputElement;
    await user.type(name, " ");
    await user.click(screen.getByRole("button", { name: /Save list/ }));
    const form = screen.getByRole("group", { name: "Edit “Video (CVP)”" });
    // Saving the list loads it again: the item can't be changed meanwhile.
    expect(
      within(form)
        .getByLabelText(/^Title/)
        .matches(":disabled")
    ).toBe(true);
    finish();
    await waitFor(() => expect(name.value).toBe("Hearing types"));
    await waitFor(() =>
      expect(
        within(form)
          .getByLabelText(/^Title/)
          .matches(":disabled")
      ).toBe(false)
    );
  });

  it("keeps a new item as itself though the list could not load again", async () => {
    serve();
    const user = userEvent.setup();
    render(<AdminPage />);

    await user.click(
      await screen.findByRole("button", { name: "Hearing types" })
    );
    const served = request.getMockImplementation();
    request.mockImplementation(
      async (endpoint: string, options?: RequestInit) => {
        const method = options?.method ?? "GET";
        if (method === "POST" && endpoint.endsWith("/items"))
          return {
            data: { id: "remote", title: "Remote", values: {}, retired: false },
            status: 201,
          };
        if (method === "GET" && endpoint === "/admin/document-content/lists")
          throw new Error("offline");
        return served?.(endpoint, options) as ReturnType<typeof request>;
      }
    );
    await user.click(screen.getByRole("button", { name: /Add item/ }));
    const form = screen.getByRole("group", { name: "New item" });
    await user.click(within(form).getByLabelText(/^Title/));
    await user.paste("Remote");
    await user.click(within(form).getByRole("button", { name: /Save item/ }));
    // Edited as the item saved, so a second save changes it, not adds another.
    const saved = await screen.findByRole("group", { name: "Edit “Remote”" });
    await user.click(within(saved).getByLabelText(/^Retired/));
    await user.click(within(saved).getByRole("button", { name: /Save item/ }));
    await waitFor(() => expect(calls("PUT")).toHaveLength(1));
    expect(calls("PUT")[0][0]).toBe(
      "/admin/document-content/lists/hearings/items/remote"
    );
    expect(calls("POST")).toHaveLength(1);
  });

  it("puts items in a new order as a whole", async () => {
    serve();
    const user = userEvent.setup();
    render(<AdminPage />);

    await user.click(
      await screen.findByRole("button", { name: "Hearing types" })
    );
    await user.click(
      screen.getByRole("button", { name: "Move On the papers up" })
    );
    await waitFor(() => expect(calls("PUT")).toHaveLength(1));
    expect(calls("PUT")[0]).toEqual([
      "/admin/document-content/lists/hearings/order",
      { item_ids: ["paper", "cvp"] },
    ]);
  });

  it("says why an item a draft chose cannot be deleted", async () => {
    serve();
    const user = userEvent.setup();
    render(<AdminPage />);

    await user.click(
      await screen.findByRole("button", { name: "Hearing types" })
    );
    await user.click(screen.getByRole("button", { name: "On the papers" }));
    await user.click(screen.getByRole("button", { name: /Delete item/ }));
    // Asked twice: an item's wording cannot be got back.
    expect(calls("DELETE")).toHaveLength(0);
    await user.click(screen.getByRole("button", { name: "Confirm delete" }));
    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(
        expect.stringContaining("Retire it instead")
      )
    );
  });

  it("shows no lists against an API from before them", async () => {
    request.mockImplementation(async (endpoint: string) => {
      if (endpoint === "/admin/document-content/lists")
        return { error: "Not Found", status: 404 };
      return { data: [], status: 200 };
    });
    render(<AdminPage />);

    expect(await screen.findByText("Select a list")).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
    expect(toast.error).not.toHaveBeenCalled();
  });

  it("writes the empty state in plain muted text, not a faded tint (4.5:1)", async () => {
    request.mockImplementation(async (endpoint: string) => {
      if (endpoint === "/admin/document-content/lists")
        return { error: "Not Found", status: 404 };
      return { data: [], status: 200 };
    });
    render(<AdminPage />);

    const hint = await screen.findByText(/Choose a content list/);
    expect(hint.className).toContain("text-muted-foreground");
    expect(hint.className).not.toMatch(/text-muted-foreground\//);
  });

  it("keeps the lists it has when they fail to load again, and says so", async () => {
    serve();
    const user = userEvent.setup();
    render(<AdminPage />);
    await user.click(
      await screen.findByRole("button", { name: "Hearing types" })
    );
    await user.click(screen.getByRole("button", { name: "Video (CVP)" }));
    const form = screen.getByRole("group", { name: "Edit “Video (CVP)”" });
    request.mockImplementation(
      async (_endpoint: string, options?: RequestInit) =>
        options?.method === "PUT"
          ? {
              data: {
                id: "cvp",
                title: "Video (CVP)",
                values: {},
                retired: false,
              },
              status: 200,
            }
          : { error: "HTTP error! status: 500", status: 500 }
    );
    await user.click(within(form).getByRole("button", { name: /Save item/ }));

    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith("HTTP error! status: 500")
    );
    expect(toast.error).toHaveBeenCalledTimes(1);
    expect(screen.getByRole("button", { name: "Hearing types" })).toBeTruthy();
    expect(screen.queryByRole("alert")).toBeNull();
  });
});
