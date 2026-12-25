import { readFileSync } from "node:fs";
import path from "node:path";
import { compile } from "@tailwindcss/node";
import { act, render } from "@testing-library/react";
import { beforeAll, describe, expect, it, vi } from "vitest";
import { TranscribingCard } from "@/components/hearings/today/transcribing-card";
import { Progress } from "@/components/ui/progress";
import { ToastHost } from "@/components/ui/toast-host";
import type { HearingListItem } from "@/lib/hearings/types";
import { toast, toastStore } from "@/lib/toast";

vi.mock("next/link", () => ({
  default: ({
    children,
    href,
    ...props
  }: {
    children: React.ReactNode;
    href: string;
    [key: string]: unknown;
  }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));

/**
 * Forced colours (Windows High Contrast) drops background colours, so a toast, a progress
 * track and a progress fill that are only a background disappear. This compiles the real
 * `app/globals.css` for the classes these components render and reads the declarations, so
 * a forced-colours class that Tailwind does not compile to a rule inside
 * `@media (forced-colors: active)` fails here (like ui-controls-compiled-css).
 */
let css = "";
let toastClass = "";
let progressTrack: HTMLElement;
let progressFill: HTMLElement;
let cardTrack: HTMLElement;
let cardFill: HTMLElement;

const item: HearingListItem = {
  key: "recording:a1",
  source: "recording",
  id: "a1",
  reference: "PA/a1/2026",
  hearingTypes: [],
  date: "2026-12-01",
  dateLabel: "1 Dec 2026",
  updatedAt: "2026-12-01T10:00:00Z",
  recording: {
    state: "processing",
    progress: 40,
    job: {
      uploadedAt: new Date(Date.now() - 60_000).toISOString(),
      audioDurationSeconds: 3000,
    },
  },
  notes: { words: null, present: false },
  decision: { state: "none", hasDocument: false },
  status: "transcribing",
  open: { kind: "href", href: "/recording/jobs/a1" },
  can: { rename: false, download: false, markIssued: false, delete: true },
};

beforeAll(async () => {
  const file = path.join(process.cwd(), "app/globals.css");
  const compiler = await compile(readFileSync(file, "utf8"), {
    base: path.dirname(file),
    onDependency: () => undefined,
  });
  const candidates = new Set<string>();
  const collect = (root: ParentNode) => {
    for (const element of root.querySelectorAll("[class]")) {
      for (const c of element.getAttribute("class")?.split(/\s+/) ?? []) {
        if (c) candidates.add(c);
      }
    }
  };

  const host = render(<ToastHost />);
  act(() => {
    toast.success("A");
  });
  toastClass = host.container.ownerDocument
    .querySelector("[data-toast]")
    ?.getAttribute("class") as string;
  collect(document.body);
  act(() => toastStore.reset());
  host.unmount();

  const bar = render(<Progress aria-label="Upload" value={40} />);
  progressTrack = bar.container.querySelector(
    "[data-slot=progress]"
  ) as HTMLElement;
  progressFill = bar.container.querySelector(
    "[data-slot=progress-bar]"
  ) as HTMLElement;
  collect(bar.container);

  const card = render(<TranscribingCard item={item} />);
  act(() => undefined);
  cardTrack = card.container.querySelector("[role=progressbar]") as HTMLElement;
  cardFill = cardTrack.firstElementChild as HTMLElement;
  collect(card.container);

  css = compiler.build([...candidates]);
});

/**
 * The text of the rule for `selector`. Tailwind 4 nests the media query inside the rule
 * (`.x { @media (forced-colors: active) { ... } }`), so the rule is returned whole and
 * must contain the media query as well as the declaration.
 */
function forcedRule(selector: string): string {
  const at = css.indexOf(`${selector} {`);
  expect(at, `no rule for ${selector}`).toBeGreaterThanOrEqual(0);
  const rule = css.slice(at, css.indexOf("\n  }", at));
  expect(rule).toContain("@media (forced-colors: active)");
  return rule;
}

describe("compiled CSS for forced colours", () => {
  it("gives the toast a CanvasText edge", () => {
    expect(toastClass).toContain("forced-colors:border");
    expect(forcedRule(".forced-colors\\:border")).toContain("border-style");
    expect(forcedRule(".forced-colors\\:border-\\[CanvasText\\]")).toContain(
      "border-color: CanvasText"
    );
  });

  it("gives the progress track an always-present transparent border that turns CanvasText", () => {
    expect(progressTrack.className).toContain("border-transparent");
    expect(progressTrack.className).toContain(
      "forced-colors:border-[CanvasText]"
    );
    expect(css).toMatch(
      /\.border \{[^}]*border-style: var\(--tw-border-style\)/
    );
    expect(css).toMatch(
      /\.border-transparent \{[^}]*border-color: transparent/
    );
  });

  it("paints the fill with Highlight", () => {
    expect(progressFill.className).toContain("forced-colors:bg-[Highlight]");
    expect(cardFill.className).toContain("forced-colors:bg-[Highlight]");
    expect(forcedRule(".forced-colors\\:bg-\\[Highlight\\]")).toContain(
      "background-color: Highlight"
    );
  });

  it("gives the Today transcribing bar the same track edge", () => {
    expect(cardTrack.className).toContain("border border-transparent");
    expect(cardTrack.className).toContain("forced-colors:border-[CanvasText]");
  });
});
