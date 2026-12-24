import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { RequestsPage } from "@/components/manage/requests/requests-page";
import type { MeResponse } from "@/lib/access/types";
import type { PendingAccessRequest } from "@/lib/admin-access-requests-api";
import { apiClient } from "@/lib/api-client";
import { jurisdictionContextValue } from "@/lib/jurisdiction-context";
import { prepareForJurisdictionSwitch } from "@/lib/jurisdiction-switch";
import { ET_REF, IAC_REF, ME } from "../access-helpers";
import { IAC } from "../jurisdiction-helpers";

// DIAAT-564 M-3, S-6.3, DIAAT-396, DIAAT-398, D24, D39: the re-skinned Access requests page. It
// carries every case of admin-approvals-panel.test.tsx (the live tab, which /admin keeps with
// redesign_manage off) and adds the focus movement, the status line, the busy state, the leave
// guard and the email-copy rule.

vi.mock("@/lib/toast", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/lib/api-client", () => ({ apiClient: { request: vi.fn() } }));
let persona: MeResponse = ME.jurisdictionAdministrator;
vi.mock("@/providers/access", async () =>
  (await import("../access-helpers")).mockAccessModule(() => persona)
);
vi.mock("@/providers/jurisdiction", () => ({
  useJurisdiction: () => jurisdictionContextValue(IAC, [IAC]),
}));
const push = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, replace: vi.fn() }),
  usePathname: () => "/manage/requests",
  useSearchParams: () => new URLSearchParams(""),
}));

import { toast } from "@/lib/toast";

const request = vi.mocked(apiClient.request);

const wanted = (
  id: string,
  email: string,
  jurisdiction = IAC_REF,
  roles = ["Judge"],
  name: string | null = null
): PendingAccessRequest => ({
  id,
  jurisdiction,
  roles,
  status: "pending",
  created_at: "2026-11-03T09:00:00Z",
  decided_at: null,
  reason: null,
  requester: { id: `u-${id}`, email, name },
});
const R1 = wanted("r-1", "one@example.test");
const R2 = wanted("r-2", "two@example.test", ET_REF, [
  "Judge",
  "LegalTextManager",
]);
const R3 = wanted(
  "r-3",
  "three@example.test",
  IAC_REF,
  ["Judge"],
  "Three Person"
);

function serve(initial: PendingAccessRequest[] = [R1, R2]) {
  let queue = [...initial];
  request.mockImplementation(
    async (endpoint: string, options?: RequestInit) => {
      const method = options?.method ?? "GET";
      if (endpoint === "/admin/access-requests?status=pending")
        return { data: queue };
      const decision = endpoint.match(
        /^\/admin\/access-requests\/([^/]+)\/(approve|reject)$/
      );
      if (decision && method === "POST") {
        queue = queue.filter((r) => r.id !== decision[1]);
        return {
          data: {
            ...R1,
            id: decision[1],
            status: decision[2] === "approve" ? "approved" : "rejected",
          },
        };
      }
      return { data: [] };
    }
  );
}

/** Every decision POST is refused with `refusal`; reads are served as usual. */
function refuseDecisions(refusal: Record<string, unknown>) {
  const base = request.getMockImplementation() as typeof apiClient.request;
  request.mockImplementation(async (endpoint, options) =>
    options?.method === "POST" ? (refusal as never) : base(endpoint, options)
  );
}

const approve = (email: string) =>
  screen.getByRole("button", { name: `Approve the request from ${email}` });
const reject = (email: string) =>
  screen.getByRole("button", { name: `Reject the request from ${email}` });

beforeEach(() => {
  persona = ME.jurisdictionAdministrator;
  request.mockReset();
  push.mockReset();
  vi.mocked(toast.success).mockClear();
  vi.mocked(toast.error).mockClear();
  Element.prototype.scrollIntoView = vi.fn();
});

describe("the page", () => {
  it("has one h1 'Access requests', the subtitle, and a card with an h2 for each request", async () => {
    serve([R1, R3]);
    render(<RequestsPage />);

    await screen.findByRole("list", {
      name: "Requests waiting for a decision",
    });
    expect(
      screen.getAllByRole("heading", { level: 1 }).map((h) => h.textContent)
    ).toEqual(["Access requests"]);
    expect(
      screen.getByText(
        /^People asking for a role in this jurisdiction\. Approving gives them exactly the roles asked for\. It takes effect within a few minutes/
      )
    ).toBeTruthy();
    expect(
      screen.getAllByRole("heading", { level: 2 }).map((h) => h.textContent)
    ).toEqual(["one@example.test", "Three Person"]);
    expect(
      screen.getByRole("heading", { level: 1 }).getAttribute("tabindex")
    ).toBe("-1");
  });

  it("lists who asked, where, for which roles and when, as the API returns them", async () => {
    serve();
    render(<RequestsPage />);

    const list = await screen.findByRole("list", {
      name: "Requests waiting for a decision",
    });
    const [first, second] = within(list).getAllByRole("listitem");
    expect(
      within(first).getByText("Immigration and Asylum Chamber")
    ).toBeTruthy();
    expect(within(first).getByText("Judge")).toBeTruthy();
    expect(within(first).getByText(/^Asked .*2026/)).toBeTruthy();
    expect(within(second).getByText("Legal text manager")).toBeTruthy();
    expect(within(second).getByText("Employment Tribunal")).toBeTruthy();
    expect(request).toHaveBeenCalledWith(
      "/admin/access-requests?status=pending",
      expect.anything()
    );
  });

  it("shows the name with the email under it when there is a name, and the email alone when not", async () => {
    serve([R1, R3]);
    render(<RequestsPage />);

    const [plain, named] = (await screen.findAllByRole(
      "listitem"
    )) as HTMLElement[];
    expect(within(plain).getAllByText("one@example.test")).toHaveLength(1);
    expect(within(named).getByRole("heading", { level: 2 }).textContent).toBe(
      "Three Person"
    );
    expect(within(named).getByText("three@example.test")).toBeTruthy();
  });

  it("shows no requester reason: a request has none, the reason is the approver's", async () => {
    serve([{ ...R1, reason: "I need to hear cases in IAC" }]);
    render(<RequestsPage />);

    await screen.findByText("one@example.test");
    expect(screen.queryByText(/I need to hear cases/)).toBeNull();
  });

  it("labels the reason '(optional)', with a hint, 500 characters at most, and the Approve/Reject names", async () => {
    serve([R1]);
    render(<RequestsPage />);

    const reason = await screen.findByLabelText(/^Reason\s*\(optional\)$/);
    expect(reason.tagName).toBe("TEXTAREA");
    expect(reason.getAttribute("maxlength")).toBe("500");
    expect(reason.getAttribute("aria-describedby")).toBeTruthy();
    expect(
      screen.getByText("They can read this on their access page.")
    ).toBeTruthy();
    // The visible word is the start of the name (AC-X6): "Reject", not "Decline".
    expect(approve("one@example.test").textContent).toBe("Approve");
    expect(reject("one@example.test").textContent).toBe("Reject");
    expect(screen.queryByRole("button", { name: /Decline/ })).toBeNull();
  });

  it("makes no claim that anyone is emailed (DIAAT-401, D39)", async () => {
    serve([]);
    const { container, unmount } = render(<RequestsPage />);
    await screen.findByText("No requests are waiting");
    expect(container.textContent).not.toMatch(
      /We email you|has been told|in their email/i
    );
    unmount();

    serve([R1]);
    const second = render(<RequestsPage />);
    await screen.findByText("one@example.test");
    expect(second.container.textContent).not.toMatch(
      /We email you|has been told|in their email/i
    );
  });
});

describe("deciding", () => {
  it("approves with a reason; the request leaves; the toast and the status line say the same", async () => {
    serve();
    const user = userEvent.setup();
    render(<RequestsPage />);

    await user.type(
      (await screen.findAllByLabelText(/^Reason/))[0],
      "Known to us"
    );
    await user.click(approve("one@example.test"));

    await waitFor(() =>
      expect(screen.queryByText("one@example.test")).toBeNull()
    );
    const post = request.mock.calls.find(
      ([e]) => e === "/admin/access-requests/r-1/approve"
    );
    expect(JSON.parse(String(post?.[1]?.body))).toEqual({
      reason: "Known to us",
    });
    expect(toast.success).toHaveBeenCalledWith(
      "Approved the request from one@example.test."
    );
    const line = document.querySelector(
      "[data-slot=requests-status]"
    ) as HTMLElement;
    expect(line.getAttribute("role")).toBe("status");
    expect(line.textContent).toBe(
      "Approved the request from one@example.test."
    );
    expect(screen.getByText("two@example.test")).toBeTruthy();
  });

  it("rejects without a reason, which is sent as null", async () => {
    serve();
    const user = userEvent.setup();
    render(<RequestsPage />);

    await user.click(
      await screen.findByRole("button", {
        name: "Reject the request from two@example.test",
      })
    );

    await waitFor(() =>
      expect(toast.success).toHaveBeenCalledWith(
        "Rejected the request from two@example.test."
      )
    );
    const post = request.mock.calls.find(
      ([e]) => e === "/admin/access-requests/r-2/reject"
    );
    expect(JSON.parse(String(post?.[1]?.body))).toEqual({ reason: null });
    expect(
      document.querySelector("[data-slot=requests-status]")?.textContent
    ).toBe("Rejected the request from two@example.test.");
  });

  it("keeps the status line until the next decision, then says that one", async () => {
    serve([R1, R2, R3]);
    const user = userEvent.setup();
    render(<RequestsPage />);

    await user.click(
      await screen.findByRole("button", {
        name: "Approve the request from one@example.test",
      })
    );
    const line = () =>
      document.querySelector("[data-slot=requests-status]")?.textContent;
    await waitFor(() =>
      expect(line()).toBe("Approved the request from one@example.test.")
    );
    // Nothing clears it by itself.
    await new Promise((r) => setTimeout(r, 50));
    expect(line()).toBe("Approved the request from one@example.test.");

    await user.click(reject("two@example.test"));
    await waitFor(() =>
      expect(line()).toBe("Rejected the request from two@example.test.")
    );
  });

  it("tells the count beside Manage to read again after a decision, and not after a refusal", async () => {
    serve();
    const changed = vi.fn();
    window.addEventListener("manage:requests-changed", changed);
    try {
      const user = userEvent.setup();
      render(<RequestsPage />);
      await user.click(
        await screen.findByRole("button", {
          name: "Reject the request from two@example.test",
        })
      );
      await waitFor(() => expect(changed).toHaveBeenCalledTimes(1));

      refuseDecisions({
        error: "That request has already been decided",
        status: 409,
      });
      await user.click(approve("one@example.test"));
      await waitFor(() => expect(toast.error).toHaveBeenCalled());
      expect(changed).toHaveBeenCalledTimes(1);
    } finally {
      window.removeEventListener("manage:requests-changed", changed);
    }
  });

  it("keeps the request, shows the API's reason, and sets no status line when the decision is refused", async () => {
    serve();
    refuseDecisions({
      error: "That request has already been decided",
      status: 409,
    });
    const user = userEvent.setup();
    render(<RequestsPage />);

    await user.click(
      await screen.findByRole("button", {
        name: "Approve the request from one@example.test",
      })
    );

    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(
        "That request has already been decided"
      )
    );
    expect(screen.getByText("one@example.test")).toBeTruthy();
    expect(toast.success).not.toHaveBeenCalled();
    expect(
      document.querySelector("[data-slot=requests-status]")?.textContent
    ).toBe("");
  });

  it("is busy while the decision is under way: no second decision, the field is read-only, focus stays", async () => {
    serve();
    const base = request.getMockImplementation() as typeof apiClient.request;
    let release: () => void = () => undefined;
    request.mockImplementation(async (endpoint, options) => {
      if (options?.method === "POST") {
        await new Promise<void>((resolve) => {
          release = resolve;
        });
      }
      return base(endpoint, options);
    });
    const user = userEvent.setup();
    render(<RequestsPage />);

    await user.click(
      await screen.findByRole("button", {
        name: "Approve the request from one@example.test",
      })
    );
    expect(approve("two@example.test").getAttribute("aria-disabled")).toBe(
      "true"
    );
    expect(reject("one@example.test").getAttribute("aria-disabled")).toBe(
      "true"
    );
    expect(
      (screen.getAllByLabelText(/^Reason/)[0] as HTMLTextAreaElement).readOnly
    ).toBe(true);
    await user.click(approve("two@example.test"));
    await user.click(reject("one@example.test"));
    expect(
      request.mock.calls.filter(([, o]) => o?.method === "POST")
    ).toHaveLength(1);

    // A jurisdiction switch waits for it (the reload would cancel the request).
    await expect(prepareForJurisdictionSwitch()).rejects.toMatchObject({
      step: "busy",
    });

    release();
    await waitFor(() =>
      expect(screen.queryByText("one@example.test")).toBeNull()
    );
    await expect(prepareForJurisdictionSwitch()).resolves.toBeUndefined();
  });
});

describe("focus after a decision (P:4045)", () => {
  it("moves to the next card's heading", async () => {
    serve([R1, R2, R3]);
    const user = userEvent.setup();
    render(<RequestsPage />);

    await user.click(
      await screen.findByRole("button", {
        name: "Approve the request from one@example.test",
      })
    );

    await waitFor(() =>
      expect(document.activeElement).toBe(
        screen.getByRole("heading", { level: 2, name: "two@example.test" })
      )
    );
    expect(document.activeElement?.getAttribute("tabindex")).toBe("-1");
  });

  it("moves to the card before when the last one was decided", async () => {
    serve([R1, R2]);
    const user = userEvent.setup();
    render(<RequestsPage />);

    await user.click(
      await screen.findByRole("button", {
        name: "Reject the request from two@example.test",
      })
    );

    await waitFor(() =>
      expect(document.activeElement).toBe(
        screen.getByRole("heading", { level: 2, name: "one@example.test" })
      )
    );
  });

  it("moves to the empty state's heading when none is left", async () => {
    serve([R1]);
    const user = userEvent.setup();
    render(<RequestsPage />);

    await user.click(
      await screen.findByRole("button", {
        name: "Approve the request from one@example.test",
      })
    );

    const empty = await screen.findByRole("heading", {
      level: 2,
      name: "No requests are waiting",
    });
    await waitFor(() => expect(document.activeElement).toBe(empty));
  });
});

describe("empty, loading and error", () => {
  it("says nothing is waiting without claiming an email, and names the jurisdiction", async () => {
    serve([]);
    render(<RequestsPage />);

    expect(
      await screen.findByRole("heading", {
        level: 2,
        name: "No requests are waiting",
      })
    ).toBeTruthy();
    expect(
      screen.getByText(
        "Requests from people who ask for access to Immigration and Asylum Chamber appear here."
      )
    ).toBeTruthy();
  });

  it("shows a loading status first, then the queue", async () => {
    serve();
    render(<RequestsPage />);
    expect(
      screen.getAllByRole("status").some((s) => s.querySelector(".sr-only"))
    ).toBe(true);
    expect(await screen.findByText("Loading requests")).toBeTruthy();
    await screen.findByText("one@example.test");
  });

  it("offers a retry, as an alert, when the queue cannot be loaded", async () => {
    const user = userEvent.setup();
    serve([]);
    request.mockResolvedValueOnce({
      error: "Needs access.approve",
      status: 403,
    });
    render(<RequestsPage />);

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toContain("Needs access.approve");
    await user.click(screen.getByRole("button", { name: "Retry" }));
    expect(await screen.findByText("No requests are waiting")).toBeTruthy();
  });
});

describe("your own request, and the API's newer refusals", () => {
  // The signed-in fixture user is u-1 (tests/access-helpers.ts).
  const OWN: PendingAccessRequest = {
    ...wanted("r-own", "someone@localhost.test"),
    requester: { id: "u-1", email: "someone@localhost.test", name: null },
  };

  it("offers no reason box and no buttons on your own request, and says why; others keep theirs", async () => {
    serve([OWN, R1]);
    render(<RequestsPage />);

    const own = (await screen
      .findByText("someone@localhost.test", { selector: "h2" })
      .then((h) => h.closest("li"))) as HTMLElement;
    expect(
      within(own).getByText(
        "This is your own request. Another administrator has to decide it."
      )
    ).toBeTruthy();
    expect(within(own).getByText("(you)")).toBeTruthy();
    expect(within(own).queryByRole("button")).toBeNull();
    expect(within(own).queryByLabelText(/^Reason/)).toBeNull();
    expect(approve("one@example.test")).toBeTruthy();
    expect(
      screen.queryByRole("button", { name: /someone@localhost.test/ })
    ).toBeNull();
  });

  it("shows plain words when the API still answers 403 own_request (the user list was not current)", async () => {
    serve();
    refuseDecisions({
      error: "You cannot decide your own access request.",
      status: 403,
      code: "own_request",
    });
    const user = userEvent.setup();
    render(<RequestsPage />);

    await user.click(
      await screen.findByRole("button", {
        name: "Approve the request from one@example.test",
      })
    );

    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(
        "This is your own request. Another administrator has to decide it."
      )
    );
    expect(screen.getByText("one@example.test")).toBeTruthy();
  });

  it("says the jurisdiction is switched off when approving into a disabled one, and keeps the request to reject", async () => {
    serve();
    const base = request.getMockImplementation() as typeof apiClient.request;
    request.mockImplementation(async (endpoint, options) =>
      options?.method === "POST" && endpoint.endsWith("/approve")
        ? {
            error:
              "That jurisdiction is disabled: nobody can be given a role there.",
            status: 409,
            code: "jurisdiction_disabled",
          }
        : base(endpoint, options)
    );
    const user = userEvent.setup();
    render(<RequestsPage />);

    await user.click(
      await screen.findByRole("button", {
        name: "Approve the request from one@example.test",
      })
    );

    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith(
        expect.stringContaining("switched off")
      )
    );
    expect(reject("one@example.test")).toBeTruthy();
  });
});

describe("the link /manage/requests/<id> (DIAAT-398)", () => {
  it("highlights that request, only that one: a label, aria-current, a name, scrolled into view and focused", async () => {
    serve();
    render(<RequestsPage requestId="r-2" />);

    const second = (await screen
      .findByText("two@example.test", { selector: "h2" })
      .then((h) => h.closest("li"))) as HTMLElement;
    const first = screen
      .getByText("one@example.test", { selector: "h2" })
      .closest("li") as HTMLElement;
    expect(second.getAttribute("data-highlighted")).toBe("true");
    expect(second.getAttribute("aria-current")).toBe("true");
    expect(second.getAttribute("aria-label")).toBe(
      "The request you opened from your email"
    );
    // The label carries it, not only the ring.
    expect(within(second).getByText("The request in your email")).toBeTruthy();
    expect(first.getAttribute("data-highlighted")).toBeNull();
    expect(first.getAttribute("aria-current")).toBeNull();
    expect(screen.getAllByText("The request in your email")).toHaveLength(1);
    await waitFor(() =>
      expect(Element.prototype.scrollIntoView).toHaveBeenCalled()
    );
    await waitFor(() => expect(document.activeElement).toBe(second));
    expect(second.getAttribute("tabindex")).toBe("-1");
    expect(screen.queryByText(/not waiting for your decision/)).toBeNull();
  });

  it("says so, and highlights nothing, when the request is not in the caller's queue", async () => {
    serve();
    render(<RequestsPage requestId="r-unknown" />);

    expect(
      await screen.findByText(
        "That request is not waiting for your decision. It may already have been decided or withdrawn, or it may be for a jurisdiction you do not approve for."
      )
    ).toBeTruthy();
    expect(document.querySelector("[data-highlighted]")).toBeNull();
    // It does not say whether such a request exists.
    expect(screen.queryByText(/r-unknown/)).toBeNull();
    expect(screen.getByText("one@example.test")).toBeTruthy();
  });

  it("says what was decided, not that the request is missing, once the linked request is decided here", async () => {
    serve();
    const user = userEvent.setup();
    render(<RequestsPage requestId="r-1" />);

    await user.click(
      await screen.findByRole("button", {
        name: "Approve the request from one@example.test",
      })
    );

    expect(await screen.findByText("You approved that request.")).toBeTruthy();
    expect(screen.queryByText(/not waiting for your decision/)).toBeNull();
  });

  it("says 'You rejected that request.' after a rejection", async () => {
    serve();
    const user = userEvent.setup();
    render(<RequestsPage requestId="r-1" />);

    await user.click(
      await screen.findByRole("button", {
        name: "Reject the request from one@example.test",
      })
    );

    expect(await screen.findByText("You rejected that request.")).toBeTruthy();
  });

  it("does not report a missing request while the queue is still loading", () => {
    serve();
    render(<RequestsPage requestId="r-1" />);
    expect(screen.queryByText(/not waiting for your decision/)).toBeNull();
  });

  it("carries only the request id: the page reads the queue and decides nothing by itself", async () => {
    serve();
    render(<RequestsPage requestId="r-1" />);

    await screen.findByText("one@example.test");
    expect(
      request.mock.calls.filter(([, o]) => o?.method === "POST")
    ).toHaveLength(0);
    expect(request).toHaveBeenCalledWith(
      "/admin/access-requests?status=pending",
      expect.anything()
    );
  });
});

describe("unsaved work: a typed reason", () => {
  it("stops a jurisdiction switch while a reason is typed, and lets it go once it is gone", async () => {
    serve();
    const user = userEvent.setup();
    render(<RequestsPage />);

    await expect(prepareForJurisdictionSwitch()).resolves.toBeUndefined();
    const box = (await screen.findAllByLabelText(/^Reason/))[0];
    await user.type(box, "Because");
    await expect(prepareForJurisdictionSwitch()).rejects.toMatchObject({
      step: "unsaved_changes",
    });
    await user.clear(box);
    await expect(prepareForJurisdictionSwitch()).resolves.toBeUndefined();
  });

  it("asks before a link in the app is followed, in a named dialog; Stay keeps the reason, Discard goes", async () => {
    serve();
    const user = userEvent.setup();
    render(
      <>
        <a href="/help">Help</a>
        <RequestsPage />
      </>
    );

    const box = (
      await screen.findAllByLabelText(/^Reason/)
    )[0] as HTMLTextAreaElement;
    await user.type(box, "Because");
    await user.click(screen.getByRole("link", { name: "Help" }));
    const dialog = await screen.findByRole("alertdialog", {
      name: "Leave without deciding?",
    });
    expect(
      within(dialog).getByText(/The reason you typed is not saved/)
    ).toBeTruthy();
    expect(push).not.toHaveBeenCalled();

    await user.click(within(dialog).getByRole("button", { name: "Stay here" }));
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
    expect(box.value).toBe("Because");
    expect(push).not.toHaveBeenCalled();

    await user.click(screen.getByRole("link", { name: "Help" }));
    await user.click(
      within(await screen.findByRole("alertdialog")).getByRole("button", {
        name: "Discard and leave",
      })
    );
    await waitFor(() => expect(push).toHaveBeenCalledWith("/help"));
  });
});
