import { act, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  SortHeader,
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableHead,
  TableHeader,
  TableRow,
  TableRowHeader,
} from "@/components/ui/table";
import { expectAccessibleNames } from "../a11y/structure";
import { takeUnnamedTables } from "../unnamed-table-guard";

function Sample({ caption = "Hearings" }: { caption?: string | null }) {
  return (
    <Table>
      {caption === null ? null : (
        <TableCaption className="sr-only">{caption}</TableCaption>
      )}
      <TableHeader>
        <TableRow>
          <TableHead>Case</TableHead>
          <TableHead>Date</TableHead>
        </TableRow>
      </TableHeader>
      <TableBody>
        <TableRow>
          <TableRowHeader>A1</TableRowHeader>
          <TableCell>1 Jan</TableCell>
        </TableRow>
      </TableBody>
    </Table>
  );
}

/** Makes every element report this width, as a layout engine would. */
function stubWidths(scrollWidth: number, clientWidth: number) {
  const a = vi
    .spyOn(HTMLElement.prototype, "scrollWidth", "get")
    .mockReturnValue(scrollWidth);
  const b = vi
    .spyOn(HTMLElement.prototype, "clientWidth", "get")
    .mockReturnValue(clientWidth);
  return () => {
    a.mockRestore();
    b.mockRestore();
  };
}

let observers: Array<{ cb: () => void; observed: Element[] }> = [];
beforeEach(() => {
  observers = [];
  vi.stubGlobal(
    "ResizeObserver",
    class {
      entry: { cb: () => void; observed: Element[] };
      constructor(cb: () => void) {
        this.entry = { cb, observed: [] };
        observers.push(this.entry);
      }
      observe(el: Element) {
        this.entry.observed.push(el);
      }
      disconnect() {
        /* nothing to measure in jsdom */
      }
      unobserve() {
        /* nothing to measure in jsdom */
      }
    }
  );
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe("Table headers (AC-X9)", () => {
  it("column headers are th scope=col and a row header is th scope=row", () => {
    const { container } = render(<Sample />);
    const heads = [...container.querySelectorAll("thead th")];
    expect(heads.map((h) => h.getAttribute("scope"))).toEqual(["col", "col"]);
    expect(container.querySelector("tbody th")?.getAttribute("scope")).toBe(
      "row"
    );
    expect(screen.getByRole("rowheader", { name: "A1" })).toBeTruthy();
    expect(screen.getAllByRole("columnheader")).toHaveLength(2);
  });

  it("a caller can still set another scope", () => {
    const { container } = render(
      <table>
        <caption>t</caption>
        <thead>
          <tr>
            <TableHead scope="colgroup">Group</TableHead>
          </tr>
        </thead>
      </table>
    );
    expect(container.querySelector("th")?.getAttribute("scope")).toBe(
      "colgroup"
    );
  });

  it("the redesign header is 12 px / 600 with 13 and 16 px cells, through properties", () => {
    const { container } = render(<Sample />);
    const th = container.querySelector("th") as HTMLElement;
    expect(th.className).toContain("[.bn_&]:[--th-fs:12px]");
    expect(th.className).toContain("[.bn_&]:[--th-fw:600]");
    expect(th.className).toContain("[.bn_&]:[--th-p:10px_16px]");
    const td = container.querySelector("td") as HTMLElement;
    expect(td.className).toContain("[.bn_&]:[--cell-p:13px_16px]");
    // a caller's own padding replaces the property class (tailwind-merge)
    render(<TableCell className="p-2">x</TableCell>);
  });
});

describe("Table needs a name (dev-time check)", () => {
  it("logs once when a table has no caption, aria-label or aria-labelledby", () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    render(<Sample caption={null} />);
    expect(spy).toHaveBeenCalledTimes(1);
    expect(String(spy.mock.calls[0][0])).toContain("TableCaption");
    // On purpose, so not for the setup guard to fail.
    expect(takeUnnamedTables()).toBe(1);
  });

  it("a caption, an aria-label or an aria-labelledby is enough", () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    render(<Sample />);
    render(
      <Table aria-label="By label">
        <TableBody />
      </Table>
    );
    render(
      <>
        <h2 id="h">By heading</h2>
        <Table aria-labelledby="h">
          <TableBody />
        </Table>
      </>
    );
    expect(spy).not.toHaveBeenCalled();
  });
});

describe("TableWrap (AC-X10, WCAG 2.1.1)", () => {
  it("is a plain wrapper when nothing overflows", () => {
    const { container } = render(<Sample />);
    const wrap = container.querySelector("[data-slot=table-wrap]");
    expect(wrap?.hasAttribute("tabindex")).toBe(false);
    expect(wrap?.hasAttribute("role")).toBe(false);
    expect(wrap?.hasAttribute("aria-label")).toBe(false);
  });

  it("becomes a focusable labelled region when it scrolls sideways", () => {
    const restore = stubWidths(900, 320);
    const { container } = render(<Sample />);
    const wrap = container.querySelector(
      "[data-slot=table-wrap]"
    ) as HTMLElement;
    expect(wrap.getAttribute("tabindex")).toBe("0");
    expect(wrap.getAttribute("role")).toBe("region");
    expect(wrap.getAttribute("aria-label")).toBe("Hearings (scrolls sideways)");
    expect(
      screen.getByRole("region", { name: "Hearings (scrolls sideways)" })
    ).toBe(wrap);
    restore();
  });

  it("one pixel of rounding is not an overflow", () => {
    const restore = stubWidths(321, 320);
    const { container } = render(<Sample />);
    expect(
      container.querySelector("[data-slot=table-wrap]")?.hasAttribute("role")
    ).toBe(false);
    restore();
  });

  it("falls back to the table's aria-label, then to 'Table'", () => {
    const restore = stubWidths(900, 320);
    const { container } = render(
      <>
        <Table aria-label="By label">
          <TableBody />
        </Table>
        <Table aria-label="  ">
          <TableBody />
        </Table>
      </>
    );
    // The blank aria-label is a table with no name on purpose: the setup guard
    // would fail the test for it, so take it out.
    expect(takeUnnamedTables()).toBe(1);
    const labels = [
      ...container.querySelectorAll("[data-slot=table-wrap]"),
    ].map((w) => w.getAttribute("aria-label"));
    expect(labels).toEqual([
      "By label (scrolls sideways)",
      "Table (scrolls sideways)",
    ]);
    restore();
  });

  it("is checked again when it is resized, and the region goes away", () => {
    let restore = stubWidths(900, 320);
    const { container } = render(<Sample />);
    const wrap = container.querySelector(
      "[data-slot=table-wrap]"
    ) as HTMLElement;
    expect(wrap.getAttribute("role")).toBe("region");
    // it observes the wrapper and the table
    expect(observers.length).toBeGreaterThan(0);
    expect(observers[0].observed).toContain(wrap);
    expect(observers[0].observed).toContain(container.querySelector("table"));

    restore();
    restore = stubWidths(300, 320);
    act(() => observers[0].cb());
    expect(wrap.hasAttribute("role")).toBe(false);
    expect(wrap.hasAttribute("tabindex")).toBe(false);

    restore();
    restore = stubWidths(900, 320);
    act(() => observers[0].cb());
    expect(wrap.getAttribute("role")).toBe("region");
    restore();
  });

  it("a scrolling region is reachable with Tab", async () => {
    const restore = stubWidths(900, 320);
    const { container } = render(<Sample />);
    await userEvent.tab();
    expect(document.activeElement).toBe(
      container.querySelector("[data-slot=table-wrap]")
    );
    restore();
  });

  it("keeps working where ResizeObserver does not exist", () => {
    vi.unstubAllGlobals();
    vi.stubGlobal("ResizeObserver", undefined);
    const restore = stubWidths(900, 320);
    const { container } = render(<Sample />);
    expect(
      container.querySelector("[data-slot=table-wrap]")?.getAttribute("role")
    ).toBe("region");
    restore();
  });
});

describe("SortHeader (P:693-694)", () => {
  function Sortable({ onSort }: { onSort?: () => void }) {
    return (
      <table>
        <caption>t</caption>
        <thead>
          <tr>
            <SortHeader direction="asc" onSort={onSort ?? (() => undefined)}>
              Date
            </SortHeader>
            <SortHeader direction="desc" onSort={() => undefined}>
              Case
            </SortHeader>
            <SortHeader onSort={() => undefined}>Judge</SortHeader>
            <TableHead>Status</TableHead>
          </tr>
        </thead>
      </table>
    );
  }

  it("aria-sort is on the th, and none on a sortable column that is not the sort", () => {
    const { container } = render(<Sortable />);
    const ths = [...container.querySelectorAll("th")];
    expect(ths.map((t) => t.getAttribute("aria-sort"))).toEqual([
      "ascending",
      "descending",
      "none",
      null,
    ]);
    expect(ths.map((t) => t.getAttribute("scope"))).toEqual([
      "col",
      "col",
      "col",
      "col",
    ]);
  });

  it("the button is inside the th, named by the label alone, with a visible arrow", () => {
    const { container } = render(<Sortable />);
    const th = container.querySelector("th") as HTMLElement;
    const button = th.querySelector("button") as HTMLButtonElement;
    expect(button).not.toBeNull();
    expect(screen.getByRole("button", { name: "Date" })).toBe(button);
    const arrow = button.querySelector("svg");
    expect(arrow?.getAttribute("aria-hidden")).toBe("true");
    // the arrow is not colour: each state has its own shape
    const shapes = [...container.querySelectorAll("th button svg")].map(
      (s) => s.getAttribute("class")?.match(/lucide-[a-z-]+/)?.[0]
    );
    expect(new Set(shapes).size).toBe(3);
    expectAccessibleNames(container);
  });

  it("activating the button, by click or key, calls onSort", async () => {
    const onSort = vi.fn();
    const user = userEvent.setup();
    render(<Sortable onSort={onSort} />);
    await user.click(screen.getByRole("button", { name: "Date" }));
    await user.tab({ shift: true });
    screen.getByRole("button", { name: "Date" }).focus();
    await user.keyboard("{Enter}");
    await user.keyboard(" ");
    expect(onSort).toHaveBeenCalledTimes(3);
  });
});
