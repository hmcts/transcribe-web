import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MeResponse } from "@/lib/access/types";
import { ME } from "../access-helpers";
import { ET, IAC } from "../jurisdiction-helpers";

// DIAAT-330: the material of the jurisdiction the user works in is loaded before
// any page that is about material, and decides what the user sees. DIAAT-373:
// which jurisdiction that is comes from the access provider.

let pathname = "/";
vi.mock("next/navigation", () => ({ usePathname: () => pathname }));
vi.mock("@/lib/access/api", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/lib/access/api")>()),
  fetchCurrentJurisdiction: vi.fn(),
}));

let mockPersona: MeResponse = ME.judge;
vi.mock("@/providers/access", async () =>
  (await import("../access-helpers")).mockAccessModule(() => mockPersona)
);

import { AccessApiError, fetchCurrentJurisdiction } from "@/lib/access/api";
import {
  JurisdictionProvider,
  useJurisdiction,
  useJurisdictionSettings,
  useWording,
} from "@/providers/jurisdiction";

const fetchCurrent = vi.mocked(fetchCurrentJurisdiction);

function Probe() {
  const { current, hasHearingRecordings, resolved, jurisdictions } =
    useJurisdiction();
  const wording = useWording();
  const settings = useJurisdictionSettings();
  return (
    <div>
      <p>case reference: {settings.caseReferenceName}</p>
      <p>example: {settings.caseReferenceExample || "none"}</p>
      <p>guidance: {settings.dictationStopGuidance}</p>
      <p>material for {current?.code}</p>
      <p>{wording("records.column_title")}</p>
      <p>recordings: {String(hasHearingRecordings)}</p>
      <p>resolved: {String(resolved)}</p>
      <p>jurisdictions: {jurisdictions.map((j) => j.code).join(",")}</p>
    </div>
  );
}

function renderProvider() {
  return render(
    <JurisdictionProvider>
      <Probe />
    </JurisdictionProvider>
  );
}

const inIac = (): MeResponse => ({
  ...ME.judge,
  assignments: [{ jurisdiction: { code: "IAC", name: IAC.name }, role: "Judge" }],
  active: { jurisdiction: { code: "IAC", name: IAC.name }, role: "Judge" },
});

describe("JurisdictionProvider", () => {
  beforeEach(() => {
    pathname = "/";
    mockPersona = ME.judge;
    fetchCurrent.mockReset();
  });

  it("shows nothing of the material until the jurisdiction is known", () => {
    fetchCurrent.mockReturnValue(
      new Promise(() => {
        /* never resolves */
      })
    );
    renderProvider();
    const status = screen.getByText("Loading your jurisdiction...");
    expect(status.getAttribute("role")).toBe("status");
    // Not aria-busy: that on a live region or an ancestor of one holds its announcements back.
    expect(status.closest("[aria-busy]")).toBeNull();
    expect(screen.queryByText(/material for/)).toBeNull();
  });

  it("tells the admin area when the jurisdiction has settled, even if there is none (DIAAT-342)", async () => {
    pathname = "/admin"; // opens without a jurisdiction
    mockPersona = ME.jurisdictionSuperAdministrator; // a global role: no jurisdiction
    renderProvider();

    expect(await screen.findByText("resolved: true")).toBeTruthy();
    expect(screen.getByText("material for")).toBeTruthy();
    expect(fetchCurrent).not.toHaveBeenCalled();
  });

  it.each(["/manage", "/manage/people", "/manage/requests/abc"])(
    "tells Manage, %s, when the jurisdiction has settled, even if there is none (DIAAT-564)",
    async (path) => {
      pathname = path; // opens without a jurisdiction, as /admin does
      mockPersona = ME.jurisdictionSuperAdministrator;
      renderProvider();

      expect(await screen.findByText("resolved: true")).toBeTruthy();
      expect(screen.getByText("material for")).toBeTruthy();
      expect(fetchCurrent).not.toHaveBeenCalled();
    }
  );

  it("waits for the jurisdiction in the admin area, which opens before it", async () => {
    pathname = "/admin";
    let answer: (value: typeof ET) => void = () => undefined;
    fetchCurrent.mockReturnValue(
      new Promise((resolve) => {
        answer = resolve;
      })
    );
    renderProvider();
    expect(screen.getByText("resolved: false")).toBeTruthy();

    answer(ET);
    expect(await screen.findByText("resolved: true")).toBeTruthy();
    expect(screen.getByText("material for ET")).toBeTruthy();
  });

  it("tells the admin area when the jurisdiction could not be loaded", async () => {
    pathname = "/admin";
    fetchCurrent.mockRejectedValue(new AccessApiError("down", 500));
    renderProvider();

    expect(await screen.findByText("resolved: true")).toBeTruthy();
  });

  it("gives the material the jurisdiction's wording and what it uses", async () => {
    mockPersona = inIac();
    fetchCurrent.mockResolvedValue(IAC);
    renderProvider();

    expect(await screen.findByText("material for IAC")).toBeTruthy();
    expect(screen.getByText("Hearing")).toBeTruthy();
    expect(screen.getByText("recordings: true")).toBeTruthy();
    expect(screen.getByText("jurisdictions: IAC")).toBeTruthy();
  });

  it("uses neutral wording for anything a jurisdiction does not set", async () => {
    fetchCurrent.mockResolvedValue(ET);
    renderProvider();

    expect(await screen.findByText("material for ET")).toBeTruthy();
    expect(screen.getByText("Title")).toBeTruthy();
    expect(screen.queryByText("Hearing")).toBeNull();
    expect(screen.getByText("recordings: false")).toBeTruthy();
  });

  // manageother-21 (D36): the four settings come from the API's resolved values, else the old keys.
  it("gives the four settings the API resolved", async () => {
    fetchCurrent.mockResolvedValue({
      ...ET,
      settings: {
        case_reference_name: "Claim number",
        case_reference_example: "PA/01234/2026",
        dictation_stop_guidance: "Ask the clerk.",
      },
    });
    renderProvider();

    expect(
      await screen.findByText("case reference: Claim number")
    ).toBeTruthy();
    expect(screen.getByText("example: PA/01234/2026")).toBeTruthy();
    expect(screen.getByText("guidance: Ask the clerk.")).toBeTruthy();
  });

  it("falls back to the old wording keys when the API sends no settings (a page newer than its API)", async () => {
    fetchCurrent.mockResolvedValue({
      ...ET,
      wording: { "records.column_title": "Appeal number" },
    });
    renderProvider();

    expect(
      await screen.findByText("case reference: Appeal number")
    ).toBeTruthy();
    expect(screen.getByText("example: none")).toBeTruthy();
  });

  it("uses the neutral settings for a jurisdiction that sets nothing", async () => {
    fetchCurrent.mockResolvedValue(ET);
    renderProvider();
    expect(
      await screen.findByText("case reference: Case reference")
    ).toBeTruthy();
    expect(screen.getByText("example: none")).toBeTruthy();
  });

  it("uses the neutral settings outside any jurisdiction", async () => {
    pathname = "/manage";
    mockPersona = ME.jurisdictionSuperAdministrator;
    renderProvider();

    expect(await screen.findByText("resolved: true")).toBeTruthy();
    expect(screen.getByText("case reference: Case reference")).toBeTruthy();
    expect(screen.getByText("example: none")).toBeTruthy();
  });

  it("works with neutral material when the API has no material for this context", async () => {
    fetchCurrent.mockRejectedValue(new AccessApiError("Not found", 404));
    renderProvider();

    expect(await screen.findByText("resolved: true")).toBeTruthy();
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
  });

  it("offers to try again when the jurisdiction cannot be loaded", async () => {
    fetchCurrent.mockRejectedValueOnce(new AccessApiError("network"));
    renderProvider();

    const retry = await screen.findByRole("button", { name: "Try again" });
    fetchCurrent.mockResolvedValue(IAC);
    fireEvent.click(retry);
    await waitFor(() =>
      expect(screen.getByText("material for IAC")).toBeTruthy()
    );
  });

  it.each([
    "/privacy",
    "/cookies",
    "/accessibility",
    "/admin",
  ])("renders %s, which holds no one's material, without a jurisdiction", (page) => {
    pathname = page;
    fetchCurrent.mockReturnValue(
      new Promise(() => {
        /* never resolves */
      })
    );
    renderProvider();
    expect(screen.getByText("material for")).toBeTruthy();
    expect(screen.getByText("Title")).toBeTruthy(); // neutral, not anyone's wording
  });

  // content-1: Help's topics read hasHearingRecordings, wording and flags from the
  // material, so for a judge it waits for it (no flash of missing topics).
  it("makes /help wait for the jurisdiction's material, as any page about material", async () => {
    pathname = "/help";
    let resolve!: (value: typeof IAC) => void;
    fetchCurrent.mockReturnValue(new Promise((r) => (resolve = r)));
    renderProvider();

    expect(screen.getByText("Loading your jurisdiction...")).toBeTruthy();
    expect(screen.queryByText(/recordings:/)).toBeNull();

    resolve(IAC);
    expect(await screen.findByText("material for IAC")).toBeTruthy();
  });

  it("does not hang /help for a user with no jurisdiction", async () => {
    pathname = "/help";
    mockPersona = ME.noAccess;
    renderProvider();

    expect(await screen.findByText("resolved: true")).toBeTruthy();
    expect(fetchCurrent).not.toHaveBeenCalled();
  });
});

// DIAAT-565a (shell-18-states-core): under `redesign_shell` loading and failing are the shared
// states. The describe above keeps asserting today's words with the flag off.
describe("JurisdictionProvider with redesign_shell on", () => {
  beforeEach(() => {
    pathname = "/";
    mockPersona = ME.judge;
    fetchCurrent.mockReset();
    vi.stubEnv("NEXT_PUBLIC_REDESIGN", "true");
  });
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("loading is a skeleton and a polite status", () => {
    fetchCurrent.mockReturnValue(new Promise(() => undefined));
    renderProvider();

    expect(screen.getByRole("status").textContent).toBe("Loading BenchNotes…");
    expect(screen.queryByText("Loading your jurisdiction...")).toBeNull();
    expect(screen.queryByText(/material for/)).toBeNull();
  });

  it("failing is 'BenchNotes couldn’t load' with Try again, which asks again", async () => {
    fetchCurrent.mockRejectedValueOnce(new AccessApiError("down", 500));
    renderProvider();

    expect(
      await screen.findByRole("heading", { level: 1, name: "BenchNotes couldn’t load" })
    ).toBeTruthy();
    fetchCurrent.mockResolvedValue(ET);
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(await screen.findByText("material for ET")).toBeTruthy();
  });
});
