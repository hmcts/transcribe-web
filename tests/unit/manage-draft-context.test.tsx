import { act, cleanup, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import type React from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MeResponse } from "@/lib/access/types";
import { jurisdictionContextValue } from "@/lib/jurisdiction-context";
import {
  isLeavingForJurisdictionSwitch,
  JurisdictionSwitchError,
  prepareForJurisdictionSwitch,
} from "@/lib/jurisdiction-switch";
import { ME } from "../access-helpers";
import { ET, IAC } from "../jurisdiction-helpers";

// DIAAT-564 BD-4, DIAAT-344: a half-edited Jurisdiction or Template form is held in the
// Manage layout, so it survives leaving its section through the sidebar.

let persona: MeResponse = ME.jurisdictionAdministrator;
let jurisdiction = jurisdictionContextValue(IAC, [IAC]);
let pathname = "/manage/templates";

vi.mock("@/providers/access", async () =>
  (await import("../access-helpers")).mockAccessModule(() => persona)
);
vi.mock("@/providers/jurisdiction", () => ({
  useJurisdiction: () => jurisdiction,
}));
vi.mock("next/navigation", () => ({ usePathname: () => pathname }));
vi.mock("next/link", () => ({
  default: ({
    href,
    children,
    ...rest
  }: { href: string; children: React.ReactNode } & Record<string, unknown>) => (
    <a href={href} {...rest}>
      {children}
    </a>
  ),
}));

import {
  ManageDraftProvider,
  useManageDraft,
} from "@/components/manage/manage-draft-context";
import { ManageShell } from "@/components/manage/manage-shell";

/** A stand-in for a section's form: an input whose text is held as the draft. */
function TemplateForm({ code }: { code: string }) {
  const [draft, setDraft] = useManageDraft<string>("templates", code);
  return (
    <label>
      Template name
      <input
        value={draft ?? ""}
        onChange={(event) => setDraft(event.target.value || undefined)}
      />
    </label>
  );
}

function Page({ showForm }: { showForm: boolean }) {
  return (
    <ManageDraftProvider>
      <ManageShell>
        {showForm ? <TemplateForm code="IAC" /> : <p>another section</p>}
      </ManageShell>
    </ManageDraftProvider>
  );
}

beforeEach(() => {
  persona = ME.jurisdictionAdministrator;
  jurisdiction = jurisdictionContextValue(IAC, [IAC]);
  pathname = "/manage/templates";
  vi.spyOn(console, "error").mockImplementation(() => undefined);
});
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe("the Manage draft context", () => {
  it("gives the form back its values after the section was left and come back to", async () => {
    const user = userEvent.setup();
    const { rerender } = render(<Page showForm />);
    await user.type(screen.getByLabelText("Template name"), "Draft title");
    rerender(<Page showForm={false} />);
    expect(screen.queryByLabelText("Template name")).toBeNull();
    rerender(<Page showForm />);
    expect(
      (screen.getByLabelText("Template name") as HTMLInputElement).value
    ).toBe("Draft title");
  });

  it("marks the sidebar link of a section holding a draft, in words and not by colour alone", async () => {
    const user = userEvent.setup();
    render(<Page showForm />);
    const link = () => screen.getByRole("link", { name: /^Templates/ });
    expect(link().textContent).not.toContain("unsaved");
    await user.type(screen.getByLabelText("Template name"), "x");
    expect(link().textContent).toContain("(unsaved changes)");
    expect(link().querySelector(".sr-only")?.textContent).toBe(
      "(unsaved changes)"
    );
    expect(
      link().querySelector('[data-manage-unsaved][aria-hidden="true"]')
    ).toBeTruthy();
    // Only that section's link.
    expect(
      screen.getByRole("link", { name: /^People/ }).textContent
    ).not.toContain("unsaved");
  });

  it("drops the marker when the draft is cleared (saved or discarded)", async () => {
    const user = userEvent.setup();
    render(<Page showForm />);
    const input = screen.getByLabelText("Template name");
    await user.type(input, "x");
    await user.clear(input);
    expect(
      screen.getByRole("link", { name: /^Templates/ }).textContent
    ).not.toContain("unsaved");
  });

  it("does not ask when a link of the sidebar is followed", async () => {
    const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
    const user = userEvent.setup();
    render(<Page showForm />);
    await user.type(screen.getByLabelText("Template name"), "x");
    const link = screen.getByRole("link", { name: /^People/ });
    link.addEventListener("click", (event) => event.preventDefault());
    await user.click(link);
    expect(confirm).not.toHaveBeenCalled();
  });

  it("asks when the tab is closed or reloaded, only while a draft is held", async () => {
    const user = userEvent.setup();
    render(<Page showForm />);
    const closing = () => {
      const event = new Event("beforeunload", { cancelable: true });
      window.dispatchEvent(event);
      return event.defaultPrevented;
    };
    expect(closing()).toBe(false);
    await user.type(screen.getByLabelText("Template name"), "x");
    expect(closing()).toBe(true);
    await user.clear(screen.getByLabelText("Template name"));
    expect(closing()).toBe(false);
  });

  it("stops a jurisdiction switch while a draft is held, and allows it once there is none", async () => {
    const user = userEvent.setup();
    render(<Page showForm />);
    await expect(prepareForJurisdictionSwitch()).resolves.toBeUndefined();
    await user.type(screen.getByLabelText("Template name"), "x");
    await expect(prepareForJurisdictionSwitch()).rejects.toMatchObject({
      step: "unsaved_changes",
    });
    await expect(prepareForJurisdictionSwitch()).rejects.toBeInstanceOf(
      JurisdictionSwitchError
    );
    await user.clear(screen.getByLabelText("Template name"));
    await expect(prepareForJurisdictionSwitch()).resolves.toBeUndefined();
    expect(isLeavingForJurisdictionSwitch()).toBe(false);
  });

  it("holds drafts per jurisdiction and drops them when the active jurisdiction changes", async () => {
    const user = userEvent.setup();
    const { rerender } = render(<Page showForm />);
    await user.type(screen.getByLabelText("Template name"), "x");
    persona = {
      ...ME.jurisdictionAdministrator,
      active: {
        ...ME.jurisdictionAdministrator.active,
        jurisdiction: { code: ET.code, name: ET.name },
      },
    } as MeResponse;
    jurisdiction = jurisdictionContextValue(ET, [ET]);
    await act(async () => rerender(<Page showForm />));
    expect(
      (screen.getByLabelText("Template name") as HTMLInputElement).value
    ).toBe("");
    await expect(prepareForJurisdictionSwitch()).resolves.toBeUndefined();
  });

  it("holds nothing, and does not fail, for a form rendered with no provider", () => {
    render(<TemplateForm code="IAC" />);
    expect(
      (screen.getByLabelText("Template name") as HTMLInputElement).value
    ).toBe("");
  });
});
