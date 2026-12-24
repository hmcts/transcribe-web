import { render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import {
  contrastRatio,
  hslTripletToHex,
  parseRules,
  readGlobalsCss,
} from "./token-css";

// Gate phase-2b B8: the sentence on the resume card ("{reference} - decision draft, {n} things to
// finish - saved {when}") sits on bg-primary/10. In light mode the muted grey on that tint is
// 4.05:1, under the 4.5:1 AC-X11 asks of text. The figures are read from app/globals.css and the
// text colour from the rendered card, so a changed class or token that breaks the pair fails here.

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
vi.mock("@/providers/access", () => ({
  useAccess: () => ({ can: () => false }),
}));
vi.mock("@/providers/runtime-flags", () => ({
  useDictationEnabled: () => false,
}));
vi.mock("@/lib/live-draft-api", () => ({ getLiveDraft: vi.fn() }));

import { ResumeCard } from "@/components/hearings/today/resume-card";
import type { HearingListItem } from "@/lib/hearings/types";

function tokens(selector: ":root" | ".dark"): Record<string, string> {
  const out: Record<string, string> = {};
  for (const rule of parseRules(readGlobalsCss())) {
    if (rule.selectors.includes(selector))
      Object.assign(out, rule.declarations);
  }
  return out;
}

type Rgb = [number, number, number];
const toRgb = (hex: string): Rgb => {
  const n = Number.parseInt(hex.slice(1), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};
const toHex = (rgb: Rgb) =>
  `#${rgb.map((v) => Math.round(v).toString(16).padStart(2, "0")).join("")}`;
/** `fg` at `alpha` over `bg`. */
const over = (fg: string, alpha: number, bg: string): string => {
  const [f, b] = [toRgb(fg), toRgb(bg)];
  return toHex(f.map((v, i) => v * alpha + b[i] * (1 - alpha)) as Rgb);
};

function detailClass(): { token: string; alpha: number } {
  const draft: HearingListItem = {
    key: "recording:a",
    source: "recording",
    id: "a",
    reference: "PA/00001/2026",
    hearingTypes: [],
    date: "2026-12-01",
    dateLabel: "1 Dec 2026",
    updatedAt: new Date().toISOString(),
    recording: { state: "ready", reviewCount: 0 },
    notes: { words: 0, present: false },
    decision: {
      state: "draft",
      missing: 3,
      hasDocument: false,
      source: "decision",
    },
    status: "drafting",
    open: { kind: "href", href: "/hearing/a" },
    can: { rename: false, download: false, markIssued: false, delete: true },
  };
  render(
    <ResumeCard
      decisionDraft={draft}
      decisionHref={() => "/hearing/a/decision"}
    />
  );
  const detail = screen.getByText(/decision draft, 3 things to finish/);
  const match = /(?:^|\s)text-((?:muted-)?foreground)(?:\/(\d+))?(?=\s|$)/.exec(
    detail.className
  );
  if (!match) throw new Error(`no text colour on "${detail.className}"`);
  return { token: match[1], alpha: match[2] ? Number(match[2]) / 100 : 1 };
}

describe("the resume card's sentence", () => {
  const { token, alpha } = detailClass();

  it.each([
    ["light", ":root"],
    ["dark", ".dark"],
  ] as const)("is 4.5:1 or more on the tinted card, %s", (_theme, selector) => {
    const set = { ...tokens(":root"), ...tokens(selector) };
    const hex = (name: string) => hslTripletToHex(set[`--${name}`]);
    const surface = over(hex("primary"), 0.1, hex("background"));
    const text = over(hex(token), alpha, surface);
    const ratio = contrastRatio(text, surface);
    expect(
      ratio,
      `${token}/${alpha * 100} on primary/10 is ${ratio.toFixed(2)}:1`
    ).toBeGreaterThanOrEqual(4.5);
  });
});
