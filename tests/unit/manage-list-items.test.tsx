import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ManageLists } from "@/components/manage/content-lists";
import { SOFT_TONE_CLASS } from "@/components/ui/tone";
import type { ContentList, ContentListItem } from "@/lib/admin-api";
import { apiClient } from "@/lib/api-client";
import { emptyItems } from "@/lib/manage/summary";

// DIAAT-564 M-4, S-6.4 (manageother-31): the Items section of a content list. An item opens in a
// drawer with a field per part and the list stays in view; "Retired" and "No wording" badges;
// "Move {title} up/down" buttons; a search box over five items; an alert dialog (not
// window.confirm) before unsaved changes are lost. The item cases of the live
// content-lists-admin.test.tsx are carried here.

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace: vi.fn() }),
}));
vi.mock("@/lib/toast", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/lib/api-client", () => ({ apiClient: { request: vi.fn() } }));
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
    { id: "short", name: "Short name", tag: "ShortName", kind: "short_text" },
  ],
  items: [
    {
      id: "cvp",
      title: "Video (CVP)",
      values: { wording: "By video.", rooms: ["1", "2"], short: "CVP" },
      retired: false,
    },
    { id: "paper", title: "On the papers", values: {}, retired: false },
    { id: "old", title: "By telephone", values: {}, retired: true },
  ],
  used_by: ["DT decision"],
  parts_used_by: { wording: ["DT decision"] },
};

const word = (id: string, title: string, wording: string): ContentListItem => ({
  id,
  title,
  values: { text: wording },
  retired: false,
});

/** Seven items, so the search box is there. */
const MANY: ContentList = {
  id: "many",
  name: "Many items",
  parts: [{ id: "text", name: "Text", tag: "Text", kind: "long_text" }],
  items: [
    word("a", "Alpha", "First wording."),
    word("b", "Bravo", "Second wording."),
    word("c", "Charlie", "Mentions tribunal rooms."),
    word("d", "Delta", "Fourth wording."),
    word("e", "Echo", "Fifth wording."),
    word("f", "Foxtrot", "Sixth wording."),
  ],
  used_by: [],
  parts_used_by: {},
};

const FIVE: ContentList = {
  ...MANY,
  id: "five",
  name: "Five items",
  items: MANY.items.slice(0, 5),
};

/** A fake of the API: the lists, and each change to items. */
function serve(lists: ContentList[] = [HEARINGS, MANY, FIVE]) {
  const current = lists;
  request.mockImplementation(
    async (endpoint: string, options?: RequestInit) => {
      const method = options?.method ?? "GET";
      if (endpoint === "/admin/document-content/lists" && method === "GET")
        return { data: { lists: current }, status: 200 };
      if (method === "PUT" && endpoint.endsWith("/order"))
        return { data: undefined, status: 204 };
      if (method === "POST" && endpoint.endsWith("/items")) {
        const body = JSON.parse(String(options?.body));
        return { data: { id: "new-1", ...body }, status: 201 };
      }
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

async function open(listId: string) {
  serve();
  const user = userEvent.setup();
  render(<ManageLists code="DT" name="Decision Tribunal" listId={listId} />);
  await screen.findByRole("button", { name: "Add an item" });
  return user;
}

const itemsSection = () =>
  screen
    .getByRole("heading", { name: "Items" })
    .closest("section") as HTMLElement;

const drawer = (name: string) => screen.getByRole("dialog", { name });

describe("Manage > Content lists > Items", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  describe("the list of items", () => {
    it("is an ordered list under an Items heading, with the hint", async () => {
      await open("hearings");
      expect(
        screen.getByRole("heading", { level: 3, name: "Items" })
      ).toBeTruthy();
      expect(
        screen.getByText(
          "Judges choose by title, in this order, and documents print them in it."
        )
      ).toBeTruthy();
      const rows = within(itemsSection()).getAllByRole("listitem");
      expect(
        rows.map((row) => row.querySelector("button")?.textContent)
      ).toEqual(["Video (CVP)", "On the papers", "By telephone"]);
    });

    it("says there are none yet", async () => {
      serve([{ ...HEARINGS, items: [] }]);
      render(
        <ManageLists code="DT" name="Decision Tribunal" listId="hearings" />
      );
      expect(await screen.findByText("No items yet.")).toBeTruthy();
    });

    it("badges a retired item and an item with no wording, in words, and counts like the Overview", async () => {
      await open("hearings");
      const rows = within(itemsSection()).getAllByRole("listitem");
      const row = (title: string) =>
        rows.find(
          (r) => r.querySelector("button")?.textContent === title
        ) as HTMLElement;
      expect(within(row("By telephone")).getByText("Retired")).toBeTruthy();
      expect(within(row("By telephone")).queryByText("No wording")).toBeNull();
      expect(within(row("Video (CVP)")).queryByText("No wording")).toBeNull();
      const flagged = within(row("On the papers")).getByText("No wording");
      expect(flagged.className).toContain(SOFT_TONE_CLASS.amber);
      // The same function as the Overview: one active item without wording, none retired.
      expect(emptyItems(HEARINGS).map((i) => i.id)).toEqual(["paper"]);
      expect(screen.getAllByText("No wording")).toHaveLength(1);
      // Read with the item: the badge is its description.
      expect(
        screen
          .getByRole("button", { name: "On the papers" })
          .getAttribute("aria-describedby")
      ).toBe(flagged.parentElement?.id);
    });
  });

  describe("the item drawer", () => {
    it("opens the item with a field per part, and the list stays in view", async () => {
      const user = await open("hearings");
      await user.click(screen.getByRole("button", { name: "Video (CVP)" }));
      const form = drawer("Edit “Video (CVP)”");
      expect(within(form).getByLabelText(/^Title/)).toHaveProperty(
        "value",
        "Video (CVP)"
      );
      expect(within(form).getByText("Wording")).toBeTruthy();
      expect(within(form).getByText("By video.")).toBeTruthy();
      expect(within(form).getByLabelText(/^Rooms/)).toHaveProperty(
        "value",
        "1\n2"
      );
      expect(within(form).getByLabelText(/^Short name/)).toHaveProperty(
        "value",
        "CVP"
      );
      // The list is still on the page behind the drawer (inert, not removed).
      expect(
        screen.getByRole("button", { name: "On the papers", hidden: true })
      ).toBeTruthy();
      expect(
        screen.getByRole("heading", { name: "Items", hidden: true })
      ).toBeTruthy();
    });

    it("moves focus into the drawer, closes on Escape and gives focus back to the row", async () => {
      const user = await open("hearings");
      const row = screen.getByRole("button", { name: "Video (CVP)" });
      await user.click(row);
      const form = drawer("Edit “Video (CVP)”");
      await waitFor(() =>
        expect(form.contains(document.activeElement)).toBe(true)
      );
      await user.keyboard("{Escape}");
      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
      expect(document.activeElement).toBe(row);
      // The page is not inert any more.
      expect(
        screen.getByRole("button", { name: "On the papers" })
      ).toBeTruthy();
    });

    it("closes with Close when nothing changed, without asking", async () => {
      const user = await open("hearings");
      const row = screen.getByRole("button", { name: "On the papers" });
      await user.click(row);
      await user.click(
        within(drawer("Edit “On the papers”")).getByRole("button", {
          name: "Close",
        })
      );
      expect(screen.queryByRole("alertdialog")).toBeNull();
      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
      expect(document.activeElement).toBe(row);
    });

    it("edits an item's parts, lines one per line, and retires it", async () => {
      const user = await open("hearings");
      await user.click(screen.getByRole("button", { name: "Video (CVP)" }));
      const form = drawer("Edit “Video (CVP)”");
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
          values: {
            wording: "By video.",
            rooms: ["1", "2", "3"],
            short: "CVP",
          },
        },
      ]);
      expect(toast.success).toHaveBeenCalledWith("Saved “Video (CVP)”");
    });

    it("adds an item, keeps it as itself though the list could not load again, and returns focus to its row", async () => {
      const user = await open("hearings");
      const served = request.getMockImplementation();
      request.mockImplementation(
        async (endpoint: string, options?: RequestInit) => {
          const method = options?.method ?? "GET";
          if (method === "POST" && endpoint.endsWith("/items"))
            return {
              data: {
                id: "remote",
                title: "Remote",
                values: {},
                retired: false,
              },
              status: 201,
            };
          if (method === "GET" && endpoint === "/admin/document-content/lists")
            throw new Error("offline");
          return served?.(endpoint, options) as ReturnType<typeof request>;
        }
      );
      await user.click(screen.getByRole("button", { name: "Add an item" }));
      const form = drawer("New item");
      await user.click(within(form).getByLabelText(/^Title/));
      await user.paste("Remote");
      await user.click(within(form).getByRole("button", { name: /Save item/ }));
      // Edited as the item saved, so a second save changes it, not adds another.
      const saved = await screen.findByRole("dialog", {
        name: "Edit “Remote”",
      });
      await user.click(within(saved).getByLabelText(/^Retired/));
      await user.click(
        within(saved).getByRole("button", { name: /Save item/ })
      );
      await waitFor(() => expect(calls("PUT")).toHaveLength(1));
      expect(calls("PUT")[0][0]).toBe(
        "/admin/document-content/lists/hearings/items/remote"
      );
      expect(calls("POST")).toHaveLength(1);
    });

    it("needs a title to save: the button stays enabled, and an empty title gets a linked error summary, focus and no request (AC-X7)", async () => {
      const user = await open("hearings");
      await user.click(screen.getByRole("button", { name: "Add an item" }));
      const form = drawer("New item");
      const save = within(form).getByRole("button", { name: /Save item/ });
      expect(save.matches(":disabled")).toBe(false);
      expect(save.getAttribute("aria-disabled")).toBeNull();
      await user.click(save);

      const summary = await within(form).findByRole("alert");
      expect(within(summary).getByText("There's a problem")).toBeTruthy();
      const link = within(summary).getByRole("link", { name: "Enter a title" });
      expect(document.activeElement).toBe(summary);
      const title = within(form).getByLabelText(/^Title/);
      expect(title.getAttribute("aria-invalid")).toBe("true");
      expect(title.getAttribute("aria-describedby")).toContain("-error");
      expect(
        within(form).getByText("Enter a title", { selector: "span" })
      ).toBeTruthy();
      expect(calls("POST")).toHaveLength(0);
      expect(toast.success).not.toHaveBeenCalled();

      await user.click(link);
      expect(document.activeElement).toBe(title);
      await user.type(title, "Remote");
      expect(within(form).queryByRole("alert")).toBeNull();
      expect(title.getAttribute("aria-invalid")).toBeNull();
    });

    it("keeps the list from saving over an item's unsaved changes", async () => {
      const user = await open("hearings");
      await user.type(screen.getByLabelText("Name"), "s");
      const saveList = screen.getByRole("button", { name: "Save list" });
      await user.click(screen.getByRole("button", { name: "Video (CVP)" }));
      const form = drawer("Edit “Video (CVP)”");
      await user.click(within(form).getByLabelText(/^Retired/));
      // Saving the list loads it again, which would lose the item's change.
      expect(saveList.matches(":disabled")).toBe(true);
      expect(
        screen.getByText(/Save or close the item you are editing/)
      ).toBeTruthy();
      await user.click(within(form).getByRole("button", { name: /Save item/ }));
      await waitFor(() => expect(calls("PUT")).toHaveLength(1));
      await waitFor(() => expect(saveList.matches(":disabled")).toBe(false));
      expect(
        screen.queryByText(/Save or close the item you are editing/)
      ).toBeNull();
    });

    it("cannot be closed while the item saves", async () => {
      const user = await open("hearings");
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
      const form = drawer("Edit “Video (CVP)”");
      await user.click(within(form).getByLabelText(/^Retired/));
      await user.click(within(form).getByRole("button", { name: /Save item/ }));
      await user.keyboard("{Escape}");
      expect(screen.queryByRole("alertdialog")).toBeNull();
      expect(
        screen.getByRole("dialog", { name: "Edit “Video (CVP)”" })
      ).toBeTruthy();
      expect(
        within(form)
          .getByRole("button", { name: "Close item" })
          .matches(":disabled")
      ).toBe(true);
      finish();
      await waitFor(() =>
        expect(
          within(screen.getByRole("dialog"))
            .getByRole("button", { name: /Save item/ })
            .matches(":disabled")
        ).toBe(false)
      );
    });
  });

  describe("unsaved changes in the drawer", () => {
    it("asks in an alert dialog, not window.confirm, and Keep editing stays", async () => {
      const confirm = vi.spyOn(window, "confirm");
      const user = await open("hearings");
      await user.click(screen.getByRole("button", { name: "Video (CVP)" }));
      await user.type(
        within(drawer("Edit “Video (CVP)”")).getByLabelText(/^Title/),
        "!"
      );
      await user.keyboard("{Escape}");
      const ask = await screen.findByRole("alertdialog", {
        name: "Discard your unsaved changes to this item?",
      });
      expect(
        within(ask).getByText("What you changed in “Video (CVP)” is lost.")
      ).toBeTruthy();
      await user.click(
        within(ask).getByRole("button", { name: "Keep editing" })
      );
      await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
      const form = drawer("Edit “Video (CVP)”");
      expect(within(form).getByLabelText(/^Title/)).toHaveProperty(
        "value",
        "Video (CVP)!"
      );
      expect(confirm).not.toHaveBeenCalled();
      confirm.mockRestore();
    });

    it("Discard changes closes the drawer, sends nothing and gives focus back to the row", async () => {
      const user = await open("hearings");
      const row = screen.getByRole("button", { name: "Video (CVP)" });
      await user.click(row);
      const form = drawer("Edit “Video (CVP)”");
      await user.type(within(form).getByLabelText(/^Title/), "!");
      await user.click(
        within(form).getByRole("button", { name: "Close item" })
      );
      await user.click(
        within(await screen.findByRole("alertdialog")).getByRole("button", {
          name: "Discard changes",
        })
      );
      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
      expect(
        request.mock.calls.filter(([, o]) => o?.method === "PUT")
      ).toHaveLength(0);
      expect(document.activeElement).toBe(row);
      // Opened again, the item is as saved.
      await user.click(row);
      expect(
        within(drawer("Edit “Video (CVP)”")).getByLabelText(/^Title/)
      ).toHaveProperty("value", "Video (CVP)");
    });
  });

  describe("delete", () => {
    it("asks with an alert dialog naming the item, and says why an item a draft chose cannot be deleted", async () => {
      const user = await open("hearings");
      await user.click(screen.getByRole("button", { name: "On the papers" }));
      await user.click(
        within(drawer("Edit “On the papers”")).getByRole("button", {
          name: "Delete item",
        })
      );
      const ask = await screen.findByRole("alertdialog", {
        name: "Delete “On the papers”?",
      });
      // Asked first: an item's wording cannot be got back.
      expect(calls("DELETE")).toHaveLength(0);
      await user.click(
        within(ask).getByRole("button", { name: "Delete item" })
      );
      await waitFor(() =>
        expect(toast.error).toHaveBeenCalledWith(
          expect.stringContaining("Retire it instead")
        )
      );
      expect(calls("DELETE")).toHaveLength(1);
      // The item and its drawer stay.
      expect(
        screen.getByRole("dialog", { name: "Edit “On the papers”" })
      ).toBeTruthy();
    });

    it("Keep it deletes nothing", async () => {
      const user = await open("hearings");
      await user.click(screen.getByRole("button", { name: "On the papers" }));
      await user.click(
        within(drawer("Edit “On the papers”")).getByRole("button", {
          name: "Delete item",
        })
      );
      await user.click(
        within(await screen.findByRole("alertdialog")).getByRole("button", {
          name: "Keep it",
        })
      );
      expect(calls("DELETE")).toHaveLength(0);
    });

    it("deletes the item, closes the drawer and loads the list again", async () => {
      const user = await open("hearings");
      const served = request.getMockImplementation();
      let gone = false;
      request.mockImplementation(
        async (endpoint: string, options?: RequestInit) => {
          if (options?.method === "DELETE") {
            gone = true;
            return { data: undefined, status: 204 };
          }
          const got = (await served?.(endpoint, options)) as {
            data?: { lists?: ContentList[] };
          };
          if (gone && got.data?.lists)
            return {
              ...got,
              data: {
                lists: got.data.lists.map((l) => ({
                  ...l,
                  items: l.items.filter((i) => i.id !== "old"),
                })),
              },
            } as ReturnType<typeof request> extends Promise<infer R>
              ? R
              : never;
          return got as never;
        }
      );
      await user.click(screen.getByRole("button", { name: "By telephone" }));
      await user.click(
        within(drawer("Edit “By telephone”")).getByRole("button", {
          name: "Delete item",
        })
      );
      await user.click(
        within(await screen.findByRole("alertdialog")).getByRole("button", {
          name: "Delete item",
        })
      );
      await waitFor(() => expect(calls("DELETE")).toHaveLength(1));
      expect(calls("DELETE")[0][0]).toBe(
        "/admin/document-content/lists/hearings/items/old"
      );
      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
      expect(toast.success).toHaveBeenCalledWith("Deleted “By telephone”");
      // Its row is gone: focus is on Add an item.
      await waitFor(() =>
        expect(document.activeElement).toBe(
          screen.getByRole("button", { name: "Add an item" })
        )
      );
    });

    it("has no Delete item for a new item", async () => {
      const user = await open("hearings");
      await user.click(screen.getByRole("button", { name: "Add an item" }));
      expect(
        within(drawer("New item")).queryByRole("button", {
          name: "Delete item",
        })
      ).toBeNull();
    });
  });

  describe("reorder with buttons", () => {
    it("puts items in a new order as a whole", async () => {
      const user = await open("hearings");
      await user.click(
        screen.getByRole("button", { name: "Move On the papers up" })
      );
      await waitFor(() => expect(calls("PUT")).toHaveLength(1));
      expect(calls("PUT")[0]).toEqual([
        "/admin/document-content/lists/hearings/order",
        { item_ids: ["paper", "cvp", "old"] },
      ]);
    });

    it("moves down, and has no Move up on the first item or Move down on the last", async () => {
      const user = await open("hearings");
      expect(
        screen
          .getByRole("button", { name: "Move Video (CVP) up" })
          .matches(":disabled")
      ).toBe(true);
      expect(
        screen
          .getByRole("button", { name: "Move By telephone down" })
          .matches(":disabled")
      ).toBe(true);
      await user.click(
        screen.getByRole("button", { name: "Move Video (CVP) down" })
      );
      await waitFor(() =>
        expect(calls("PUT")).toEqual([
          [
            "/admin/document-content/lists/hearings/order",
            { item_ids: ["paper", "cvp", "old"] },
          ],
        ])
      );
    });

    it("says why when the order could not be saved", async () => {
      const user = await open("hearings");
      const served = request.getMockImplementation();
      request.mockImplementation(
        async (endpoint: string, options?: RequestInit) => {
          if (options?.method === "PUT" && endpoint.endsWith("/order"))
            throw new Error("offline");
          return served?.(endpoint, options) as ReturnType<typeof request>;
        }
      );
      await user.click(
        screen.getByRole("button", { name: "Move On the papers up" })
      );
      await waitFor(() => expect(toast.error).toHaveBeenCalled());
    });
  });

  describe("search", () => {
    it("is there for more than five items, and not for five", async () => {
      await open("five");
      expect(screen.queryByRole("searchbox")).toBeNull();
    });

    it("filters by title and by wording, and puts the move buttons out of use while it is active", async () => {
      const user = await open("many");
      const box = screen.getByRole("searchbox", {
        name: "Search the items of Many items",
      });
      expect(
        screen
          .getByRole("button", { name: "Move Bravo down" })
          .matches(":disabled")
      ).toBe(false);
      await user.type(box, "tribunal");
      expect(screen.getByRole("button", { name: "Charlie" })).toBeTruthy();
      expect(screen.queryByRole("button", { name: "Alpha" })).toBeNull();
      expect(
        screen
          .getByRole("button", { name: "Move Charlie up" })
          .matches(":disabled")
      ).toBe(true);
      expect(
        screen
          .getByRole("button", { name: "Move Charlie down" })
          .matches(":disabled")
      ).toBe(true);
      expect(
        screen.getByText("1 of 6 items match. Clear the search to move items.")
      ).toBeTruthy();
      await user.clear(box);
      expect(
        screen
          .getByRole("button", { name: "Move Bravo down" })
          .matches(":disabled")
      ).toBe(false);
      await user.type(box, "ALPHA");
      expect(screen.getByRole("button", { name: "Alpha" })).toBeTruthy();
    });

    it("says so when nothing matches", async () => {
      const user = await open("many");
      await user.type(screen.getByRole("searchbox"), "zzz");
      expect(
        screen.getByText("No item of Many items matches “zzz”.")
      ).toBeTruthy();
      expect(within(itemsSection()).queryByRole("listitem")).toBeNull();
    });

    it("opens a found item in the drawer", async () => {
      const user = await open("many");
      await user.type(screen.getByRole("searchbox"), "tribunal");
      await user.click(screen.getByRole("button", { name: "Charlie" }));
      expect(drawer("Edit “Charlie”")).toBeTruthy();
    });
  });
});
