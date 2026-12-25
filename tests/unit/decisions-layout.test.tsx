import { render, screen } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MeResponse } from "@/lib/access/types";
import { ME } from "../access-helpers";

// DIAAT-548, D18: the redirect from /decisions to Hearings runs in the layout,
// ahead of the route guard and the "dictation switched off" banner, so the
// legacy gates cannot refuse or cover a person the flag sends away.

const replace = vi.hoisted(() => vi.fn());
const flagState = vi.hoisted(() => ({
  dictationEnabled: true,
  loaded: true,
  named: {} as Record<string, boolean>,
}));
let mockPersona: MeResponse = ME.judge;

vi.mock("next/navigation", () => ({
  useRouter: () => ({ push: vi.fn(), replace }),
}));
vi.mock("@/providers/runtime-flags", () => ({
  useRuntimeFlags: () => ({
    redesignManageLoaded: flagState.loaded,
    named: flagState.named,
  }),
  useDictationEnabled: () => flagState.dictationEnabled,
  useRedesignFlag: () => false,
}));
vi.mock("@/providers/access", async () =>
  (await import("../access-helpers")).mockAccessModule(() => mockPersona)
);
vi.mock("@/providers/jurisdiction", async () =>
  (await import("../jurisdiction-helpers")).mockJurisdictionModule("IAC")
);
vi.mock("next/link", () => ({
  default: ({
    href,
    children,
  }: {
    href: string;
    children: React.ReactNode;
  }) => <a href={href}>{children}</a>,
}));

import DecisionsLayout from "@/app/decisions/layout";

function renderLayout() {
  return render(
    <DecisionsLayout>
      <p>Decisions page</p>
    </DecisionsLayout>
  );
}

describe("the /decisions layout and the redesign_hearings redirect", () => {
  beforeEach(() => {
    mockPersona = ME.judge;
    flagState.dictationEnabled = true;
    flagState.loaded = true;
    flagState.named = {};
  });
  afterEach(() => {
    replace.mockReset();
    window.history.replaceState(null, "", "/");
  });

  it("redirects a judge with dictation switched off, and shows neither the banner nor the page", () => {
    flagState.dictationEnabled = false;
    flagState.named = { redesign_hearings: true };
    const { container } = renderLayout();

    expect(replace).toHaveBeenCalledExactlyOnceWith("/hearings?type=dictation");
    expect(screen.queryByRole("alert")).toBeNull();
    expect(screen.queryByText("Decisions page")).toBeNull();
    expect(container.textContent).toBe("");
  });

  it("redirects a role the legacy route guard would refuse, rather than saying 'not available in your role'", () => {
    mockPersona = ME.legalTextManager;
    flagState.named = { redesign_hearings: true };
    const { container } = renderLayout();

    expect(replace).toHaveBeenCalledExactlyOnceWith("/hearings?type=dictation");
    expect(container.textContent).toBe("");
  });

  it("keeps the other query and the hash, and lets the target's own type win", () => {
    flagState.named = { redesign_hearings: true };
    window.history.replaceState(null, "", "/decisions?q=smith&type=other#top");
    renderLayout();

    expect(replace).toHaveBeenCalledWith(
      "/hearings?type=dictation&q=smith#top"
    );
  });

  it("keeps the legacy gates with the flag off: the banner shows with dictation off", () => {
    flagState.dictationEnabled = false;
    flagState.named = { redesign_hearings: false };
    renderLayout();

    expect(replace).not.toHaveBeenCalled();
    expect(screen.getByRole("alert").textContent).toContain(
      "Dictation has been switched off."
    );
    expect(screen.getByText("Decisions page")).toBeTruthy();
  });

  it("keeps the route guard with the flag off", () => {
    mockPersona = ME.legalTextManager;
    flagState.named = { redesign_hearings: false };
    renderLayout();

    expect(replace).not.toHaveBeenCalled();
    expect(screen.queryByText("Decisions page")).toBeNull();
    expect(
      screen.getByRole("heading", { name: /not available in your role/ })
    ).toBeTruthy();
  });

  it("shows the page again when the flag is turned off while it is open (rollback)", () => {
    flagState.named = { redesign_hearings: true };
    const { rerender } = renderLayout();
    expect(screen.queryByText("Decisions page")).toBeNull();

    flagState.named = { redesign_hearings: false };
    rerender(
      <DecisionsLayout>
        <p>Decisions page</p>
      </DecisionsLayout>
    );
    expect(screen.getByText("Decisions page")).toBeTruthy();
  });

  it("does not redirect before the flags are read", () => {
    flagState.loaded = false;
    flagState.named = { redesign_hearings: true };
    renderLayout();

    expect(replace).not.toHaveBeenCalled();
    expect(screen.getByText("Decisions page")).toBeTruthy();
  });
});
