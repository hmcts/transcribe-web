import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type React from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { MeResponse } from "@/lib/access/types";
import type * as api from "@/lib/admin-jurisdictions-api";
import { apiClient } from "@/lib/api-client";
import { prepareForJurisdictionSwitch } from "@/lib/jurisdiction-switch";
import { takeFlash } from "@/lib/manage/flash";
import { ME } from "../access-helpers";

// M-6, S-6.12 (manageother-17): Manage > Jurisdictions > Add a jurisdiction. Code, name,
// display name, service and recordings; it is added as an enabled Draft (the API's
// put_jurisdiction); the error pattern of AC-X7; the decision template is retired. The "Wording"
// fieldset (manageother-22): what a case reference is called (required here), an example and
// what to do if dictation stops; party names and Welsh are not offered (D11, D12, D36).

vi.mock("@/lib/api-client", () => ({ apiClient: { request: vi.fn() } }));
vi.mock("@/lib/toast", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

let persona: MeResponse = ME.jurisdictionSuperAdministrator;
vi.mock("@/providers/access", async () =>
  (await import("../access-helpers")).mockAccessModule(() => persona)
);

const push = vi.fn();
vi.mock("next/navigation", () => ({
  useRouter: () => ({ push, replace: vi.fn() }),
}));
vi.mock("next/link", () => ({
  default: ({
    href,
    children,
    ...rest
  }: {
    href: string;
    children: React.ReactNode;
  }) => (
    <a href={href} onClick={(event) => event.preventDefault()} {...rest}>
      {children}
    </a>
  ),
}));

import { JurisdictionAddPage } from "@/components/manage/jurisdictions/jurisdiction-add-page";
import { toast } from "@/lib/toast";

const request = vi.mocked(apiClient.request);

// Radix's checkbox, inside a form, measures itself with a ResizeObserver jsdom does not have.
globalThis.ResizeObserver ??= class {
  observe = vi.fn();
  unobserve = vi.fn();
  disconnect = vi.fn();
};

const IAC: api.AdminJurisdiction = {
  code: "IAC",
  name: "Immigration and Asylum Chamber",
  stage: "live",
  enabled: true,
  settings: {},
  resolved_settings: {},
  member_count: 12,
  version: "1",
};
const ET: api.AdminJurisdiction = {
  code: "ET",
  name: "Employment Tribunal",
  stage: "live",
  enabled: true,
  settings: {},
  resolved_settings: {},
  member_count: 6,
  version: "1",
};

interface Served {
  put: () => { endpoint: string; body: Record<string, unknown> } | undefined;
}

function serve(
  list: api.AdminJurisdiction[] = [IAC, ET],
  putResult?: (code: string) => { error: string; status: number } | undefined
): Served {
  request.mockReset();
  request.mockImplementation(
    async (endpoint: string, options?: RequestInit) => {
      const method = options?.method ?? "GET";
      if (endpoint === "/admin/jurisdictions" && method === "GET") {
        return { data: list };
      }
      const match = endpoint.match(/^\/admin\/jurisdictions\/(\w+)$/);
      if (match && method === "PUT") {
        const refused = putResult?.(match[1]);
        if (refused) return refused;
        const body = JSON.parse(String(options?.body));
        return {
          data: {
            code: match[1],
            member_count: 0,
            ...body,
            stage: "draft",
            enabled: true,
            version: "v1",
          },
        };
      }
      throw new Error(`Unexpected ${method} ${endpoint}`);
    }
  );
  return {
    put: () => {
      const call = request.mock.calls.find(([, o]) => o?.method === "PUT");
      return call
        ? {
            endpoint: String(call[0]),
            body: JSON.parse(String(call[1]?.body)),
          }
        : undefined;
    },
  };
}

async function open() {
  const user = userEvent.setup();
  render(<JurisdictionAddPage />);
  await screen.findByRole("button", { name: "Add jurisdiction" });
  return user;
}

const code = () => screen.getByLabelText("Code") as HTMLInputElement;
const name = () => screen.getByLabelText("Name") as HTMLInputElement;
const refName = () =>
  screen.getByLabelText("What a case reference is called") as HTMLInputElement;
const submit = (user: ReturnType<typeof userEvent.setup>) =>
  user.click(screen.getByRole("button", { name: "Add jurisdiction" }));

beforeEach(() => {
  persona = ME.jurisdictionSuperAdministrator;
  push.mockReset();
  vi.mocked(toast.success).mockClear();
  vi.mocked(toast.error).mockClear();
  takeFlash("");
  document.title = "";
});

describe("Manage add a jurisdiction", () => {
  it("has a breadcrumb back to the list, the h1, the intro and the fields of the spec", async () => {
    serve();
    await open();

    const crumb = screen.getByRole("navigation", { name: "Breadcrumb" });
    expect(
      within(crumb)
        .getByRole("link", { name: "Jurisdictions" })
        .getAttribute("href")
    ).toBe("/manage/jurisdictions");
    expect(
      screen.getByRole("heading", { level: 1, name: "Add a jurisdiction" })
    ).toBeTruthy();
    expect(
      screen.getByText(
        "It starts as a Draft, so only its administrators see it. Appoint them next, then move it to Test and Live when it’s ready."
      )
    ).toBeTruthy();
    expect(
      screen.getByRole("group", { name: "About the jurisdiction" })
    ).toBeTruthy();
    expect(
      screen.getByText(
        "Up to 16 letters or numbers, for example SSCS. You can’t change it later."
      )
    ).toBeTruthy();
    expect(screen.getByLabelText("Display name (optional)")).toBeTruthy();
    expect(screen.getByLabelText("Service (optional)")).toBeTruthy();
    expect(screen.getByLabelText("Uses hearing recordings")).toBeTruthy();
    expect(
      screen.getByText("Judges can upload recordings and get transcripts.")
    ).toBeTruthy();
    expect(
      screen.getByText(/Its decisions come from the Word templates/)
    ).toBeTruthy();
    expect(screen.getByText(/It will be added as a/).textContent).toBe(
      "It will be added as a Draft and enabled. Going Live needs an administrator, a case reference name and the service lead’s sign-off."
    );
    expect(
      screen.getByRole("link", { name: "Cancel" }).getAttribute("href")
    ).toBe("/manage/jurisdictions");
    expect(document.title).toMatch(/^Add a jurisdiction/);
  });

  it("keeps the same h1 node, and its focus, while the list loads and arrives (WCAG 2.4.3)", async () => {
    // Hold the list back so the loading state is on screen, as it is on arrival.
    let release: (list: api.AdminJurisdiction[]) => void = () => undefined;
    const held = new Promise<api.AdminJurisdiction[]>((resolve) => {
      release = resolve;
    });
    serve();
    const served = request.getMockImplementation();
    request.mockImplementation(
      async (endpoint: string, options?: RequestInit) => {
        if (endpoint === "/admin/jurisdictions" && !options?.method) {
          return { data: await held };
        }
        return (await served?.(endpoint, options)) as never;
      }
    );
    render(<JurisdictionAddPage />);

    const heading = screen.getByRole("heading", {
      level: 1,
      name: "Add a jurisdiction",
    });
    expect(
      screen.queryByRole("button", { name: "Add jurisdiction" })
    ).toBeNull();
    heading.focus();
    expect(document.activeElement).toBe(heading);

    release([IAC, ET]);
    await screen.findByRole("button", { name: "Add jurisdiction" });

    const after = screen.getByRole("heading", {
      level: 1,
      name: "Add a jurisdiction",
    });
    expect(after).toBe(heading);
    expect(heading.isConnected).toBe(true);
    expect(document.activeElement).toBe(heading);
  });

  it("does not offer the retired decision template, party names or Welsh (D11, D12, D36)", async () => {
    serve();
    await open();
    expect(screen.queryByText(/decision template/i)).toBeNull();
    expect(screen.queryByText(/party names/i)).toBeNull();
    expect(screen.queryByText(/welsh/i)).toBeNull();
    expect(screen.queryByText(/Wording and privacy/)).toBeNull();
  });

  describe("the Wording fieldset (manageother-22)", () => {
    it("is a group named Wording with its intro, three fields and the spec's hints, after the about fields", async () => {
      serve();
      await open();

      expect(
        screen.getByRole("heading", { level: 2, name: "Wording" })
      ).toBeTruthy();
      const group = screen.getByRole("group", { name: "Wording" });
      expect(
        within(group).getByText(
          "Settings that are the same across the whole jurisdiction. Anything that differs by document, such as the document’s name, party roles or judge titles, is set in its templates."
        )
      ).toBeTruthy();
      expect(
        within(group).getByText(
          "Used in the hearings list, search and upload, for example “Appeal number” or “Claim number”"
        )
      ).toBeTruthy();
      expect(
        within(group).getByText("Shown as a hint, for example PA/01234/2026")
      ).toBeTruthy();
      expect(
        within(group).getByText(
          "Shown to judges when the speech connection is lost. Say what the fallback is here, for example a Tascam, the clerk, or the court’s recording."
        )
      ).toBeTruthy();
      expect(refName().maxLength).toBe(40);
      expect(
        (screen.getByLabelText(/An example reference/) as HTMLInputElement)
          .maxLength
      ).toBe(40);
      const guidance = screen.getByLabelText(
        /What to do if dictation stops/
      ) as HTMLTextAreaElement;
      expect([guidance.tagName, guidance.maxLength]).toEqual(["TEXTAREA", 500]);
      // Required has no mark; the other two say optional.
      expect(screen.getByLabelText("What a case reference is called")).toBe(
        refName()
      );
      expect(
        screen.getByLabelText("What to do if dictation stops (optional)")
      ).toBe(guidance);
      // About the jurisdiction comes first.
      const about = screen.getByRole("group", {
        name: "About the jurisdiction",
      });
      expect(
        about.compareDocumentPosition(group) & Node.DOCUMENT_POSITION_FOLLOWING
      ).toBeTruthy();
      expect(within(group).queryByRole("checkbox")).toBeNull();
    });

    it("requires the case reference name, as a blocking error in the summary, and focuses it from the link", async () => {
      const served = serve();
      const user = await open();
      await user.type(code(), "FAM");
      await user.type(name(), "Family Court");
      await submit(user);

      const summary = await screen.findByRole("alert");
      expect(
        within(summary).getByRole("link", {
          name: "Enter what a case reference is called",
        })
      ).toBeTruthy();
      expect(refName().getAttribute("aria-invalid")).toBe("true");
      expect(refName().getAttribute("aria-describedby")).toContain(
        `${refName().id}-error`
      );
      expect(served.put()).toBeUndefined();
      expect(document.title).toMatch(/^Error: Add a jurisdiction/);

      await user.click(
        within(summary).getByRole("link", {
          name: "Enter what a case reference is called",
        })
      );
      expect(document.activeElement).toBe(refName());
    });

    it("treats spaces as nothing, and lists the three errors in the page's order", async () => {
      serve();
      const user = await open();
      await user.type(refName(), "   ");
      await submit(user);
      const summary = await screen.findByRole("alert");
      expect(
        within(summary)
          .getAllByRole("link")
          .map((link) => link.textContent)
      ).toEqual([
        "Enter a code",
        "Enter a name",
        "Enter what a case reference is called",
      ]);
    });

    it("leaves the example and the dictation guidance optional, and sends them blank", async () => {
      const served = serve();
      const user = await open();
      await user.type(code(), "FAM");
      await user.type(name(), "Family Court");
      await user.type(refName(), "Case number");
      await submit(user);

      await waitFor(() => expect(push).toHaveBeenCalled());
      expect(served.put()?.body.settings).toEqual({
        wording: {},
        case_reference: { name: "Case number", example: "" },
        dictation_stop_guidance: "",
        features: { hearing_recordings: false },
      });
    });

    it("counts typed settings as unsaved work", async () => {
      serve();
      const user = await open();
      await expect(prepareForJurisdictionSwitch()).resolves.toBeUndefined();
      await user.type(refName(), "Appeal number");
      await expect(prepareForJurisdictionSwitch()).rejects.toMatchObject({
        step: "unsaved_changes",
      });
    });
  });

  it("upper-cases the code as it is typed", async () => {
    serve();
    const user = await open();
    await user.type(code(), "sscs");
    expect(code().value).toBe("SSCS");
    expect(code().maxLength).toBe(16);
  });

  it("adds it as an enabled Draft with the version empty, then opens it with the message on the page and in a toast", async () => {
    const served = serve();
    const user = await open();

    await user.type(code(), "sscs");
    await user.type(name(), "  Social Security and Child Support ");
    await user.type(refName(), " Appeal number ");
    await user.type(
      screen.getByLabelText("An example reference (optional)"),
      "PA/01234/2026"
    );
    await user.type(
      screen.getByLabelText("What to do if dictation stops (optional)"),
      "Use the clerk’s recording"
    );
    await user.type(
      screen.getByLabelText("Display name (optional)"),
      "Social Security"
    );
    await user.type(
      screen.getByLabelText("Service (optional)"),
      "England and Wales"
    );
    await user.click(screen.getByLabelText("Uses hearing recordings"));
    await submit(user);

    await waitFor(() =>
      expect(push).toHaveBeenCalledWith("/manage/jurisdictions/SSCS")
    );
    const put = served.put();
    expect(put?.endpoint).toBe("/admin/jurisdictions/SSCS");
    expect(put?.body).toEqual({
      name: "Social Security and Child Support",
      display_name: "Social Security",
      service: "England and Wales",
      stage: "draft",
      enabled: true,
      settings: {
        wording: {},
        case_reference: { name: "Appeal number", example: "PA/01234/2026" },
        dictation_stop_guidance: "Use the clerk’s recording",
        features: { hearing_recordings: true },
      },
      version: "",
    });
    const message = "SSCS added as a Draft. Appoint its administrators next.";
    expect(toast.success).toHaveBeenCalledWith(message);
    // The copy that stays on the page is held for the page it goes to.
    expect(takeFlash("/manage/jurisdictions/SSCS")).toBe(message);
  });

  it("sends blank display name and service as blank, and recordings off by default", async () => {
    const served = serve();
    const user = await open();
    await user.type(code(), "FAM");
    await user.type(name(), "Family Court");
    await user.type(refName(), "Case number");
    await submit(user);

    await waitFor(() => expect(push).toHaveBeenCalled());
    expect(served.put()?.body).toMatchObject({
      display_name: "",
      service: "",
      settings: { features: { hearing_recordings: false } },
    });
  });

  describe("validation (AC-X7)", () => {
    it("with nothing typed, shows the summary and an error under each field, and sends nothing", async () => {
      const served = serve();
      const user = await open();
      await submit(user);

      const summary = await screen.findByRole("alert");
      expect(within(summary).getByText("There's a problem")).toBeTruthy();
      expect(
        within(summary).getByRole("link", { name: "Enter a code" })
      ).toBeTruthy();
      expect(
        within(summary).getByRole("link", { name: "Enter a name" })
      ).toBeTruthy();
      expect(code().getAttribute("aria-invalid")).toBe("true");
      expect(name().getAttribute("aria-invalid")).toBe("true");
      expect(code().getAttribute("aria-describedby")).toContain(
        `${code().id}-error`
      );
      expect(served.put()).toBeUndefined();
      // The summary takes focus, and the tab title says so.
      expect(document.activeElement).toBe(summary);
      expect(document.title).toMatch(/^Error: Add a jurisdiction/);
    });

    it("links each error to its field and moves focus there", async () => {
      serve();
      const user = await open();
      await submit(user);

      const summary = await screen.findByRole("alert");
      await user.click(
        within(summary).getByRole("link", { name: "Enter a name" })
      );
      expect(document.activeElement).toBe(name());
      await user.click(
        within(summary).getByRole("link", { name: "Enter a code" })
      );
      expect(document.activeElement).toBe(code());
    });

    it("says what a code must be", async () => {
      serve();
      const user = await open();
      await user.type(name(), "Something");
      for (const bad of ["A", "A B", "A-1"]) {
        await user.clear(code());
        await user.type(code(), bad);
        await submit(user);
        const summary = await screen.findByRole("alert");
        expect(
          within(summary).getByText(
            "The code must be 2 to 16 letters or numbers, with no spaces"
          )
        ).toBeTruthy();
      }
    });

    it("refuses a code that is in the list, naming who has it", async () => {
      const served = serve();
      const user = await open();
      await user.type(code(), "iac");
      await user.type(name(), "Mistake");
      await submit(user);

      expect(
        await screen.findByRole("link", {
          name: "IAC is already used by Immigration and Asylum Chamber",
        })
      ).toBeTruthy();
      expect(served.put()).toBeUndefined();
    });

    it("refuses a name another jurisdiction has, whatever its case", async () => {
      const served = serve();
      const user = await open();
      await user.type(code(), "ET2");
      await user.type(name(), "employment tribunal");
      await submit(user);

      expect(
        await screen.findByRole("link", {
          name: "Another jurisdiction already has that name",
        })
      ).toBeTruthy();
      expect(served.put()).toBeUndefined();
    });

    it("clears a field's error when it is edited, and the summary goes when none is left", async () => {
      serve();
      const user = await open();
      await submit(user);
      await screen.findByRole("alert");

      await user.type(code(), "FAM");
      await user.type(name(), "Family Court");
      await user.type(refName(), "Case number");
      await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
      expect(code().getAttribute("aria-invalid")).toBeNull();
      expect(document.title).not.toMatch(/^Error:/);
    });

    it("never disables the Add button to stop a submit", async () => {
      serve();
      await open();
      expect(
        (
          screen.getByRole("button", {
            name: "Add jurisdiction",
          }) as HTMLButtonElement
        ).disabled
      ).toBe(false);
    });
  });

  describe("what the API says", () => {
    it("takes the API's 409 'already exists' as the answer for the code field", async () => {
      // Someone added it after this page read the list.
      serve([IAC, ET], (c) =>
        c === "FAM" ? { error: "FAM already exists", status: 409 } : undefined
      );
      const user = await open();
      await user.type(code(), "fam");
      await user.type(name(), "Family Court");
      await user.type(refName(), "Case number");
      await submit(user);

      expect(
        await screen.findByRole("link", {
          name: "FAM is already used by another jurisdiction",
        })
      ).toBeTruthy();
      expect(push).not.toHaveBeenCalled();
      expect(toast.error).not.toHaveBeenCalled();
      // Typed work is kept.
      expect(name().value).toBe("Family Court");
    });

    it("shows any other refusal in words, in an alert and a toast, and keeps what was typed", async () => {
      serve([IAC, ET], () => ({ error: "Not allowed here", status: 403 }));
      const user = await open();
      await user.type(code(), "FAM");
      await user.type(name(), "Family Court");
      await user.type(refName(), "Case number");
      await submit(user);

      expect(await screen.findByText("Not allowed here")).toBeTruthy();
      expect(toast.error).toHaveBeenCalledWith("Not allowed here");
      expect(push).not.toHaveBeenCalled();
      expect(takeFlash("/manage/jurisdictions/SSCS")).toBeNull();
      expect(code().value).toBe("FAM");
    });
  });

  describe("parity", () => {
    it("with an API from before stages, asks for no display name, service or stage and sends none", async () => {
      const old: api.AdminJurisdiction = {
        code: "OLD",
        name: "Old Tribunal",
        enabled: true,
        settings: {},
        member_count: 1,
        version: "1",
      };
      const served = serve([old]);
      const user = await open();

      expect(screen.queryByLabelText(/Display name/)).toBeNull();
      expect(screen.queryByLabelText(/^Service/)).toBeNull();
      expect(screen.queryByText(/It starts as a Draft/)).toBeNull();
      expect(
        screen.getByText(/It is live for its members as soon as it is enabled/)
      ).toBeTruthy();
      // An API from before the settings has no example setting to store it in.
      expect(screen.queryByLabelText(/An example reference/)).toBeNull();
      await user.type(code(), "NEW");
      await user.type(name(), "New Tribunal");
      await user.type(refName(), "Appeal number");
      await submit(user);

      await waitFor(() => expect(push).toHaveBeenCalled());
      const body = served.put()?.body ?? {};
      // The values go in the old wording keys, which that API knows.
      expect(body.settings).toEqual({
        wording: { "records.column_title": "Appeal number" },
        features: { hearing_recordings: false },
      });
      expect(body).not.toHaveProperty("stage");
      expect(body).not.toHaveProperty("display_name");
      expect(body).not.toHaveProperty("service");
      expect(body.enabled).toBe(true);
    });

    it("stops a jurisdiction switch while what was typed is unsaved, and not before (DIAAT-332)", async () => {
      serve();
      const user = await open();

      await expect(prepareForJurisdictionSwitch()).resolves.toBeUndefined();
      await user.type(code(), "FA");
      await expect(prepareForJurisdictionSwitch()).rejects.toMatchObject({
        step: "unsaved_changes",
      });
    });

    it("asks before a link takes typed work away, and says nothing while the form is empty", async () => {
      serve();
      const user = await open();
      const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);

      await user.click(screen.getByRole("link", { name: "Cancel" }));
      expect(confirm).not.toHaveBeenCalled();

      await user.type(code(), "FA");
      await user.click(screen.getByRole("link", { name: "Cancel" }));
      expect(confirm).toHaveBeenCalledTimes(1);
      confirm.mockRestore();
    });
  });

  describe("permission and loading", () => {
    it("says so, and offers the way back, without jurisdiction.create", async () => {
      persona = {
        ...ME.jurisdictionSuperAdministrator,
        permissions: ME.jurisdictionSuperAdministrator.permissions.filter(
          (p) => p !== "jurisdiction.create"
        ),
      };
      serve();
      render(<JurisdictionAddPage />);

      expect(
        screen.getByText("You don’t have permission to add a jurisdiction.")
      ).toBeTruthy();
      expect(
        screen.getByRole("link", { name: "Back to Jurisdictions" })
      ).toBeTruthy();
      expect(
        screen.queryByRole("button", { name: "Add jurisdiction" })
      ).toBeNull();
      // Nothing was asked of the API.
      expect(request).not.toHaveBeenCalled();
    });

    it("offers to try again when the list cannot be loaded", async () => {
      request.mockReset();
      request.mockResolvedValueOnce({
        error: "Service unavailable",
        status: 503,
      });
      request.mockResolvedValueOnce({ data: [IAC] });
      const user = userEvent.setup();
      render(<JurisdictionAddPage />);

      const alert = await screen.findByRole("alert");
      expect(within(alert).getByText("Service unavailable")).toBeTruthy();
      await user.click(
        within(alert).getByRole("button", { name: "Try again" })
      );
      expect(
        await screen.findByRole("button", { name: "Add jurisdiction" })
      ).toBeTruthy();
    });
  });
});
