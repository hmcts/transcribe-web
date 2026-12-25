import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { render, screen } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ChromeFrame } from "@/components/shell/chrome-frame";

// DIAAT-550b: the frame around the header and the one main; --chrome-top on :root only.

let redesign = false;
let mockPathname = "/";
vi.mock("next/navigation", () => ({ usePathname: () => mockPathname }));
vi.mock("@/providers/runtime-flags", () => ({
  useRedesignFlag: () => redesign,
}));
vi.mock("next/link", () => ({
  default: ({ href, children }: React.ComponentProps<"a">) => (
    <a href={href}>{children}</a>
  ),
}));
vi.mock("@/components/layout/header", () => ({
  default: () => (
    <header data-testid="legacy-header">
      <a href="/">Legacy</a>
    </header>
  ),
}));

beforeEach(() => {
  redesign = false;
  mockPathname = "/";
});

const NEW_HEADER = (
  <header data-testid="new-header">
    <a href="/">New</a>
  </header>
);

describe("ChromeFrame", () => {
  it("flag off: today's structure, the fixed header and a main that starts below it", () => {
    render(
      <ChromeFrame>
        <h1>Page</h1>
      </ChromeFrame>
    );
    const main = screen.getByRole("main");
    expect(main.id).toBe("main-content");
    expect(main.getAttribute("tabindex")).toBe("-1");
    expect(main.className).toContain(
      "mt-[calc(var(--chrome-top)_-_var(--banner-h,0px))]"
    );
    expect(screen.getByTestId("legacy-header")).toBeTruthy();
    expect(screen.getByRole("heading", { level: 1 }).closest("main")).toBe(
      main
    );
  });

  it("the header comes before the main", () => {
    render(
      <ChromeFrame>
        <h1>Page</h1>
      </ChromeFrame>
    );
    const header = screen.getByTestId("legacy-header");
    expect(
      header.compareDocumentPosition(screen.getByRole("main")) &
        Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
  });

  it("flag on with no new header yet: unchanged (the legacy header is fixed, so the margin stays)", () => {
    redesign = true;
    render(
      <ChromeFrame>
        <h1>Page</h1>
      </ChromeFrame>
    );
    expect(screen.getByTestId("legacy-header")).toBeTruthy();
    expect(screen.getByRole("main").className).toContain(
      "mt-[calc(var(--chrome-top)_-_var(--banner-h,0px))]"
    );
  });

  it("flag on with the new header: it is in the flow and the main has no top margin", () => {
    redesign = true;
    render(
      <ChromeFrame newHeader={NEW_HEADER}>
        <h1>Page</h1>
      </ChromeFrame>
    );
    expect(screen.getByTestId("new-header")).toBeTruthy();
    expect(screen.queryByTestId("legacy-header")).toBeNull();
    expect(screen.getByRole("main").className).not.toContain("chrome-top");
  });

  it("/coming-soon has no header, so its main has no top margin either way", () => {
    mockPathname = "/coming-soon";
    for (const on of [false, true]) {
      redesign = on;
      const { unmount } = render(
        <ChromeFrame newHeader={NEW_HEADER}>
          <h1>Page</h1>
        </ChromeFrame>
      );
      expect(screen.getByRole("main").className).not.toContain("chrome-top");
      unmount();
    }
  });

  it("flag off renders no footer, as today", () => {
    render(
      <ChromeFrame>
        <h1>Page</h1>
      </ChromeFrame>
    );
    expect(screen.queryByRole("contentinfo")).toBeNull();
  });

  it("flag on: the support footer follows the main, outside it", () => {
    redesign = true;
    render(
      <ChromeFrame newHeader={NEW_HEADER}>
        <h1>Page</h1>
      </ChromeFrame>
    );
    const footer = screen.getByRole("contentinfo", { name: "Support links" });
    const main = screen.getByRole("main");
    expect(main.contains(footer)).toBe(false);
    expect(
      main.compareDocumentPosition(footer) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
    expect(
      screen.getByRole("link", { name: "Help" }).getAttribute("href")
    ).toBe("/help");
  });

  it("flag off ignores a new header", () => {
    render(
      <ChromeFrame newHeader={NEW_HEADER}>
        <h1>Page</h1>
      </ChromeFrame>
    );
    expect(screen.queryByTestId("new-header")).toBeNull();
    expect(screen.getByTestId("legacy-header")).toBeTruthy();
  });
});

describe("--chrome-top", () => {
  const ROOT = path.resolve(__dirname, "../..");
  const css = readFileSync(path.join(ROOT, "app/globals.css"), "utf8");
  const root = css.slice(css.indexOf(":root"), css.indexOf(".dark"));

  it("is defined on :root from the banner and the header, with --header-h at 3.5rem", () => {
    expect(root).toMatch(/--header-h:\s*3\.5rem;/);
    expect(root).toMatch(
      /--chrome-top:\s*calc\(var\(--banner-h,\s*0px\)\s*\+\s*var\(--header-h\)\);/
    );
  });

  it("is set nowhere else in source except by the feedback recording bar on <html>", () => {
    const hits: string[] = [];
    const walk = (dir: string) => {
      for (const entry of readdirSync(dir)) {
        const full = path.join(dir, entry);
        if (statSync(full).isDirectory()) walk(full);
        else if (/\.(tsx|ts|css)$/.test(entry)) {
          const text = readFileSync(full, "utf8");
          if (
            /(^|[\s;{"'])--chrome-top\s*:/m.test(text) ||
            /setProperty\(\s*["']--chrome-top/.test(text)
          ) {
            hits.push(path.relative(ROOT, full));
          }
        }
      }
    };
    for (const dir of ["app", "components", "providers"]) {
      walk(path.join(ROOT, dir));
    }
    expect(hits.sort()).toEqual([
      "app/globals.css",
      "components/feedback/recording-bar.tsx",
    ]);
  });
});
