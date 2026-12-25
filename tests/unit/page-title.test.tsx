import { readFileSync } from "node:fs";
import path from "node:path";
import { render } from "@testing-library/react";
import { useEffect, useRef } from "react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { PageTitle } from "@/components/shell/page-title";
import { usePageTitle } from "@/hooks/use-page-title";
import { PRODUCT_NAME, pageTitle } from "@/lib/product";

// DIAAT-550b, DIAAT-553 (WCAG 2.4.2, 2.4.6): every page has a title of the form
// "<page> – BenchNotes", with "Error: " in front while it shows an error summary.

const DASH = "–";

beforeEach(() => {
  document.title = PRODUCT_NAME;
});

describe("PRODUCT_NAME", () => {
  it("is BenchNotes, one word (D19)", () => {
    expect(PRODUCT_NAME).toBe("BenchNotes");
  });
});

describe("pageTitle", () => {
  it('is "<page> – BenchNotes", with an en dash', () => {
    expect(pageTitle("Decisions")).toBe(`Decisions ${DASH} BenchNotes`);
    expect(pageTitle("Decisions")).not.toContain(" - ");
  });
  it('starts "Error: " while the page has an error', () => {
    expect(pageTitle("Your details", true)).toBe(
      `Error: Your details ${DASH} BenchNotes`
    );
  });
});

describe("usePageTitle", () => {
  function Page({ error }: { error?: boolean }) {
    usePageTitle("Admin", { error });
    return <h1>Admin</h1>;
  }

  it("sets the tab title", () => {
    render(<Page />);
    expect(document.title).toBe(`Admin ${DASH} BenchNotes`);
  });

  it("adds and removes the Error prefix as the error comes and goes", () => {
    const { rerender } = render(<Page />);
    rerender(<Page error />);
    expect(document.title).toBe(`Error: Admin ${DASH} BenchNotes`);
    rerender(<Page error={false} />);
    expect(document.title).toBe(`Admin ${DASH} BenchNotes`);
  });

  it("puts the title it replaced back when the page is left", () => {
    document.title = "Home – BenchNotes";
    const { unmount } = render(<Page />);
    unmount();
    expect(document.title).toBe("Home – BenchNotes");
  });

  it("leaves a title that something else has set since", () => {
    const { unmount } = render(<Page />);
    document.title = `Hearings ${DASH} BenchNotes`;
    unmount();
    expect(document.title).toBe(`Hearings ${DASH} BenchNotes`);
  });

  it("follows a change of page name", () => {
    function Named({ name }: { name: string }) {
      usePageTitle(name);
      return null;
    }
    const { rerender } = render(<Named name="Transcript" />);
    rerender(<Named name="Hearings" />);
    expect(document.title).toBe(`Hearings ${DASH} BenchNotes`);
  });

  // The record page's NOT RECORDING alarm saves the title when it first runs, replaces it
  // while the alarm is on and puts it back. The hook is called first, so the alarm saves
  // (and restores) the page's own title.
  it("coexists with the NOT RECORDING title alarm on /record", () => {
    function Record({ alarm }: { alarm: boolean }) {
      usePageTitle("Record a decision");
      const original = useRef<string | null>(null);
      // The same shape as app/record/page.tsx.
      useEffect(() => {
        if (original.current === null) original.current = document.title;
        const saved = original.current;
        document.title = alarm ? "⚠ NOT RECORDING — check now" : saved;
        return () => {
          document.title = saved;
        };
      }, [alarm]);
      return null;
    }
    const { rerender } = render(<Record alarm={false} />);
    expect(document.title).toBe(`Record a decision ${DASH} BenchNotes`);
    rerender(<Record alarm />);
    expect(document.title).toBe("⚠ NOT RECORDING — check now");
    rerender(<Record alarm={false} />);
    expect(document.title).toBe(`Record a decision ${DASH} BenchNotes`);
  });
});

describe("<PageTitle />", () => {
  it("renders nothing and sets the title", () => {
    const { container } = render(<PageTitle title="Transcript" />);
    expect(container.innerHTML).toBe("");
    expect(document.title).toBe(`Transcript ${DASH} BenchNotes`);
  });
  it("takes error", () => {
    render(<PageTitle title="Transcript" error />);
    expect(document.title).toBe(`Error: Transcript ${DASH} BenchNotes`);
  });
});

describe("the title object in the root layout", () => {
  it('has the default "BenchNotes" and the template "%s – BenchNotes"', async () => {
    vi.doMock("next/font/google", () => ({
      Inter: () => ({ className: "inter" }),
    }));
    const { metadata } = await import("@/app/layout");
    expect(metadata.title).toEqual({
      default: "BenchNotes",
      template: `%s ${DASH} BenchNotes`,
    });
    vi.doUnmock("next/font/google");
    // Importing the root layout pulls in the whole provider tree, which takes over 10 s on a loaded machine.
  }, 30_000);
});

describe("the home page title", () => {
  // The root layout's template does not reach a page in the layout's own segment, so the page
  // gives the whole title (found in a browser check: it showed a bare "Home").
  it('is the absolute "Home – BenchNotes"', async () => {
    vi.doMock("@/components/main-component", () => ({ default: () => null }));
    const { metadata } = await import("@/app/page");
    expect(metadata.title).toEqual({ absolute: `Home ${DASH} BenchNotes` });
    vi.doUnmock("@/components/main-component");
  });
});

// The pages with no other owner (shell-kit spec, item 6). Server pages export metadata and
// client pages call usePageTitle; read from source so a page cannot lose its title unseen.
const ROOT = path.resolve(__dirname, "../..");
const read = (file: string) => readFileSync(path.join(ROOT, file), "utf8");

describe("page titles on the pages this unit owns", () => {
  const CLIENT: Array<[string, string]> = [
    ["app/decisions/page.tsx", "Decisions"],
    // The page is `DictationWorkspace layout="legacy"`; the title is set in that component.
    [
      "components/workspace/dictation/dictation-workspace.tsx",
      "Record a decision",
    ],
    ["app/upload/page.tsx", "Upload a recording"],
    ["app/admin/page.tsx", "Admin"],
    ["app/coming-soon/page.tsx", "Coming soon"],
  ];
  const SERVER: Array<[string, string]> = [
    ["app/recording/layout.tsx", "Hearing recordings"],
    ["app/recording/jobs/[jobId]/page.tsx", "Transcript"],
  ];

  it.each(CLIENT)("%s calls usePageTitle(%j)", (file, title) => {
    expect(read(file)).toContain(`usePageTitle("${title}")`);
  });

  it.each(SERVER)("%s exports metadata with the title %j", (file, title) => {
    expect(read(file)).toMatch(
      new RegExp(`metadata[^=]*=\\s*\\{[^}]*title:\\s*"${title}"`)
    );
  });

  it("calls the hook in /record before the NOT RECORDING alarm's effect", () => {
    const source = read(
      "components/workspace/dictation/dictation-workspace.tsx"
    );
    const hook = source.indexOf('usePageTitle("Record a decision")');
    const alarm = source.indexOf("originalTitleRef");
    expect(hook).toBeGreaterThan(-1);
    expect(hook).toBeLessThan(alarm);
    // The alarm is as it was.
    expect(source).toContain("NOT RECORDING");
  });

  it("keeps /record as the legacy layout of the dictation workspace", () => {
    expect(read("app/record/page.tsx")).toContain(
      '<DictationWorkspace layout="legacy" />'
    );
  });
});
