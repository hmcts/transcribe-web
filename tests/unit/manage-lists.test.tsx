import { act, render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ManageLists } from "@/components/manage/content-lists";
import type { ContentList, LegalTextHistoryPage } from "@/lib/admin-api";
import { apiClient } from "@/lib/api-client";
import { prepareForJurisdictionSwitch } from "@/lib/jurisdiction-switch";

// DIAAT-564 M-4, S-6.4 (manageother-14): Content lists, lists left and the chosen list on the
// right. These carry the list, part and save-bar cases of content-lists-admin.test.tsx; the item
// cases (the Items section and its drawer, manageother-31) are in manage-list-items.test.tsx,
// with the cases that cross the two kept here.

const push = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, replace: vi.fn() }),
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
    {
      id: "old",
      title: "By telephone",
      values: {},
      retired: true,
    },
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

const ANONYMITY: ContentList = {
  id: "anonymity",
  name: "Anonymity",
  parts: [
    { id: "text", name: "Text", tag: "AnonymityText", kind: "long_text" },
  ],
  items: [
    {
      id: "a1",
      title: "Anonymous",
      values: { text: "No names." },
      retired: false,
    },
  ],
  used_by: [],
  parts_used_by: {},
};

/** One change to the legal wording (DIAAT-527). */
const HISTORY: LegalTextHistoryPage = {
  saves: [
    {
      number: 1,
      saved_at: "2026-12-17T10:30:00Z",
      saved_by: { id: "u2", email: "b@example.test", name: "B Manager" },
      changes: [
        {
          list_id: "hearings",
          list_name: "Hearing types",
          item_id: "cvp",
          item_title: "Video (CVP)",
          change: "changed",
          field: "Wording",
          before: "In person.",
          after: "By video.",
        },
      ],
    },
  ],
  more: false,
};

/** A fake of the API: the lists, and each change to them. */
function serve(lists: ContentList[] = [FRAMEWORKS, HEARINGS, ANONYMITY]) {
  let current = lists;
  request.mockImplementation(
    async (endpoint: string, options?: RequestInit) => {
      const method = options?.method ?? "GET";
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
      const listMatch = endpoint.match(
        /^\/admin\/document-content\/lists\/([^/]+)$/
      );
      if (listMatch && method === "PUT") {
        const body = JSON.parse(String(options?.body));
        const was = current.find((l) => l.id === listMatch[1]) as ContentList;
        const saved: ContentList = {
          ...was,
          name: body.name,
          parts: body.parts.map(
            (p: { id?: string; name: string; kind: string }, i: number) => ({
              ...p,
              id: p.id ?? `n${i}`,
              tag: p.name.replace(/\s/g, ""),
            })
          ),
        };
        current = current.map((l) => (l.id === saved.id ? saved : l));
        return { data: saved, status: 200 };
      }
      if (listMatch && method === "DELETE") {
        current = current.filter((l) => l.id !== listMatch[1]);
        return { data: undefined, status: 204 };
      }
      if (endpoint === "/admin/document-content/history")
        return { data: HISTORY, status: 200 };
      if (method === "PUT" && endpoint.endsWith("/order"))
        return { data: undefined, status: 204 };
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

/**
 * The page the way the route mounts it: the address picks the list, and `push` moves the
 * address (a link in the page is there to leave by).
 */
function Page({ start }: { start?: string }) {
  const [listId, setListId] = useState<string | undefined>(start);
  push.mockImplementation((href: string) => {
    const match = href.match(/^\/manage\/lists\/(.+)$/);
    act(() => setListId(match ? decodeURIComponent(match[1]) : undefined));
  });
  return (
    <>
      <a href="/manage/people">People</a>
      <ManageLists code="DT" name="Decision Tribunal" listId={listId} />
    </>
  );
}

async function open(start?: string) {
  serve();
  const user = userEvent.setup();
  render(<Page start={start} />);
  await screen.findByRole("list", { name: "Lists" });
  return user;
}

const listButton = (name: RegExp | string) =>
  within(screen.getByRole("list", { name: "Lists" })).getByRole("button", {
    name,
  });

describe("Manage > Content lists", () => {
  beforeEach(() => {
    request.mockReset();
    push.mockReset();
    vi.mocked(toast.success).mockClear();
    vi.mocked(toast.error).mockClear();
  });

  describe("the page", () => {
    it("says what the lists are for, in the jurisdiction's name", async () => {
      await open();
      expect(
        screen.getByText(
          /templates offer in their questions and print in their boxes/
        ).textContent
      ).toBe(
        "The wording Decision Tribunal templates offer in their questions and print in their boxes: legal frameworks, hearing types or anything else. Changes apply to this jurisdiction only, and to new drafts straight away."
      );
    });

    it("lists the jurisdiction's lists on the left, in words, and opens the first", async () => {
      await open();
      const lists = screen.getByRole("list", { name: "Lists" });
      const rows = within(lists).getAllByRole("button");
      expect(rows.map((row) => row.textContent)).toEqual([
        "Legal frameworks0 items",
        // One item is retired (not counted), one has no wording: the words say so, not only a dot.
        "Hearing types2 items · 1 without wording",
        "Anonymity1 item",
      ]);
      expect(rows[0].getAttribute("aria-current")).toBe("true");
      expect(rows[1].getAttribute("aria-current")).toBeNull();
      // The dot is decoration.
      expect(rows[1].querySelector("[aria-hidden='true']")).not.toBeNull();
      expect(rows[0].querySelector("[aria-hidden='true']")).toBeNull();
      expect(
        screen.getByRole("heading", { level: 2, name: "Legal frameworks" })
      ).toBeTruthy();
      expect(screen.getByText("CONTENT LIST")).toBeTruthy();
    });

    it("opens the history of the wording beside the lists, and gives focus back when it closes (DIAAT-527)", async () => {
      const user = await open();
      const button = screen.getByRole("button", { name: "History" });
      await user.click(button);
      const drawer = await screen.findByRole("dialog", {
        name: "Content lists history · Decision Tribunal",
      });
      expect(await within(drawer).findByText(/B Manager/)).toBeTruthy();
      expect(within(drawer).getByText("In person.")).toBeTruthy();
      expect(within(drawer).getByText("By video.")).toBeTruthy();
      await user.keyboard("{Escape}");
      await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
      expect(document.activeElement).toBe(button);
    });

    it("shows the list the address names", async () => {
      await open("hearings");
      expect(listButton(/Hearing types/).getAttribute("aria-current")).toBe(
        "true"
      );
      expect(
        screen.getByRole("heading", { level: 2, name: "Hearing types" })
      ).toBeTruthy();
    });

    it("moves the address to the list picked and focuses its heading", async () => {
      const user = await open();
      await user.click(listButton(/Anonymity/));
      expect(push).toHaveBeenCalledWith("/manage/lists/anonymity");
      const heading = await screen.findByRole("heading", {
        level: 2,
        name: "Anonymity",
      });
      await waitFor(() => expect(document.activeElement).toBe(heading));
      expect(listButton(/Anonymity/).getAttribute("aria-current")).toBe("true");
    });

    it("says so when the address names a list there is not", async () => {
      await open("gone");
      expect(
        screen.getByText(
          "There’s no list at that address. Choose one from the lists."
        )
      ).toBeTruthy();
      expect(screen.queryByRole("heading", { level: 2 })).toBeNull();
      expect(
        listButton(/Legal frameworks/).getAttribute("aria-current")
      ).toBeNull();
    });

    it("says there are none, with Add a list, when the jurisdiction has no lists", async () => {
      serve([]);
      render(<Page />);
      expect(
        await screen.findByRole("heading", {
          level: 2,
          name: "Decision Tribunal has no content lists yet",
        })
      ).toBeTruthy();
      expect(
        screen.getByText(
          "A list holds wording its templates offer in their questions and print in their boxes: legal frameworks, hearing types or anything else."
        )
      ).toBeTruthy();
      expect(
        screen.getAllByRole("button", { name: "Add a list" })
      ).toHaveLength(1);
      expect(screen.getByText("No lists yet")).toBeTruthy();
    });

    it("says there are none against an API from before content lists", async () => {
      request.mockImplementation(async () => ({
        error: "Not Found",
        status: 404,
      }));
      render(<Page />);
      expect(
        await screen.findByRole("heading", {
          name: "Decision Tribunal has no content lists yet",
        })
      ).toBeTruthy();
      expect(screen.queryByRole("alert")).toBeNull();
      expect(toast.error).not.toHaveBeenCalled();
    });

    it("tells a failed first load, and tries again", async () => {
      serve();
      request.mockImplementationOnce(async () => ({
        error: "HTTP error! status: 500",
        status: 500,
      }));
      const user = userEvent.setup();
      render(<Page />);
      expect(await screen.findByRole("alert")).toBeTruthy();
      await user.click(screen.getByRole("button", { name: "Try again" }));
      expect(await screen.findByRole("list", { name: "Lists" })).toBeTruthy();
    });

    it("waits for a jurisdiction to work in", () => {
      render(<ManageLists code={null} name={null} />);
      expect(
        screen.getByText(/not working in a jurisdiction yet/)
      ).toBeTruthy();
      expect(request).not.toHaveBeenCalled();
    });
  });

  describe("the chosen list", () => {
    it("names the templates that use it as plain text, and cannot be deleted while they do", async () => {
      const user = await open("hearings");
      const used = screen.getByText(
        "Templates choose from this list: DT decision. It can’t be deleted while they do."
      );
      expect(used.querySelector("a")).toBeNull();
      const del = screen.getByRole("button", { name: /Delete list/ });
      expect(del.getAttribute("aria-disabled")).toBe("true");
      expect(del.getAttribute("aria-describedby")).toBe(used.id);
      await user.click(del);
      // Nothing opens; the reason is said.
      expect(screen.queryByRole("alertdialog")).toBeNull();
      expect(toast.error).toHaveBeenCalledWith(
        "“Hearing types” can’t be deleted: 1 template chooses from it"
      );
      expect(calls("DELETE")).toEqual([]);
    });

    it("says no template uses a list that none does", async () => {
      await open("anonymity");
      expect(screen.getByText("No template uses this list yet.")).toBeTruthy();
      expect(
        screen
          .getByRole("button", { name: /Delete list/ })
          .getAttribute("aria-disabled")
      ).toBeNull();
    });

    it("flags items with no wording, in words and amber, and counts the same as the Overview", async () => {
      await open("hearings");
      const notice = screen.getByText(/no wording yet/);
      expect(notice.textContent).toBe(
        "1 item has no wording yet: “On the papers”. Documents print nothing for it, or the box’s “when nothing is chosen” text."
      );
      expect(
        notice.closest("[data-variant]")?.getAttribute("data-variant")
      ).toBe("amber");
      // The retired item is not counted.
      expect(notice.textContent).not.toMatch(/telephone/);
    });

    it("shows no notice when every item has its wording", async () => {
      await open("anonymity");
      expect(screen.queryByText(/no wording yet/)).toBeNull();
    });

    it("says what is saved with Save list and what is saved one at a time", async () => {
      await open("anonymity");
      expect(
        screen.getByText(/The name and parts are saved with/).textContent
      ).toBe(
        "The name and parts are saved with Save list. Items are saved one at a time, as you change them."
      );
    });

    it("has the one History button, for every list together, and nothing marked Proposed", async () => {
      await open("anonymity");
      expect(screen.getAllByRole("button", { name: /History/ })).toHaveLength(
        1
      );
      expect(screen.queryByText("Proposed")).toBeNull();
    });
  });

  describe("the parts", () => {
    it("is a table of parts with the fixed Title first", async () => {
      await open("hearings");
      const table = screen.getByRole("table", {
        name: "Parts of Hearing types",
      });
      expect(
        within(table)
          .getAllByRole("columnheader")
          .map((h) => h.textContent)
      ).toEqual(["Part", "Kind", "Word box tag", "Actions"]);
      const rows = within(table).getAllByRole("row");
      expect(rows[1].textContent).toContain("Title");
      expect(rows[1].textContent).toContain("Short text");
      expect(rows[1].textContent).toContain(
        "Every item has one. Judges choose by it."
      );
      expect(screen.getByLabelText("Name of part 1")).toHaveProperty(
        "value",
        "Wording"
      );
      expect(
        within(table).getByText("Rooms", { selector: "code" })
      ).toBeTruthy();
    });

    it("keeps the name of a part a template prints, and fixes its kind and keeps it", async () => {
      await open("hearings");
      const kind = screen.getByRole("combobox", { name: "Kind of Wording" });
      expect(kind.matches(":disabled")).toBe(true);
      const note = screen.getByText(
        "Printed by “DT decision”: it stays, and its kind can’t change."
      );
      expect(kind.getAttribute("aria-describedby")).toBe(note.id);
      expect(screen.getByLabelText("Name of part 1").matches(":disabled")).toBe(
        false
      );
      const remove = screen.getByRole("button", { name: "Remove Wording" });
      expect(remove.matches(":disabled")).toBe(true);
      expect(remove.getAttribute("aria-describedby")).toBe(note.id);
      expect(
        screen
          .getByRole("button", { name: "Remove Rooms" })
          .matches(":disabled")
      ).toBe(false);
      expect(
        screen
          .getByRole("combobox", { name: "Kind of Rooms" })
          .matches(":disabled")
      ).toBe(false);
    });

    it("shows 'Shown once saved' for a part that has no tag yet, and focuses its name", async () => {
      const user = await open("anonymity");
      await user.click(screen.getByRole("button", { name: "Add a part" }));
      expect(screen.getByText("Shown once saved")).toBeTruthy();
      expect(document.activeElement).toBe(
        screen.getByLabelText("Name of part 2")
      );
    });

    it("removes a part, says so, and returns focus to Add a part", async () => {
      const user = await open("hearings");
      await user.click(screen.getByRole("button", { name: "Remove Rooms" }));
      expect(screen.queryByLabelText("Name of part 2")).toBeNull();
      expect(document.activeElement).toBe(
        screen.getByRole("button", { name: "Add a part" })
      );
      expect(
        document.querySelector("[data-slot='lists-status']")?.textContent
      ).toBe("Part “Rooms” removed. Save the list to keep the change.");
    });
  });

  describe("the save bar", () => {
    it("is not there until the name or parts change", async () => {
      await open("anonymity");
      expect(screen.queryByText(/Unsaved changes to/)).toBeNull();
    });

    it("appears with the name when the name changes, and goes when it is put back", async () => {
      const user = await open("anonymity");
      await user.type(screen.getByLabelText("Name"), "s");
      expect(screen.getByText("Unsaved changes to Anonymity")).toBeTruthy();
      expect(screen.getByRole("button", { name: "Discard" })).toBeTruthy();
      expect(screen.getByRole("button", { name: "Save list" })).toBeTruthy();
      await user.type(screen.getByLabelText("Name"), "{Backspace}");
      expect(screen.queryByText(/Unsaved changes to/)).toBeNull();
    });

    it("appears when a part is added or its kind changes", async () => {
      const user = await open("anonymity");
      await user.click(screen.getByRole("combobox", { name: "Kind of Text" }));
      await user.click(await screen.findByRole("option", { name: "Lines" }));
      expect(screen.getByText("Unsaved changes to Anonymity")).toBeTruthy();
    });

    it("saves the name and parts together with one PUT, and clears the bar", async () => {
      const user = await open("anonymity");
      await user.clear(screen.getByLabelText("Name"));
      await user.type(screen.getByLabelText("Name"), "Anonymity orders ");
      await user.click(screen.getByRole("button", { name: "Add a part" }));
      await user.type(screen.getByLabelText("Name of part 2"), "Pages");
      await user.click(screen.getByRole("combobox", { name: "Kind of Pages" }));
      await user.click(await screen.findByRole("option", { name: "Lines" }));
      await user.click(screen.getByRole("button", { name: "Save list" }));

      await waitFor(() => expect(calls("PUT")).toHaveLength(1));
      expect(calls("PUT")[0]).toEqual([
        "/admin/document-content/lists/anonymity",
        {
          name: "Anonymity orders",
          parts: [
            {
              id: "text",
              name: "Text",
              tag: "AnonymityText",
              kind: "long_text",
            },
            { name: "Pages", kind: "lines" },
          ],
        },
      ]);
      expect(toast.success).toHaveBeenCalledWith(
        "Saved the list “Anonymity orders”"
      );
      await waitFor(() =>
        expect(screen.queryByText(/Unsaved changes to/)).toBeNull()
      );
      // It stays open, with the saved name, and the new part has its tag.
      expect(
        screen.getByRole("heading", { level: 2, name: "Anonymity orders" })
      ).toBeTruthy();
      expect(screen.getByText("Pages", { selector: "code" })).toBeTruthy();
      expect(screen.getByRole("status").textContent).toBe(
        "Saved the list “Anonymity orders”"
      );
    });

    it("keeps Save list from saving over an item's unsaved changes, and says why", async () => {
      const user = await open("hearings");
      await user.type(screen.getByLabelText("Name"), "s");
      const saveList = screen.getByRole("button", { name: "Save list" });
      expect(saveList.matches(":disabled")).toBe(false);
      await user.click(screen.getByRole("button", { name: "Video (CVP)" }));
      const form = screen.getByRole("dialog", { name: "Edit “Video (CVP)”" });
      await user.type(within(form).getByLabelText(/Title/), "!");
      // Saving the list loads it again, which would lose the item's change.
      expect(saveList.matches(":disabled")).toBe(true);
      const why = screen.getByText(/Save or close the item you are editing/);
      expect(saveList.getAttribute("aria-describedby")).toBe(why.id);
    });

    it("sends and takes the trimmed name as saved, and locks the items while it saves", async () => {
      const user = await open("hearings");
      const served = request.getMockImplementation();
      let finish: () => void = () => undefined;
      request.mockImplementation((endpoint: string, options?: RequestInit) =>
        options?.method === "PUT" &&
        endpoint === "/admin/document-content/lists/hearings"
          ? new Promise((resolve) => {
              finish = () =>
                resolve(
                  served?.(endpoint, options) as ReturnType<typeof request>
                );
            })
          : (served?.(endpoint, options) as ReturnType<typeof request>)
      );
      const name = screen.getByLabelText("Name") as HTMLInputElement;
      await user.type(name, "  ");
      await user.click(screen.getByRole("button", { name: "Save list" }));
      // Saving the list loads it again: no item can be opened or moved meanwhile.
      expect(
        screen.getByRole("button", { name: "Video (CVP)" }).matches(":disabled")
      ).toBe(true);
      expect(
        screen
          .getByRole("button", { name: "Move Video (CVP) down" })
          .matches(":disabled")
      ).toBe(true);
      expect(
        screen.getByRole("button", { name: "Add an item" }).matches(":disabled")
      ).toBe(true);
      expect(calls("PUT")[0]).toEqual([
        "/admin/document-content/lists/hearings",
        {
          name: "Hearing types",
          parts: [
            {
              id: "wording",
              name: "Wording",
              tag: "Wording",
              kind: "long_text",
            },
            { id: "rooms", name: "Rooms", tag: "Rooms", kind: "lines" },
          ],
        },
      ]);
      finish();
      await waitFor(() => expect(name.value).toBe("Hearing types"));
      await waitFor(() =>
        expect(
          screen
            .getByRole("button", { name: "Video (CVP)" })
            .matches(":disabled")
        ).toBe(false)
      );
      expect(screen.queryByText(/Unsaved changes to/)).toBeNull();
    });

    it("Discard puts back what is saved and sends nothing", async () => {
      const user = await open("hearings");
      await user.type(screen.getByLabelText("Name"), " x");
      await user.click(screen.getByRole("button", { name: "Remove Rooms" }));
      await user.click(screen.getByRole("button", { name: "Discard" }));
      expect(screen.getByLabelText("Name")).toHaveProperty(
        "value",
        "Hearing types"
      );
      expect(screen.getByLabelText("Name of part 2")).toBeTruthy();
      expect(screen.queryByText(/Unsaved changes to/)).toBeNull();
      expect(calls("PUT")).toEqual([]);
      expect(calls("DELETE")).toEqual([]);
    });

    it("asks for a name before it sends, with the error pattern, and does not send", async () => {
      const user = await open("anonymity");
      await user.clear(screen.getByLabelText("Name"));
      await user.click(screen.getByRole("button", { name: "Save list" }));
      const summary = await screen.findByRole("alert");
      expect(within(summary).getByText("There's a problem")).toBeTruthy();
      expect(
        within(summary).getByRole("link", { name: "Enter a name for the list" })
      ).toBeTruthy();
      expect(screen.getByLabelText("Name").getAttribute("aria-invalid")).toBe(
        "true"
      );
      expect(calls("PUT")).toEqual([]);
    });

    it("asks for a name of every part before it sends", async () => {
      const user = await open("anonymity");
      await user.click(screen.getByRole("button", { name: "Add a part" }));
      await user.click(screen.getByRole("button", { name: "Save list" }));
      const summary = await screen.findByRole("alert");
      expect(
        within(summary).getByRole("link", { name: "Enter a name for part 2" })
      ).toBeTruthy();
      expect(
        screen.getByLabelText("Name of part 2").getAttribute("aria-invalid")
      ).toBe("true");
      expect(calls("PUT")).toEqual([]);
    });

    it("says why a save failed and keeps what was typed", async () => {
      const user = await open("anonymity");
      await user.type(screen.getByLabelText("Name"), "s");
      request.mockImplementation(async () => ({
        error: "Something about that name",
        status: 409,
      }));
      await user.click(screen.getByRole("button", { name: "Save list" }));
      await waitFor(() =>
        expect(toast.error).toHaveBeenCalledWith("Something about that name")
      );
      expect(screen.getByLabelText("Name")).toHaveProperty(
        "value",
        "Anonymitys"
      );
      expect(screen.getByText("Unsaved changes to Anonymity")).toBeTruthy();
    });

    it("holds a jurisdiction switch while there is something unsaved", async () => {
      const user = await open("anonymity");
      await prepareForJurisdictionSwitch();
      await user.type(screen.getByLabelText("Name"), "s");
      await expect(prepareForJurisdictionSwitch()).rejects.toMatchObject({
        step: "unsaved_changes",
      });
    });
  });

  describe("unsaved changes", () => {
    it("asks before another list opens, and Keep editing stays", async () => {
      const user = await open("anonymity");
      await user.type(screen.getByLabelText("Name"), "s");
      await user.click(listButton(/Hearing types/));
      const dialog = await screen.findByRole("alertdialog", {
        name: "Leave “Anonymity” without saving?",
      });
      expect(
        within(dialog).getByText(
          "Your changes to the name or parts of “Anonymity” aren’t saved. If you leave now, they’re lost."
        )
      ).toBeTruthy();
      await user.click(
        within(dialog).getByRole("button", { name: "Keep editing" })
      );
      expect(push).not.toHaveBeenCalled();
      expect(screen.getByLabelText("Name")).toHaveProperty(
        "value",
        "Anonymitys"
      );
    });

    it("Discard changes opens the other list and drops the edits", async () => {
      const user = await open("anonymity");
      await user.type(screen.getByLabelText("Name"), "s");
      await user.click(listButton(/Hearing types/));
      await user.click(
        within(await screen.findByRole("alertdialog")).getByRole("button", {
          name: "Discard changes",
        })
      );
      expect(push).toHaveBeenCalledWith("/manage/lists/hearings");
      expect(
        await screen.findByRole("heading", { level: 2, name: "Hearing types" })
      ).toBeTruthy();
      expect(screen.queryByText(/Unsaved changes to/)).toBeNull();
      expect(calls("PUT")).toEqual([]);
    });

    it("asks before Add a list opens", async () => {
      const user = await open("anonymity");
      await user.type(screen.getByLabelText("Name"), "s");
      await user.click(screen.getByRole("button", { name: "Add a list" }));
      const dialog = await screen.findByRole("alertdialog");
      await user.click(
        within(dialog).getByRole("button", { name: "Discard changes" })
      );
      expect(
        await screen.findByRole("dialog", { name: "Add a content list" })
      ).toBeTruthy();
      expect(
        within(screen.getByRole("dialog")).getByLabelText("Name")
      ).toBeTruthy();
    });

    it("asks before a link in the app is followed, and goes there on Discard changes", async () => {
      const user = await open("anonymity");
      await user.type(screen.getByLabelText("Name"), "s");
      await user.click(screen.getByRole("link", { name: "People" }));
      const dialog = await screen.findByRole("alertdialog");
      expect(push).not.toHaveBeenCalled();
      await user.click(
        within(dialog).getByRole("button", { name: "Discard changes" })
      );
      expect(push).toHaveBeenCalledWith("/manage/people");
    });

    it("does not ask when nothing has changed", async () => {
      const user = await open("anonymity");
      await user.click(screen.getByRole("link", { name: "People" }));
      expect(screen.queryByRole("alertdialog")).toBeNull();
      await user.click(listButton(/Hearing types/));
      expect(screen.queryByRole("alertdialog")).toBeNull();
      expect(push).toHaveBeenCalledWith("/manage/lists/hearings");
    });

    it("asks the browser before the tab closes", async () => {
      const user = await open("anonymity");
      const closing = () => {
        const event = new Event("beforeunload", { cancelable: true });
        window.dispatchEvent(event);
        return event.defaultPrevented;
      };
      expect(closing()).toBe(false);
      await user.type(screen.getByLabelText("Name"), "s");
      expect(closing()).toBe(true);
    });
  });

  describe("Add a list", () => {
    it("opens a dialog that says what a list is, with a Name", async () => {
      const user = await open();
      await user.click(screen.getByRole("button", { name: "Add a list" }));
      const dialog = await screen.findByRole("dialog", {
        name: "Add a content list",
      });
      expect(
        within(dialog).getByText(
          "For example “Hearing types” or “Documents considered”. You add its parts and items next."
        )
      ).toBeTruthy();
      const name = within(dialog).getByLabelText("Name");
      await waitFor(() => expect(document.activeElement).toBe(name));
    });

    it("asks for a name, and does not send", async () => {
      const user = await open();
      await user.click(screen.getByRole("button", { name: "Add a list" }));
      const dialog = await screen.findByRole("dialog");
      await user.click(
        within(dialog).getByRole("button", { name: "Add list" })
      );
      expect(
        within(dialog).getByText("Enter a name for the list")
      ).toBeTruthy();
      expect(
        within(dialog).getByLabelText("Name").getAttribute("aria-invalid")
      ).toBe("true");
      expect(calls("POST")).toEqual([]);
    });

    it("refuses a name the jurisdiction already has, whatever its case", async () => {
      const user = await open();
      await user.click(screen.getByRole("button", { name: "Add a list" }));
      const dialog = await screen.findByRole("dialog");
      await user.type(within(dialog).getByLabelText("Name"), "hearing TYPES");
      await user.click(
        within(dialog).getByRole("button", { name: "Add list" })
      );
      expect(
        within(dialog).getByText(
          "This jurisdiction already has a list with that name"
        )
      ).toBeTruthy();
      expect(calls("POST")).toEqual([]);
    });

    it("shows the API's refusal of a name on the same field", async () => {
      const user = await open();
      await user.click(screen.getByRole("button", { name: "Add a list" }));
      const dialog = await screen.findByRole("dialog");
      await user.type(within(dialog).getByLabelText("Name"), "Documents");
      request.mockImplementation(async () => ({
        error: "A list with that name already exists",
        status: 409,
      }));
      await user.click(
        within(dialog).getByRole("button", { name: "Add list" })
      );
      expect(
        await within(dialog).findByText("A list with that name already exists")
      ).toBeTruthy();
      expect(toast.error).not.toHaveBeenCalled();
    });

    it("makes the list with one Text part, opens it and focuses its heading", async () => {
      const user = await open();
      await user.click(screen.getByRole("button", { name: "Add a list" }));
      const dialog = await screen.findByRole("dialog");
      await user.type(
        within(dialog).getByLabelText("Name"),
        "  Documents considered "
      );
      await user.click(
        within(dialog).getByRole("button", { name: "Add list" })
      );

      await waitFor(() => expect(calls("POST")).toHaveLength(1));
      expect(calls("POST")[0]).toEqual([
        "/admin/document-content/lists",
        {
          name: "Documents considered",
          parts: [{ name: "Text", kind: "long_text" }],
        },
      ]);
      expect(push).toHaveBeenCalledWith("/manage/lists/documents");
      const heading = await screen.findByRole("heading", {
        level: 2,
        name: "Documents considered",
      });
      await waitFor(() => expect(document.activeElement).toBe(heading));
      const message =
        "Added “Documents considered”. Add its items, and more parts if it needs them.";
      expect(toast.success).toHaveBeenCalledWith(message);
      expect(screen.getByRole("status").textContent).toBe(message);
      expect(screen.queryByRole("dialog")).toBeNull();
    });

    it("does not open the list when the lists could not be loaded again after it was made", async () => {
      const user = await open();
      const served = request.getMockImplementation();
      let posted = false;
      request.mockImplementation(
        async (endpoint: string, options?: RequestInit) => {
          if (options?.method === "POST") posted = true;
          else if (posted && endpoint === "/admin/document-content/lists")
            throw new Error("offline");
          return (await served?.(endpoint, options)) as Awaited<
            ReturnType<typeof request>
          >;
        }
      );
      await user.click(screen.getByRole("button", { name: "Add a list" }));
      const dialog = await screen.findByRole("dialog");
      await user.type(within(dialog).getByLabelText("Name"), "Documents");
      await user.click(
        within(dialog).getByRole("button", { name: "Add list" })
      );
      await waitFor(() => expect(toast.error).toHaveBeenCalled());
      // The address is not moved to a list this page cannot show.
      expect(push).not.toHaveBeenCalled();
      expect(screen.queryByText(/There’s no list at that address/)).toBeNull();
      expect(toast.success).toHaveBeenCalledWith(
        "Added “Documents”. Add its items, and more parts if it needs them."
      );
    });

    it("Cancel closes it and sends nothing", async () => {
      const user = await open();
      await user.click(screen.getByRole("button", { name: "Add a list" }));
      await user.click(
        within(await screen.findByRole("dialog")).getByRole("button", {
          name: "Cancel",
        })
      );
      expect(screen.queryByRole("dialog")).toBeNull();
      expect(calls("POST")).toEqual([]);
    });
  });

  describe("Delete list…", () => {
    it("asks with the list's name, then deletes it and moves to the first list left", async () => {
      const user = await open("anonymity");
      await user.click(screen.getByRole("button", { name: /Delete list/ }));
      const dialog = await screen.findByRole("alertdialog", {
        name: "Delete “Anonymity”?",
      });
      expect(
        within(dialog).getByText(
          "Its items and their wording are deleted. Documents already made keep their text."
        )
      ).toBeTruthy();
      // Cancel is first and holds focus: Enter does not delete.
      expect(document.activeElement).toBe(
        within(dialog).getByRole("button", { name: "Keep it" })
      );
      await user.click(
        within(dialog).getByRole("button", { name: "Delete list" })
      );

      await waitFor(() =>
        expect(calls("DELETE")).toEqual([
          ["/admin/document-content/lists/anonymity", undefined],
        ])
      );
      expect(toast.success).toHaveBeenCalledWith(
        "Deleted the list “Anonymity”"
      );
      expect(push).toHaveBeenCalledWith("/manage/lists");
      expect(
        await screen.findByRole("heading", {
          level: 2,
          name: "Legal frameworks",
        })
      ).toBeTruthy();
      expect(
        within(screen.getByRole("list", { name: "Lists" })).queryByRole(
          "button",
          {
            name: /Anonymity/,
          }
        )
      ).toBeNull();
    });

    it("puts focus on Add a list when the last list is deleted", async () => {
      serve([ANONYMITY]);
      const user = userEvent.setup();
      render(<Page start="anonymity" />);
      await screen.findByRole("list", { name: "Lists" });
      await user.click(screen.getByRole("button", { name: /Delete list/ }));
      const dialog = await screen.findByRole("alertdialog");
      await user.click(
        within(dialog).getByRole("button", { name: "Delete list" })
      );
      const add = await screen.findByRole("button", { name: "Add a list" });
      await waitFor(() => expect(document.activeElement).toBe(add));
      expect(
        screen.getByText("Decision Tribunal has no content lists yet")
      ).toBeTruthy();
    });

    it("Keep it deletes nothing", async () => {
      const user = await open("anonymity");
      await user.click(screen.getByRole("button", { name: /Delete list/ }));
      await user.click(
        within(await screen.findByRole("alertdialog")).getByRole("button", {
          name: "Keep it",
        })
      );
      expect(calls("DELETE")).toEqual([]);
    });

    it("shows the API's refusal in words and keeps the list", async () => {
      const user = await open("anonymity");
      await user.click(screen.getByRole("button", { name: /Delete list/ }));
      request.mockImplementation(
        async (_endpoint: string, options?: RequestInit) =>
          options?.method === "DELETE"
            ? {
                error:
                  "A judge's unfinished decision has chosen an item of this list, so it cannot be deleted yet.",
                status: 409,
              }
            : {
                data: { lists: [FRAMEWORKS, HEARINGS, ANONYMITY] },
                status: 200,
              }
      );
      await user.click(
        within(await screen.findByRole("alertdialog")).getByRole("button", {
          name: "Delete list",
        })
      );
      await waitFor(() =>
        expect(toast.error).toHaveBeenCalledWith(
          "A judge's unfinished decision has chosen an item of this list, so it cannot be deleted yet."
        )
      );
      expect(push).not.toHaveBeenCalled();
      expect(
        screen.getByRole("heading", { level: 2, name: "Anonymity" })
      ).toBeTruthy();
    });
  });

  describe("the Items section", () => {
    it("is the drawer-based one: items in a list, and an item opens in a drawer", async () => {
      const user = await open("hearings");
      expect(screen.getByRole("heading", { name: "Items" })).toBeTruthy();
      await user.click(screen.getByRole("button", { name: "Video (CVP)" }));
      expect(
        screen.getByRole("dialog", { name: "Edit “Video (CVP)”" })
      ).toBeTruthy();
    });

    it("asks the browser before the tab closes while an item has unsaved changes", async () => {
      const user = await open("hearings");
      const closing = () => {
        const event = new Event("beforeunload", { cancelable: true });
        window.dispatchEvent(event);
        return event.defaultPrevented;
      };
      await user.click(screen.getByRole("button", { name: "Video (CVP)" }));
      expect(closing()).toBe(false);
      await user.type(
        within(
          screen.getByRole("dialog", { name: "Edit “Video (CVP)”" })
        ).getByLabelText(/Title/),
        "!"
      );
      expect(closing()).toBe(true);
    });
  });
});
