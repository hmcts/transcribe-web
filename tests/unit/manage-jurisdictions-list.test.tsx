import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type React from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import type { MeResponse } from "@/lib/access/types";
import type * as api from "@/lib/admin-jurisdictions-api";
import { apiClient } from "@/lib/api-client";
import { ME } from "../access-helpers";

// M-6, S-6.12 (manageother-17): Manage > Jurisdictions, the list. What each jurisdiction
// uses, who is in it and who sees it; the code is the link to the Edit page; Add is shown
// with jurisdiction.create. The prototype's "Party names in lists" column and "Welsh" tag are
// not built (D11, D12).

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

import { JurisdictionsListPage } from "@/components/manage/jurisdictions/jurisdictions-list-page";

const request = vi.mocked(apiClient.request);

const IAC: api.AdminJurisdiction = {
  code: "IAC",
  name: "Immigration and Asylum Chamber",
  display_name: null,
  service: null,
  stage: "live",
  enabled: true,
  settings: { wording: { "records.column_title": "Appeal number" } },
  member_count: 12,
  version: "1",
};
const ET: api.AdminJurisdiction = {
  code: "ET",
  name: "Employment Tribunal",
  display_name: "Employment Tribunals (ET)",
  service: "England and Wales",
  stage: "live",
  enabled: true,
  // Both set: the new setting wins over the old wording.
  settings: {
    wording: { "records.column_title": "Title" },
    case_reference: { name: "Claim number" },
  } as api.JurisdictionSettingsData,
  member_count: 6,
  version: "1",
};
const FAM: api.AdminJurisdiction = {
  code: "FAM",
  name: "Family Court",
  display_name: "Family Court",
  service: null,
  stage: "test",
  enabled: true,
  settings: {},
  member_count: 4,
  version: "1",
};
const NEW: api.AdminJurisdiction = {
  code: "SSCS",
  name: "Social Security and Child Support",
  stage: "draft",
  enabled: false,
  settings: { wording: { "records.column_title": "  " } },
  member_count: 0,
  version: "1",
};

function serve(list: api.AdminJurisdiction[] | "refuse") {
  request.mockReset();
  request.mockImplementation(async (endpoint: string) => {
    if (endpoint === "/admin/jurisdictions") {
      return list === "refuse"
        ? { error: "Service unavailable", status: 503 }
        : { data: list };
    }
    throw new Error(`Unexpected ${endpoint}`);
  });
}

beforeEach(() => {
  persona = ME.jurisdictionSuperAdministrator;
  push.mockReset();
});

describe("Manage jurisdictions list", () => {
  it("has the h1, its subtitle and the Add jurisdiction link", async () => {
    serve([IAC]);
    render(<JurisdictionsListPage />);

    expect(
      screen.getByRole("heading", { level: 1, name: "Jurisdictions" })
    ).toBeTruthy();
    expect(
      screen.getByText("What each jurisdiction shows, and who administers it.")
    ).toBeTruthy();
    const add = screen.getByRole("link", { name: "Add jurisdiction" });
    expect(add.getAttribute("href")).toBe("/manage/jurisdictions/new");
    await screen.findByRole("table", { name: "Jurisdictions" });
  });

  it("shows the columns of the spec, and no party names or Welsh", async () => {
    serve([IAC, ET]);
    render(<JurisdictionsListPage />);

    const table = await screen.findByRole("table", { name: "Jurisdictions" });
    expect(
      within(table)
        .getAllByRole("columnheader")
        .map((h) => h.textContent)
    ).toEqual(["Code", "Name", "Case reference", "People", "Who sees it"]);
    expect(screen.queryByText(/party names/i)).toBeNull();
    expect(screen.queryByText(/welsh/i)).toBeNull();
    expect(screen.queryByText(/^Shown$|^Hidden$/)).toBeNull();
  });

  it("makes the code each row's own header (th scope=row), so the rest of the row is read under it", async () => {
    serve([IAC, ET]);
    render(<JurisdictionsListPage />);

    const table = await screen.findByRole("table", { name: "Jurisdictions" });
    const headers = within(table).getAllByRole("rowheader");
    expect(headers.map((h) => h.textContent)).toEqual(["IAC", "ET"]);
    for (const header of headers)
      expect(header.getAttribute("scope")).toBe("row");
  });

  it("gives each row its code as a link to the Edit page, the name with the display name and service beneath, the case reference and the people", async () => {
    serve([IAC, ET]);
    render(<JurisdictionsListPage />);

    const iac = (await screen.findByRole("link", { name: "IAC" })).closest(
      "tr"
    ) as HTMLElement;
    expect(
      within(iac).getByRole("link", { name: "IAC" }).getAttribute("href")
    ).toBe("/manage/jurisdictions/IAC");
    expect(
      within(iac).getByText("Immigration and Asylum Chamber")
    ).toBeTruthy();
    // The old screen wording stands in until the new setting is there.
    expect(within(iac).getByText("Appeal number")).toBeTruthy();
    expect(within(iac).getByText("12")).toBeTruthy();

    const et = screen
      .getByRole("link", { name: "ET" })
      .closest("tr") as HTMLElement;
    expect(within(et).getByText("Employment Tribunal")).toBeTruthy();
    expect(
      within(et).getByText("Employment Tribunals (ET) · England and Wales")
    ).toBeTruthy();
    expect(within(et).getByText("Claim number")).toBeTruthy();
    expect(within(et).queryByText("Title")).toBeNull();
  });

  it("says Not set where there is no case reference name, and shows a dash", async () => {
    serve([FAM, NEW]);
    render(<JurisdictionsListPage />);

    const fam = (await screen.findByRole("link", { name: "FAM" })).closest(
      "tr"
    ) as HTMLElement;
    expect(within(fam).getByText("—").getAttribute("aria-hidden")).toBe("true");
    expect(within(fam).getByText("Not set")).toBeTruthy();
    // A blank old value is no name either.
    const sscs = screen
      .getByRole("link", { name: "SSCS" })
      .closest("tr") as HTMLElement;
    expect(within(sscs).getByText("Not set")).toBeTruthy();
  });

  it("shows who sees it as a word with a dot, never colour alone", async () => {
    serve([IAC, FAM, NEW]);
    render(<JurisdictionsListPage />);

    const row = async (code: string) =>
      (await screen.findByRole("link", { name: code })).closest(
        "tr"
      ) as HTMLElement;
    expect(within(await row("IAC")).getByText("Live")).toBeTruthy();
    expect(within(await row("FAM")).getByText("Test")).toBeTruthy();
    const sscs = await row("SSCS");
    expect(within(sscs).getByText("Draft")).toBeTruthy();
    // Switched off is said too, beside the stage.
    expect(within(sscs).getByText("Disabled")).toBeTruthy();
    // The dot is decoration inside the badge.
    const badge = within(await row("IAC")).getByText("Live");
    expect(badge.querySelector('[aria-hidden="true"]')).not.toBeNull();
  });

  it("treats a row from an API before stages as live and shows no detail line", async () => {
    const old: api.AdminJurisdiction = {
      code: "OLD",
      name: "Old Tribunal",
      enabled: true,
      settings: {},
      member_count: 1,
      version: "1",
    };
    serve([old]);
    render(<JurisdictionsListPage />);

    const row = (await screen.findByRole("link", { name: "OLD" })).closest(
      "tr"
    ) as HTMLElement;
    expect(within(row).getByText("Live")).toBeTruthy();
    expect(
      within(row).getByText("Old Tribunal").querySelector("span")
    ).toBeNull();
  });

  it("opens the Edit page from a click on the row as well as from the link", async () => {
    serve([IAC, ET]);
    const user = userEvent.setup();
    render(<JurisdictionsListPage />);

    const row = (await screen.findByRole("link", { name: "ET" })).closest(
      "tr"
    ) as HTMLElement;
    await user.click(within(row).getByText("Employment Tribunal"));
    expect(push).toHaveBeenCalledWith("/manage/jurisdictions/ET");

    // The link does its own navigation: the row does not do it a second time.
    push.mockClear();
    await user.click(within(row).getByRole("link", { name: "ET" }));
    expect(push).not.toHaveBeenCalled();
  });

  it("makes the link the only Tab stop of a row: the row has no role, tabindex or key handler", async () => {
    serve([IAC]);
    render(<JurisdictionsListPage />);

    const row = (await screen.findByRole("link", { name: "IAC" })).closest(
      "tr"
    ) as HTMLElement;
    expect(row.getAttribute("tabindex")).toBeNull();
    expect(row.getAttribute("role")).toBeNull();
    expect(within(row).getAllByRole("link")).toHaveLength(1);
  });

  it("hides Add jurisdiction without jurisdiction.create", async () => {
    persona = {
      ...ME.jurisdictionSuperAdministrator,
      permissions: ME.jurisdictionSuperAdministrator.permissions.filter(
        (p) => p !== "jurisdiction.create"
      ),
    };
    serve([IAC]);
    render(<JurisdictionsListPage />);

    await screen.findByRole("table", { name: "Jurisdictions" });
    expect(screen.queryByRole("link", { name: "Add jurisdiction" })).toBeNull();
  });

  it("gives a caller with only jurisdiction.create the code and name, as the live panel did", async () => {
    persona = {
      ...ME.jurisdictionSuperAdministrator,
      permissions: ME.jurisdictionSuperAdministrator.permissions.filter(
        (p) => p !== "jurisdictions.manage"
      ),
    };
    serve([IAC]);
    const user = userEvent.setup();
    render(<JurisdictionsListPage />);

    const table = await screen.findByRole("table", { name: "Jurisdictions" });
    expect(
      within(table)
        .getAllByRole("columnheader")
        .map((h) => h.textContent)
    ).toEqual(["Code", "Name"]);
    // No Edit page for them: no link, and a click on the row goes nowhere.
    expect(within(table).queryByRole("link", { name: "IAC" })).toBeNull();
    await user.click(within(table).getByText("Immigration and Asylum Chamber"));
    expect(push).not.toHaveBeenCalled();
    expect(screen.getByText("Who administers each jurisdiction.")).toBeTruthy();
    expect(screen.getByRole("link", { name: "Add jurisdiction" })).toBeTruthy();
  });

  it("says when there are no jurisdictions", async () => {
    serve([]);
    render(<JurisdictionsListPage />);
    expect(
      await screen.findByText("There are no jurisdictions yet.")
    ).toBeTruthy();
  });

  it("says what went wrong when the list cannot be loaded, and tries again", async () => {
    serve("refuse");
    const user = userEvent.setup();
    render(<JurisdictionsListPage />);

    const alert = await screen.findByRole("alert");
    expect(within(alert).getByText("Service unavailable")).toBeTruthy();
    serve([IAC]);
    await user.click(within(alert).getByRole("button", { name: "Try again" }));
    expect(await screen.findByRole("link", { name: "IAC" })).toBeTruthy();
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
  });

  it("sets the tab title to Jurisdictions", async () => {
    serve([IAC]);
    render(<JurisdictionsListPage />);
    await screen.findByRole("table", { name: "Jurisdictions" });
    expect(document.title).toMatch(/^Jurisdictions/);
  });
});
