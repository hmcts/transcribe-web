import { readFileSync } from "node:fs";
import { resolve as resolvePath } from "node:path";
import { act, cleanup, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { announce } from "@/lib/announce";
import { flags, media, setNarrow, stubMedia } from "./ask-flags";
import { Page } from "./ask-slot-harness";

vi.mock("@/lib/announce", () => ({ announce: vi.fn() }));
vi.mock("@/providers/runtime-flags", async () =>
  (await import("./ask-flags")).askFlagsMock()
);
vi.mock("@/components/workspace/workspace-context", async () =>
  (await import("./ask-flags")).askWorkspaceMock()
);
vi.mock("@/providers/transcripts", async () =>
  (await import("./ask-flags")).askTranscriptsMock()
);
vi.mock("@/providers/jurisdiction", async () =>
  (await import("./ask-flags")).askJurisdictionMock()
);
vi.mock("next/navigation", async () =>
  (await import("./ask-flags")).askNavigationMock()
);

const announced = () => vi.mocked(announce).mock.calls.map((c) => c[0]);
const root = document.documentElement;
const main = () => document.querySelector('[data-slot="workspace-main"]');
const footer = () => document.querySelector('[data-slot="app-footer"]');
const panel = () => document.getElementById("ask-panel");
const pill = () => document.getElementById("ask-pill");
const box = () => document.getElementById("ask-in");
const isInert = (el: Element | null) => el?.hasAttribute("inert") === true;

function key(init: KeyboardEventInit, target: EventTarget = document.body) {
  const event = new KeyboardEvent("keydown", {
    bubbles: true,
    cancelable: true,
    ...init,
  });
  act(() => {
    target.dispatchEvent(event);
  });
  return event;
}
const pressEscape = (target?: EventTarget) => key({ key: "Escape" }, target);

async function openSheet() {
  media.narrow = true;
  const view = render(<Page />);
  act(() => pill()?.click());
  await waitFor(() => expect(document.activeElement).toBe(box()));
  return view;
}

beforeEach(() => {
  stubMedia();
  vi.mocked(announce).mockClear();
});
afterEach(() => {
  cleanup();
  document.body.innerHTML = "";
  root.style.removeProperty("--ask-w");
  vi.unstubAllGlobals();
});

describe("narrow: the bar, then the sheet", () => {
  it("starts as the bar: no panel, the page not inert", () => {
    media.narrow = true;
    render(<Page />);
    expect(panel()).toBeNull();
    expect(pill()).not.toBeNull();
    expect(isInert(main())).toBe(false);
    expect(isInert(footer())).toBe(false);
  });

  it("opens as a sheet and moves focus into the box", async () => {
    await openSheet();
    expect(panel()?.getAttribute("data-mode")).toBe("sheet");
    expect(pill()).toBeNull();
    expect(document.activeElement).toBe(box());
  });

  it("makes the main area and the footer inert while open, and nothing else", async () => {
    await openSheet();
    expect(isInert(main())).toBe(true);
    expect(isInert(footer())).toBe(true);
    // The header is not covered (the sheet starts under it), and the sheet itself is live.
    expect(isInert(screen.getByRole("button", { name: "site header" }))).toBe(
      false
    );
    expect(isInert(panel())).toBe(false);
  });

  it("takes inert off when Minimise is pressed, and focus goes to the bar", async () => {
    await openSheet();
    await userEvent.click(screen.getByRole("button", { name: "Minimise Ask" }));
    expect(isInert(main())).toBe(false);
    expect(isInert(footer())).toBe(false);
    await waitFor(() => expect(document.activeElement).toBe(pill()));
  });

  it("takes inert off when Escape closes it, returns focus to the bar and announces", async () => {
    await openSheet();
    const event = pressEscape(box() ?? undefined);
    expect(event.defaultPrevented).toBe(true);
    expect(panel()).toBeNull();
    expect(isInert(main())).toBe(false);
    expect(isInert(footer())).toBe(false);
    await waitFor(() => expect(document.activeElement).toBe(pill()));
    expect(announced()).toContain("Ask minimised. Your conversation is kept.");
  });

  it("takes inert off when the route leaves a hearing: a footer that outlives it (it is the shell's) is released", async () => {
    const outside = document.createElement("footer");
    outside.setAttribute("data-slot", "app-footer");
    document.body.appendChild(outside);
    const { unmount } = await openSheet();
    expect(outside.hasAttribute("inert")).toBe(true);
    unmount();
    expect(outside.hasAttribute("inert")).toBe(false);
  });

  it("takes inert off when the flag turns off", async () => {
    const { rerender } = await openSheet();
    expect(isInert(main())).toBe(true);
    flags.assistant = false;
    rerender(<Page />);
    expect(panel()).toBeNull();
    expect(pill()).toBeNull();
    expect(isInert(main())).toBe(false);
    expect(isInert(footer())).toBe(false);
  });

  it("takes inert off when the window is widened (the sheet becomes the docked column)", async () => {
    await openSheet();
    setNarrow(false);
    expect(isInert(main())).toBe(false);
    expect(isInert(footer())).toBe(false);
    expect(panel()?.getAttribute("data-mode")).toBe("docked");
  });

  it("leaves an element that was already inert as it found it", async () => {
    media.narrow = true;
    render(<Page />);
    main()?.setAttribute("inert", "");
    act(() => pill()?.click());
    expect(isInert(footer())).toBe(true);
    await userEvent.click(screen.getByRole("button", { name: "Minimise Ask" }));
    expect(isInert(main())).toBe(true);
    expect(isInert(footer())).toBe(false);
  });
});

describe("Escape", () => {
  it("does nothing to a docked panel", () => {
    render(<Page />);
    expect(pressEscape(box() ?? undefined).defaultPrevented).toBe(false);
    expect(panel()).not.toBeNull();
  });

  it("does nothing while a dialog is open", async () => {
    await openSheet();
    const dialog = document.createElement("div");
    dialog.setAttribute("role", "dialog");
    document.body.appendChild(dialog);
    expect(pressEscape(box() ?? undefined).defaultPrevented).toBe(false);
    expect(panel()).not.toBeNull();
    dialog.remove();
  });

  it("leaves a key press something else already used", async () => {
    await openSheet();
    const handler = (e: KeyboardEvent) => e.preventDefault();
    box()?.addEventListener("keydown", handler);
    pressEscape(box() ?? undefined);
    expect(panel()).not.toBeNull();
  });

  it("does not close the sheet from a control outside it (a menu in the header)", async () => {
    await openSheet();
    const target = screen.getByRole("button", { name: "site header" });
    expect(pressEscape(target).defaultPrevented).toBe(false);
    expect(panel()).not.toBeNull();
  });

  it("closes it when nothing has focus (the body)", async () => {
    await openSheet();
    (document.activeElement as HTMLElement | null)?.blur();
    pressEscape(document.body);
    expect(panel()).toBeNull();
  });

  it("ignores Escape while an input method is composing", async () => {
    await openSheet();
    key({ key: "Escape", isComposing: true }, box() ?? undefined);
    expect(panel()).not.toBeNull();
  });
});

describe("--ask-w, the width the docked panel takes", () => {
  it("is published on <html> only while the panel is docked", async () => {
    render(<Page />);
    expect(root.style.getPropertyValue("--ask-w")).toBe("380px");
    await userEvent.click(screen.getByRole("button", { name: "Minimise Ask" }));
    expect(root.style.getPropertyValue("--ask-w")).toBe("");
    act(() => pill()?.click());
    expect(root.style.getPropertyValue("--ask-w")).toBe("380px");
  });

  it("is not set for a sheet: the page behind does not move", async () => {
    await openSheet();
    expect(root.style.getPropertyValue("--ask-w")).toBe("");
  });

  it("is given back when the route leaves the hearing and when the flag goes off", () => {
    const { unmount } = render(<Page />);
    expect(root.style.getPropertyValue("--ask-w")).toBe("380px");
    unmount();
    expect(root.style.getPropertyValue("--ask-w")).toBe("");

    const again = render(<Page />);
    expect(root.style.getPropertyValue("--ask-w")).toBe("380px");
    flags.assistant = false;
    again.rerender(<Page />);
    expect(root.style.getPropertyValue("--ask-w")).toBe("");
  });

  it("is never set with the flag off", () => {
    flags.assistant = false;
    render(<Page />);
    expect(root.style.getPropertyValue("--ask-w")).toBe("");
  });
});

describe("the slot", () => {
  it("is the one landmark: the panel itself, named by its heading", () => {
    render(<Page />);
    expect(
      screen.getAllByRole("complementary", { name: "Ask about this hearing" })
    ).toHaveLength(1);
    expect(panel()?.getAttribute("data-slot")).toBe("ask-slot");
    expect(panel()?.className).toMatch(/\bask\b/);
  });

  it("is an empty hidden region with the flag off, as before", () => {
    flags.assistant = false;
    const { container } = render(<Page />);
    const region = container.querySelector('[data-slot="ask-slot"]');
    expect(region?.hasAttribute("hidden")).toBe(true);
    expect(screen.queryByRole("complementary")).toBeNull();
  });

  it("drops the rise-in class under reduced motion", () => {
    media.calm = true;
    render(<Page />);
    expect(panel()?.className).not.toMatch(/ask-in/);
  });
});

describe("where the rules live (a stylesheet and a source scan: jsdom cannot lay out)", () => {
  const read = (path: string) =>
    readFileSync(resolvePath(process.cwd(), path), "utf8");
  const css = read("app/globals.css");

  it("positions the panel from --chrome-top, never from a measurement of the header", () => {
    const block = css.slice(css.indexOf("\n.ask {"));
    const rule = block.slice(0, block.indexOf("}"));
    expect(rule).toContain("position: fixed");
    expect(rule).toContain("top: var(--chrome-top)");
    expect(rule).toContain("right: 0");
    expect(rule).toContain("bottom: 0");
    expect(rule).toContain("width: 380px");
    expect(rule).toContain("border-left: 1px solid var(--ask-border)");
    expect(rule).toContain("z-index: 30");
    for (const file of [
      "components/workspace/ask-slot.tsx",
      "components/workspace/ask/ask-panel.tsx",
      "components/workspace/ask/ask-pill.tsx",
      "components/workspace/ask/use-ask-layout.ts",
      "components/workspace/ask/use-ask-shortcut.ts",
      "components/workspace/ask/use-sheet-inert.ts",
    ]) {
      const source = read(file);
      expect(source, file).not.toMatch(/getBoundingClientRect/);
      expect(source, file).not.toMatch(/\.topbar|addEventListener\("scroll"/);
    }
  });

  it("makes it a sheet at 1100px and below: above the page's chrome, 440px, with a shadow", () => {
    const media = css.slice(
      css.indexOf("@media (max-width: 1100px) {\n  .ask {")
    );
    const rule = media.slice(0, media.indexOf("}\n}") + 3);
    expect(rule).toContain("z-index: 45");
    expect(rule).toContain("width: min(440px, 100vw)");
    expect(rule).toContain("box-shadow: var(--ask-shadow-3)");
  });

  it("keeps the bar above the dock: --dock-h plus the dock's own gap above the screen's edge", () => {
    const start = css.indexOf("\n.ask-pill {\n  position: fixed");
    const rule = css.slice(start, css.indexOf("\n}\n", start));
    expect(rule).toContain("var(--dock-h, 0px)");
    expect(rule).toMatch(
      /min\(var\(--dock-h, 0px\), max\(1rem, env\(safe-area-inset-bottom/
    );
  });

  it("has --ask-w at 0 on :root and uses it in the grid, the footer and the dock", () => {
    expect(css).toMatch(/--ask-w: 0px;/);
    expect(read("components/workspace/hearing-workspace.tsx")).toContain(
      "grid-cols-[minmax(0,1fr)_var(--ask-w,0px)]"
    );
    const footer = read("components/shell/app-footer.tsx");
    expect(footer).toContain('data-slot="app-footer"');
    expect(footer).toContain("min-[761px]:pr-[calc(28px+var(--ask-w,0px))]");
    expect(read("components/workspace/dictation/dock.tsx")).toContain(
      "calc((100% - var(--ask-w, 0px)) / 2)"
    );
  });

  it("puts a two-column tab's rail under the content between 1101 and 1520px with Ask docked", () => {
    const start = css.indexOf(
      "@media (min-width: 1101px) and (max-width: 1520px)"
    );
    expect(start).toBeGreaterThan(0);
    const rule = css.slice(start, css.indexOf("\n}\n", start) + 3);
    expect(rule).toContain(
      '[data-slot="hearing-workspace"].has-ask [data-ask-grid]'
    );
    expect(rule).toContain("grid-template-columns: minmax(0, 1fr)");
    expect(rule).toMatch(/\[data-ask-rail\]\s*{\s*position: static/);
    // Details marks its grid and its rail; Decision's layout adds the same two marks.
    expect(read("components/workspace/details/details-tab.tsx")).toContain(
      "data-ask-grid"
    );
    expect(read("components/workspace/details/answers-rail.tsx")).toContain(
      "data-ask-rail"
    );
  });
});
