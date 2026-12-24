import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ChooseContext } from "@/components/access/choose-context";
import { ChooseJurisdiction } from "@/components/access/choose-jurisdiction";
import { jurisdictionCards } from "@/lib/access/choices";
import type { Assignment } from "@/lib/access/types";
import { expectLabelInName } from "../a11y/structure";
import { ET_REF, IAC_REF, ME, SSCS_REF } from "../access-helpers";

// DIAAT-551a, shell-15: "Where are you working today?" (the redesigned first sign-in
// screen). The choice itself, the save-first guard and the reload stay in AccessProvider
// (tests/unit/access-provider.test.tsx); this is the screen.

const at = (
  jurisdiction: Assignment["jurisdiction"],
  role: string
): Assignment => ({ jurisdiction, role });

/** Judge in IAC; judge and legal text manager in ET; administrator in SSCS (a draft); and a
 * global super administrator listed first by the API, to show that global roles go last. */
const MANY: Assignment[] = [
  at(null, "JurisdictionSuperAdministrator"),
  at(IAC_REF, "Judge"),
  at(ET_REF, "Judge"),
  at(ET_REF, "LegalTextManager"),
  at({ ...SSCS_REF, stage: "draft" }, "JurisdictionAdministrator"),
];

/**
 * Every piece of text a button shows, in order, as words (the tile and the name are two pieces).
 * Unlike the helper's own reading, `aria-hidden` text counts, as the code tile is hidden from the
 * tree but not from a person; only visually hidden text does not.
 */
function shownOn(button: Element): string {
  const pieces: string[] = [];
  const walk = (node: Node) => {
    if (node.nodeType === Node.TEXT_NODE) pieces.push(node.textContent ?? "");
    else if (!(node as Element).matches?.("[hidden], .sr-only")) {
      for (const child of node.childNodes) walk(child);
    }
  };
  walk(button);
  return pieces.join(" ");
}

const resolved = () =>
  vi.fn<(a: Assignment) => Promise<void>>(async () => undefined);

afterEach(() => {
  document.documentElement.className = "";
});

describe("jurisdictionCards", () => {
  it("groups by jurisdiction in API order, with the global roles last", () => {
    const cards = jurisdictionCards(MANY);
    expect(cards.map((c) => c.key)).toEqual(["IAC", "ET", "SSCS", "-"]);
    expect(cards[1]?.roles.map((r) => r.role)).toEqual([
      "Judge",
      "LegalTextManager",
    ]);
    expect(cards[3]?.where).toBeNull();
  });

  it("is empty for no assignments and drops nothing", () => {
    expect(jurisdictionCards([])).toEqual([]);
    expect(
      jurisdictionCards(ME.sysadminMultiAsJudge.assignments).flatMap(
        (c) => c.roles
      )
    ).toHaveLength(3);
  });
});

describe("the redesigned picker", () => {
  it("says where you are, and the heading has focus", async () => {
    render(<ChooseJurisdiction assignments={MANY} onChoose={resolved()} />);
    const h1 = screen.getByRole("heading", {
      level: 1,
      name: "Where are you working today?",
    });
    await waitFor(() => expect(document.activeElement).toBe(h1));
    expect(h1.getAttribute("tabindex")).toBe("-1");
  });

  it("lists one card per jurisdiction as a list, global roles last under All jurisdictions", () => {
    render(<ChooseJurisdiction assignments={MANY} onChoose={resolved()} />);
    const items = within(screen.getByRole("list")).getAllByRole("listitem");
    expect(items).toHaveLength(4);
    expect(items[3]?.textContent).toContain("All jurisdictions");
    expect(
      screen.getByRole("button", {
        name: "ALL All jurisdictions Jurisdiction super administrator",
      })
    ).toBeTruthy();
  });

  it("makes a one-role jurisdiction one button named 'name role'", () => {
    render(<ChooseJurisdiction assignments={MANY} onChoose={resolved()} />);
    const button = screen.getByRole("button", {
      name: "IAC Immigration and Asylum Chamber Judge",
    });
    // The visible text, the code tile first, is at the start of the name (AC-X6): the tile is
    // hidden from the tree but a person sees it and may say it.
    expect(button.textContent).toContain("Immigration and Asylum Chamber");
    expect(button.textContent?.toLowerCase()).toContain("judge");
    expect(button.querySelector('[aria-hidden="true"]')?.textContent).toBe(
      "IAC"
    );
    expect(button.getAttribute("aria-label")?.startsWith("IAC ")).toBe(true);
  });

  it("makes a several-role jurisdiction a group named by its heading, one button per role", () => {
    render(<ChooseJurisdiction assignments={MANY} onChoose={resolved()} />);
    const group = screen.getByRole("group", { name: "Employment Tribunal" });
    expect(within(group).getByRole("heading", { level: 2 }).textContent).toBe(
      "Employment Tribunal"
    );
    const buttons = within(group).getAllByRole("button");
    expect(buttons.map((b) => b.textContent)).toEqual([
      "Judge",
      "Legal text manager",
    ]);
    expect(
      within(group).getByRole("button", {
        name: "Legal text manager in Employment Tribunal",
      })
    ).toBeTruthy();
  });

  it("says a draft or test jurisdiction is not live, in the name and on the card", () => {
    render(<ChooseJurisdiction assignments={MANY} onChoose={resolved()} />);
    const button = screen.getByRole("button", {
      name: "SSCS Social Security and Child Support Draft Jurisdiction administrator (Draft: not live yet)",
    });
    expect(button.textContent).toContain("Draft");
  });

  it("names every button with the text it shows first, in the order it shows it (AC-X6, 2.5.3)", () => {
    render(<ChooseJurisdiction assignments={MANY} onChoose={resolved()} />);
    const buttons = screen.getAllByRole("button");
    // One-role cards (IAC, SSCS, All jurisdictions) and two roles in ET.
    expect(buttons).toHaveLength(5);
    // `expectLabelInName` leaves out what is `aria-hidden`, which is the code tile: it is
    // visible, so the text compared is everything the button shows.
    for (const button of buttons) expectLabelInName(button, shownOn(button));
    // The stage note is shown, so it comes before the role in the name.
    expect(
      screen
        .getByRole("button", {
          name: /^SSCS Social Security and Child Support/,
        })
        .getAttribute("aria-label")
    ).toMatch(
      /^SSCS Social Security and Child Support Draft Jurisdiction admin/
    );
  });

  it("calls onChoose with the assignment of the button pressed", async () => {
    const user = userEvent.setup();
    const onChoose = resolved();
    render(<ChooseJurisdiction assignments={MANY} onChoose={onChoose} />);

    await user.click(
      screen.getByRole("button", {
        name: "Legal text manager in Employment Tribunal",
      })
    );
    expect(onChoose).toHaveBeenCalledTimes(1);
    expect(onChoose).toHaveBeenCalledWith(at(ET_REF, "LegalTextManager"));
  });

  it("passes the pair of a single-role card too", async () => {
    const user = userEvent.setup();
    const onChoose = resolved();
    render(<ChooseJurisdiction assignments={MANY} onChoose={onChoose} />);
    await user.click(
      screen.getByRole("button", {
        name: "IAC Immigration and Asylum Chamber Judge",
      })
    );
    expect(onChoose).toHaveBeenCalledWith(at(IAC_REF, "Judge"));
  });

  it("works from the keyboard", async () => {
    const user = userEvent.setup();
    const onChoose = resolved();
    render(
      <ChooseJurisdiction
        assignments={ME.choose.assignments}
        onChoose={onChoose}
      />
    );
    await user.tab();
    expect(document.activeElement?.textContent).toContain(
      "Employment Tribunal"
    );
    await user.keyboard("{Enter}");
    expect(onChoose).toHaveBeenCalledWith(at(ET_REF, "Judge"));
  });

  it("disables every button and says it is opening while a choice is made", async () => {
    const user = userEvent.setup();
    render(
      <ChooseJurisdiction
        assignments={MANY}
        onChoose={() => new Promise(() => undefined)}
      />
    );
    expect(screen.getByRole("status").textContent).toBe("");
    await user.click(
      screen.getByRole("button", {
        name: "IAC Immigration and Asylum Chamber Judge",
      })
    );

    expect(screen.getByRole("status").textContent).toBe("Opening BenchNotes…");
    for (const button of screen.getAllByRole("button")) {
      expect((button as HTMLButtonElement).disabled).toBe(true);
    }
  });

  it("shows an alert on failure, brings the buttons back and returns focus to the one pressed", async () => {
    const user = userEvent.setup();
    const onChoose = vi
      .fn<(a: Assignment) => Promise<void>>()
      .mockRejectedValueOnce(new Error("network"))
      .mockResolvedValue(undefined);
    render(<ChooseJurisdiction assignments={MANY} onChoose={onChoose} />);
    const button = screen.getByRole("button", {
      name: "Judge in Employment Tribunal",
    });

    await user.click(button);

    const alert = await screen.findByRole("alert");
    expect(alert.textContent).toBe(
      "That did not work. Check your connection and try again."
    );
    expect(screen.getByRole("status").textContent).toBe("");
    for (const b of screen.getAllByRole("button")) {
      expect((b as HTMLButtonElement).disabled).toBe(false);
    }
    expect(document.activeElement).toBe(button);

    await user.click(button);
    await waitFor(() => expect(screen.queryByRole("alert")).toBeNull());
    expect(onChoose).toHaveBeenCalledTimes(2);
  });

  it("has no remembered-choice checkbox, no open count and no role-free claim", () => {
    render(<ChooseJurisdiction assignments={MANY} onChoose={resolved()} />);
    expect(screen.queryByRole("checkbox")).toBeNull();
    expect(document.body.textContent).not.toMatch(/remember/i);
    expect(document.body.textContent).not.toMatch(/\d+ open/);
    expect(document.body.textContent).not.toMatch(/don.t need to pick a role/);
  });

  it("asks about the role only when a jurisdiction has more than one", () => {
    const { unmount } = render(
      <ChooseJurisdiction assignments={MANY} onChoose={resolved()} />
    );
    expect(document.body.textContent).toContain(
      "Choose where you're working. You can change it at any time from the top of the page."
    );
    expect(document.body.textContent).toContain(
      "Where you hold more than one role, choose the one you're working as."
    );
    unmount();

    render(
      <ChooseJurisdiction
        assignments={ME.choose.assignments}
        onChoose={resolved()}
      />
    );
    expect(document.body.textContent).not.toContain("more than one role");
  });

  it("wraps itself in its own bn scope, so the tokens exist with bn off <html>", () => {
    expect(document.documentElement.classList.contains("bn")).toBe(false);
    const { container } = render(
      <ChooseJurisdiction assignments={MANY} onChoose={resolved()} />
    );
    const wrapper = container.firstElementChild;
    expect(wrapper?.classList.contains("bn")).toBe(true);
    expect(wrapper?.contains(screen.getByRole("heading", { level: 1 }))).toBe(
      true
    );
    expect(wrapper?.getAttribute("style")).toContain("radial-gradient");
  });
});

describe("the live screen", () => {
  it("still renders ChooseContext, with its heading and buttons, untouched", () => {
    render(
      <ChooseContext
        assignments={ME.choose.assignments}
        onChoose={resolved()}
      />
    );
    expect(
      screen.getByRole("heading", {
        name: "Choose where and as what you are working",
      })
    ).toBeTruthy();
    expect(
      screen.getByRole("button", { name: /Employment Tribunal as judge/ })
    ).toBeTruthy();
  });
});
