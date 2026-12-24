import {
  act,
  cleanup,
  fireEvent,
  render,
  screen,
  waitFor,
  within,
} from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Assignment, MeResponse } from "@/lib/access/types";
import { ET_REF, IAC_REF, ME } from "../access-helpers";

// DIAAT-551b, DIAAT-555, D1, D22, D23 (shell-28-union-roles-web): the web half of the union of
// roles. With `union_roles` off nothing changes (a test pins each place); with it on the header
// chooses a jurisdiction, shows the roles held there as text, and sends no role. The real
// AccessProvider and the real `postContext` run; only the network is stubbed.

let pathname = "/";
vi.mock("next/navigation", () => ({ usePathname: () => pathname }));
vi.mock("next/link", () => ({
  default: ({
    href,
    children,
    ...props
  }: {
    href: string;
    children: React.ReactNode;
  }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));
let transcripts = {
  isRecording: false,
  selectedRecordingMode: null as string | null,
  isProcessingTranscription: false,
};
vi.mock("@/providers/transcripts", () => ({
  useTranscripts: () => transcripts,
}));
const request = vi.hoisted(() => vi.fn());
vi.mock("@/lib/api-client", () => ({ apiClient: { request } }));

import { ChooseJurisdiction } from "@/components/access/choose-jurisdiction";
import { ContextControls } from "@/components/shell/context-controls";
import { RoleControl } from "@/components/shell/role-control";
import { setUnionRoles } from "@/lib/flags/union-roles";
import { getTabContext } from "@/lib/jurisdiction-session";
import { stayInJurisdiction } from "@/lib/jurisdiction-switch";
import { BLOCK_MESSAGES } from "@/lib/shell/switch-reasons";
import { toastStore } from "@/lib/toast";
import { AccessProvider, useAccess } from "@/providers/access";
import { RuntimeFlagsProvider } from "@/providers/runtime-flags";

const assign = vi.fn();
const fetchMock = vi.fn();

class ResizeObserverStub {
  observe() {
    /* not needed in jsdom */
  }
  unobserve() {
    /* not needed in jsdom */
  }
  disconnect() {
    /* not needed in jsdom */
  }
}

const at = (
  jurisdiction: Assignment["jurisdiction"],
  role: string
): Assignment => ({
  jurisdiction,
  role,
});

/** What the API answers to `GET /api/flags`, and to `GET /api/me/permissions`. */
let flags: Record<string, unknown> = {};
let meAnswer: MeResponse = ME.manyJurisdictions;
const json = (body: unknown, status = 200) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });

function Stale() {
  return <p>{useAccess().stale ? "stale" : "fresh"}</p>;
}

async function show(
  me: MeResponse,
  ui: React.ReactNode = <ContextControls />,
  { withFlags = false }: { withFlags?: boolean } = {}
) {
  meAnswer = me;
  const body = (
    <>
      {ui}
      <Stale />
      <p>loaded</p>
    </>
  );
  render(
    <AccessProvider>
      {withFlags ? <RuntimeFlagsProvider>{body}</RuntimeFlagsProvider> : body}
    </AccessProvider>
  );
  await screen.findByText("loaded");
  await waitFor(() => expect(request).toHaveBeenCalled());
}

const unionOn = () => {
  vi.stubEnv("NEXT_PUBLIC_REDESIGN", "true");
  vi.stubEnv("NEXT_PUBLIC_UNION_ROLES", "true");
};
const roleSelect = () => screen.queryByRole("combobox", { name: "Role" });
const rolesLine = () =>
  document.querySelector<HTMLElement>('[data-slot="roles"]');
const contextCalls = () =>
  fetchMock.mock.calls.filter(([url]) => url === "/auth/context");
const toasts = () => toastStore.getSnapshot();

beforeEach(() => {
  vi.stubGlobal("ResizeObserver", ResizeObserverStub);
  Element.prototype.hasPointerCapture ??= () => false;
  Element.prototype.scrollIntoView ??= () => undefined;
  pathname = "/";
  transcripts = {
    isRecording: false,
    selectedRecordingMode: null,
    isProcessingTranscription: false,
  };
  window.sessionStorage.clear();
  setUnionRoles(null);
  flags = { dictation_enabled: true };
  request.mockReset();
  request.mockImplementation(async (endpoint: string) =>
    endpoint === "/me/permissions"
      ? { data: meAnswer }
      : endpoint === "/flags"
        ? { data: flags }
        : { error: "unexpected", status: 500 }
  );
  fetchMock.mockReset();
  fetchMock.mockImplementation(async (url: string) =>
    url === "/auth/context" ? json(meAnswer) : json({}, 200)
  );
  vi.stubGlobal("fetch", fetchMock);
  assign.mockReset();
  toastStore.reset();
  vi.stubGlobal("location", { ...window.location, assign, pathname });
});
afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  setUnionRoles(null);
  stayInJurisdiction();
  toastStore.reset();
  document.documentElement.className = "";
});

describe("with union_roles off: the header is as it was", () => {
  it("shows the role control for two roles in one jurisdiction, and no roles line", async () => {
    await show(ME.manyJurisdictions);
    const select = roleSelect() as HTMLSelectElement;
    expect([...select.options].map((o) => o.textContent)).toEqual([
      "Judge",
      "Legal text manager",
    ]);
    expect(rolesLine()).toBeNull();
  });

  it("draws nothing at all for one jurisdiction and one role", async () => {
    await show(ME.judge);
    expect(screen.queryByRole("group")).toBeNull();
    expect(roleSelect()).toBeNull();
    expect(rolesLine()).toBeNull();
  });

  it("sends the jurisdiction and the role when the jurisdiction is switched", async () => {
    const user = userEvent.setup();
    await show(ME.manyJurisdictions);
    await user.click(
      screen.getByRole("button", { name: /Change jurisdiction$/ })
    );
    const items = await screen.findAllByRole("menuitemradio");
    await act(async () => {
      fireEvent.click(
        items.find((i) => /^IAC/.test(i.textContent ?? "")) as HTMLElement
      );
    });

    await waitFor(() => expect(contextCalls()).toHaveLength(1));
    expect(JSON.parse(contextCalls()[0][1].body)).toEqual({
      jurisdiction: "IAC",
      role: "Judge",
    });
  });

  it("keeps the role control when the API lists one active role (an answer from the union API, flag off)", async () => {
    await show({ ...ME.manyJurisdictions, active_roles: ["Judge"] });
    expect(roleSelect()).not.toBeNull();
    expect(rolesLine()).toBeNull();
  });
});

describe("with union_roles on: the header", () => {
  beforeEach(unionOn);

  it("has no role control; the roles held here are text instead", async () => {
    await show({
      ...ME.manyJurisdictions,
      active_roles: ["Judge", "LegalTextManager"],
    });

    expect(roleSelect()).toBeNull();
    expect(rolesLine()?.textContent).toBe("Roles: Judge, Legal text manager");
  });

  it("lists the roles in the order the API sent them", async () => {
    await show({
      ...ME.manyJurisdictions,
      active_roles: ["LegalTextManager", "Judge"],
    });
    expect(rolesLine()?.textContent).toBe("Roles: Legal text manager, Judge");
  });

  it("still parses an answer with no active_roles: the roles come from the assignments", async () => {
    expect("active_roles" in ME.manyJurisdictions).toBe(false);
    await show(ME.manyJurisdictions);
    expect(rolesLine()?.textContent).toBe("Roles: Judge, Legal text manager");
    expect(roleSelect()).toBeNull();
  });

  it("gives one chooser row for two roles in one jurisdiction, with the roles as text in it", async () => {
    const user = userEvent.setup();
    await show(ME.manyJurisdictions);
    await user.click(
      screen.getByRole("button", { name: /Change jurisdiction$/ })
    );

    const items = await screen.findAllByRole("menuitemradio");
    expect(items.map((i) => i.textContent)).toEqual([
      "IACImmigration and Asylum ChamberJudge",
      "ETEmployment TribunalJudge · Legal text manager",
      "SSCSSocial Security and Child SupportJurisdiction administrator",
      "ALLAll jurisdictions" + "Jurisdiction super administrator",
    ]);
    expect(items.filter((i) => /^ET/.test(i.textContent ?? ""))).toHaveLength(
      1
    );
  });

  it("shows a one-role person the same header text as with the flag off, apart from the roles line", async () => {
    await show(ME.multiAsJudge);
    const groupOn = screen.getByRole("group");
    const line = rolesLine();
    expect(line?.textContent).toBe("Role: Judge");
    const clone = groupOn.cloneNode(true) as HTMLElement;
    clone.querySelector('[data-slot="roles"]')?.remove();
    const onText = clone.textContent;
    const onControls = within(groupOn)
      .getAllByRole("button")
      .map((b) => b.getAttribute("aria-label"));

    cleanup();
    vi.unstubAllEnvs();
    setUnionRoles(null);
    await show(ME.multiAsJudge);
    const groupOff = screen.getByRole("group");

    expect(groupOff.textContent).toBe(onText);
    expect(
      within(groupOff)
        .getAllByRole("button")
        .map((b) => b.getAttribute("aria-label"))
    ).toEqual(onControls);
    expect(rolesLine()).toBeNull();
  });

  it("says what a person with one jurisdiction and one role holds: the group is there for the line", async () => {
    await show(ME.judge);
    expect(screen.getByRole("group").textContent).toContain("Role: Judge");
    // Nothing to switch, so no jurisdiction button.
    expect(
      screen.queryByRole("button", { name: /Change jurisdiction$/ })
    ).toBeNull();
  });

  it("keeps the role control under All jurisdictions: global roles are not unioned, so the role is still chosen", async () => {
    await show(ME.sysadminMultiAsSuper);
    const select = roleSelect() as HTMLSelectElement;
    expect(select).not.toBeNull();
    expect(select.value).toBe("JurisdictionSuperAdministrator");
    expect(
      within(select)
        .getAllByRole("option")
        .map((o) => o.textContent)
    ).toEqual(["Jurisdiction super administrator", "System administrator"]);
    // The select names the current role, so the roles line does not say it a second time.
    expect(rolesLine()).toBeNull();
  });

  it("still shows the role as text to a person with one global role", async () => {
    await show(ME.sysadminOnly);
    expect(roleSelect()).toBeNull();
    expect(rolesLine()?.textContent).toBe("Role: System administrator");
  });

  it("lets a global-role holder switch to their other global role: posts the role with a null jurisdiction", async () => {
    await show(ME.sysadminMultiAsSuper);
    await act(async () => {
      fireEvent.change(roleSelect() as HTMLSelectElement, {
        target: { value: "SystemAdministrator" },
      });
    });

    await waitFor(() => expect(contextCalls()).toHaveLength(1));
    expect(JSON.parse(contextCalls()[0][1].body)).toEqual({
      jurisdiction: null,
      role: "SystemAdministrator",
    });
  });

  it("hides the role control in a jurisdiction for a person who also holds global roles", async () => {
    await show(ME.sysadminMultiAsJudge);
    expect(roleSelect()).toBeNull();
    expect(rolesLine()?.textContent).toBe("Role: Judge");
  });

  it("hides the role control even when an API answer lists several roles and the flag has not been read", async () => {
    vi.unstubAllEnvs();
    await show({
      ...ME.manyJurisdictions,
      active_roles: ["Judge", "LegalTextManager"],
    });
    expect(roleSelect()).toBeNull();
    expect(rolesLine()?.textContent).toBe("Roles: Judge, Legal text manager");
  });

  it("is not drawn by the role control on its own either", async () => {
    await show(ME.manyJurisdictions, <RoleControl />);
    expect(roleSelect()).toBeNull();
  });

  it("is read from the API's flag, not only the deploy default", async () => {
    vi.unstubAllEnvs();
    flags = { dictation_enabled: true, union_roles: true };
    await show(ME.manyJurisdictions, <ContextControls />, { withFlags: true });
    await waitFor(() => expect(roleSelect()).toBeNull());
    expect(rolesLine()?.textContent).toBe("Roles: Judge, Legal text manager");
  });

  it("the API's false beats a deploy default of true", async () => {
    flags = { dictation_enabled: true, union_roles: false };
    await show(ME.manyJurisdictions, <ContextControls />, { withFlags: true });
    await waitFor(() => expect(roleSelect()).not.toBeNull());
    expect(rolesLine()).toBeNull();
  });
});

describe("with union_roles on: switching", () => {
  beforeEach(unionOn);

  const chooseJurisdiction = async (name: RegExp) => {
    const user = userEvent.setup();
    await user.click(
      screen.getByRole("button", { name: /Change jurisdiction$/ })
    );
    const items = await screen.findAllByRole("menuitemradio");
    await act(async () => {
      fireEvent.click(
        items.find((i) => name.test(i.textContent ?? "")) as HTMLElement
      );
    });
  };

  it("sends the jurisdiction and no role, then reloads", async () => {
    await show(ME.manyJurisdictions);
    await chooseJurisdiction(/^IAC/);

    await waitFor(() => expect(contextCalls()).toHaveLength(1));
    const body = JSON.parse(contextCalls()[0][1].body);
    expect(body).toEqual({ jurisdiction: "IAC", union_roles: true });
    expect("role" in body).toBe(false);
    await waitFor(() => expect(assign).toHaveBeenCalledWith("/"));
  });

  it("still sends the role for All jurisdictions (a null jurisdiction needs one)", async () => {
    await show(ME.manyJurisdictions);
    await chooseJurisdiction(/^ALL/);

    await waitFor(() => expect(contextCalls()).toHaveLength(1));
    expect(JSON.parse(contextCalls()[0][1].body)).toEqual({
      jurisdiction: null,
      role: "JurisdictionSuperAdministrator",
    });
  });

  it("names no role in X-Role on the calls that follow", async () => {
    await show(ME.manyJurisdictions);
    // The provider adopted the active pair: ET, primary role Judge.
    expect(getTabContext()).toEqual({ jurisdiction: "ET", role: "Judge" });
    const { jurisdictionHeaders } = await import("@/lib/jurisdiction-session");
    expect(jurisdictionHeaders()).toEqual({ "X-Jurisdiction": "ET" });
  });

  it("refuses while a dictation is live, says why and sends nothing (P-8)", async () => {
    const user = userEvent.setup();
    transcripts = { ...transcripts, isRecording: true };
    await show(ME.manyJurisdictions);
    const button = screen.getByRole("button", { name: /Change jurisdiction$/ });
    expect(button.getAttribute("aria-disabled")).toBe("true");

    await user.click(button);

    expect(screen.queryByRole("menu")).toBeNull();
    expect(toasts().map((t) => t.message)).toContain(
      BLOCK_MESSAGES.dictation_live
    );
    expect(contextCalls()).toHaveLength(0);
  });

  it("refuses while an upload is processing, says why and sends nothing (P-8)", async () => {
    const user = userEvent.setup();
    transcripts = { ...transcripts, isProcessingTranscription: true };
    await show(ME.manyJurisdictions);

    await user.click(
      screen.getByRole("button", { name: /Change jurisdiction$/ })
    );

    expect(toasts().map((t) => t.message)).toContain(
      BLOCK_MESSAGES.busy_upload
    );
    expect(contextCalls()).toHaveLength(0);
  });

  it("handles 409 context_changed from the switch: the tab is marked out of date, it does not reload, and it says so", async () => {
    fetchMock.mockImplementation(async (url: string) =>
      url === "/auth/context"
        ? json(
            {
              detail: {
                code: "context_changed",
                message: "Changed elsewhere.",
              },
            },
            409
          )
        : json({}, 200)
    );
    await show(ME.manyJurisdictions);
    await chooseJurisdiction(/^IAC/);

    await waitFor(() => expect(screen.getByText("stale")).toBeTruthy());
    expect(assign).not.toHaveBeenCalled();
    await waitFor(() => expect(toasts().length).toBeGreaterThan(0));
    // The tab kept its own context: nothing in it was saved into the other.
    expect(getTabContext()).toEqual({ jurisdiction: "ET", role: "Judge" });
  });

  it("marks the tab out of date for a 409 context_changed from any other call too", async () => {
    await show(ME.manyJurisdictions);
    fetchMock.mockImplementation(async () =>
      json({ detail: { code: "context_changed" } }, 409)
    );

    await act(async () => {
      await fetch("/api/anything");
    });

    await waitFor(() => expect(screen.getByText("stale")).toBeTruthy());
  });
});

describe("the first-sign-in picker", () => {
  const MULTI: Assignment[] = [
    at(ET_REF, "Judge"),
    at(ET_REF, "LegalTextManager"),
    at(IAC_REF, "Judge"),
  ];
  const resolved = () =>
    vi.fn<(a: Assignment) => Promise<void>>(async () => undefined);

  it("with the flag off keeps a button for each role (unchanged)", () => {
    render(<ChooseJurisdiction assignments={MULTI} onChoose={resolved()} />);
    expect(
      screen.getByRole("button", { name: "Judge in Employment Tribunal" })
    ).toBeTruthy();
    expect(
      screen.getByRole("button", {
        name: "Legal text manager in Employment Tribunal",
      })
    ).toBeTruthy();
    expect(screen.getByText(/choose the one you're working as/)).toBeTruthy();
  });

  it("with the flag on lists a jurisdiction once, the roles held there as text, and no role to choose", async () => {
    const onChoose = resolved();
    render(
      <ChooseJurisdiction assignments={MULTI} onChoose={onChoose} union />
    );

    const et = screen.getByRole("button", {
      name: "ET Employment Tribunal Judge, Legal text manager",
    });
    expect(et.textContent).toContain("Judge, Legal text manager");
    expect(
      screen.queryByRole("button", { name: "Judge in Employment Tribunal" })
    ).toBeNull();
    expect(screen.getAllByRole("button")).toHaveLength(2);
    expect(screen.queryByText(/choose the one you're working as/)).toBeNull();

    await userEvent.click(et);
    expect(onChoose).toHaveBeenCalledTimes(1);
    expect(onChoose.mock.calls[0][0].jurisdiction?.code).toBe("ET");
  });

  it("with the flag on still has a button for each global role: there the role is the choice", () => {
    render(
      <ChooseJurisdiction
        assignments={[
          at(ET_REF, "Judge"),
          at(null, "JurisdictionSuperAdministrator"),
          at(null, "SystemAdministrator"),
        ]}
        onChoose={resolved()}
        union
      />
    );
    expect(
      screen.getByRole("button", {
        name: "Jurisdiction super administrator in All jurisdictions",
      })
    ).toBeTruthy();
    expect(
      screen.getByRole("button", {
        name: "System administrator in All jurisdictions",
      })
    ).toBeTruthy();
    expect(screen.getByText(/choose the one you're working as/)).toBeTruthy();
  });

  it("through the provider: shows one row per jurisdiction and sends no role", async () => {
    flags = {
      dictation_enabled: true,
      redesign_front_door: true,
      union_roles: true,
    };
    meAnswer = {
      ...ME.choose,
      assignments: MULTI,
    };
    render(<AccessProvider>{null}</AccessProvider>);

    await screen.findByRole("heading", {
      name: "Where are you working today?",
    });
    const et = await screen.findByRole("button", {
      name: "ET Employment Tribunal Judge, Legal text manager",
    });

    await userEvent.click(et);

    await waitFor(() => expect(contextCalls()).toHaveLength(1));
    expect(JSON.parse(contextCalls()[0][1].body)).toEqual({
      jurisdiction: "ET",
      union_roles: true,
    });
  });

  it("through the provider with the flag off: a button for each role, and the role is sent", async () => {
    flags = { dictation_enabled: true, redesign_front_door: true };
    meAnswer = { ...ME.choose, assignments: MULTI };
    render(<AccessProvider>{null}</AccessProvider>);

    await userEvent.click(
      await screen.findByRole("button", {
        name: "Legal text manager in Employment Tribunal",
      })
    );

    await waitFor(() => expect(contextCalls()).toHaveLength(1));
    expect(JSON.parse(contextCalls()[0][1].body)).toEqual({
      jurisdiction: "ET",
      role: "LegalTextManager",
    });
  });
});

describe("the account page's roles table", () => {
  it("is one row per jurisdiction with the roles held there as text, flag on or off (D1)", async () => {
    const { RolesTable } = await import("@/components/access/roles-table");
    render(<RolesTable assignments={ME.manyJurisdictions.assignments} />);
    const rows = screen.getAllByRole("row").slice(1);
    expect(rows.map((r) => r.textContent)).toEqual([
      "IACImmigration and Asylum ChamberJudge",
      "ETEmployment TribunalJudgeLegal text manager",
      "SSCSSocial Security and Child SupportJurisdiction administrator",
      "Service-wideJurisdiction super administrator",
    ]);
  });
});
