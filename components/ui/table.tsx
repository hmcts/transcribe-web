/* eslint-disable react/jsx-props-no-spreading */
/* eslint-disable react/prop-types */

"use client";

import { ArrowDown, ArrowUp, ArrowUpDown } from "lucide-react";
import * as React from "react";
import { FOCUS_RING } from "@/components/ui/focus";
import { cn } from "@/lib/utils";

/**
 * The table kit (DIAAT-550a, AC-X9, AC-X10; P:258-266, 693-694, 1802-1803).
 *
 * - Header cells are `th scope="col"`; a row's own header is `TableRowHeader`
 *   (`th scope="row"`).
 * - `Table` needs a name: a `TableCaption` (visually hidden is fine, `className="sr-only"`),
 *   `aria-label` or `aria-labelledby`. Where tests run, a table without one logs once.
 * - `TableWrap` (used by `Table`) makes a table that scrolls sideways reachable by keyboard
 *   (WCAG 2.1.1): it becomes a focusable, labelled region only while it overflows.
 * - `SortHeader` is the sortable column header: a button in the `th`, `aria-sort` on the
 *   `th`, a visible arrow, the label first in the accessible name.
 *
 * Sizes are custom properties set on each cell, so the redesign's 12 px header, 13 px by
 * 16 px cell padding and 1 px row borders apply under `.bn` only, and a caller's own
 * `p-2` or `h-8` still replaces the class that reads the property (BD-shell-6-1).
 */

const SCROLL_SUFFIX = " (scrolls sideways)";

/** The name a scrolling region gets: the caption, else the table's own label, else "Table". */
function tableName(wrap: HTMLElement): string {
  const table = wrap.querySelector("table");
  const caption = table?.querySelector("caption")?.textContent?.trim();
  if (caption) return caption;
  const label = table?.getAttribute("aria-label")?.trim();
  if (label) return label;
  const labelledby = table?.getAttribute("aria-labelledby");
  if (labelledby) {
    const text = labelledby
      .split(/\s+/)
      .map((id) => document.getElementById(id)?.textContent?.trim() ?? "")
      .filter(Boolean)
      .join(" ");
    if (text) return text;
  }
  return "Table";
}

interface TableWrapProps extends React.HTMLAttributes<HTMLDivElement> {
  /** Names the region when the table has no caption or label of its own. */
  label?: string;
}

/**
 * Wraps a table. While `scrollWidth > clientWidth + 1` it is `tabIndex=0`,
 * `role="region"` and `aria-label="<caption> (scrolls sideways)"` (P:1803), checked after
 * every render and whenever the wrapper or the table is resized.
 */
const TableWrap = React.forwardRef<HTMLDivElement, TableWrapProps>(
  ({ className, label, children, ...props }, forwardedRef) => {
    const inner = React.useRef<HTMLDivElement | null>(null);
    const [scrolls, setScrolls] = React.useState<string | null>(null);

    const setRef = React.useCallback(
      (node: HTMLDivElement | null) => {
        inner.current = node;
        if (typeof forwardedRef === "function") forwardedRef(node);
        else if (forwardedRef) forwardedRef.current = node;
      },
      [forwardedRef]
    );

    const measure = React.useCallback(() => {
      const el = inner.current;
      if (!el) return;
      const overflows = el.scrollWidth > el.clientWidth + 1;
      setScrolls(
        overflows ? `${label ?? tableName(el)}${SCROLL_SUFFIX}` : null
      );
    }, [label]);

    // After every render: a row added, a column shown or a caption changed.
    React.useEffect(() => {
      measure();
    });

    React.useEffect(() => {
      const el = inner.current;
      if (!el || typeof ResizeObserver === "undefined") return;
      const observer = new ResizeObserver(measure);
      observer.observe(el);
      const table = el.querySelector("table");
      if (table) observer.observe(table);
      return () => observer.disconnect();
    }, [measure]);

    return (
      <div
        ref={setRef}
        data-slot="table-wrap"
        className={cn(
          "relative w-full overflow-auto",
          scrolls ? FOCUS_RING : undefined,
          className
        )}
        {...(scrolls
          ? { tabIndex: 0, role: "region", "aria-label": scrolls }
          : {})}
        {...props}
      >
        {children}
      </div>
    );
  }
);
TableWrap.displayName = "TableWrap";

/** The dev-time check: a table has a caption, an `aria-label` or an `aria-labelledby`. */
function hasTableName(table: HTMLTableElement): boolean {
  return Boolean(
    table.querySelector(":scope > caption") ||
      table.getAttribute("aria-label")?.trim() ||
      table.getAttribute("aria-labelledby")?.trim()
  );
}

const Table = React.forwardRef<
  HTMLTableElement,
  React.HTMLAttributes<HTMLTableElement>
>(({ className, ...props }, forwardedRef) => {
  const inner = React.useRef<HTMLTableElement | null>(null);
  const setRef = React.useCallback(
    (node: HTMLTableElement | null) => {
      inner.current = node;
      if (typeof forwardedRef === "function") forwardedRef(node);
      else if (forwardedRef) forwardedRef.current = node;
    },
    [forwardedRef]
  );
  // Tests and `next dev` only (the Button's AC-X6 check does the same): once per table, after it mounts.
  React.useEffect(() => {
    if (
      (process.env.NODE_ENV === "test" ||
        process.env.NODE_ENV === "development") &&
      inner.current &&
      !hasTableName(inner.current)
    ) {
      console.error(
        'Table: add a <TableCaption> (className="sr-only" is fine), aria-label or aria-labelledby (AC-X9, AC-X10).'
      );
    }
  }, []);
  return (
    <TableWrap>
      <table
        ref={setRef}
        className={cn("w-full caption-bottom text-sm", className)}
        {...props}
      />
    </TableWrap>
  );
});
Table.displayName = "Table";

const TableHeader = React.forwardRef<
  HTMLTableSectionElement,
  React.HTMLAttributes<HTMLTableSectionElement>
>(({ className, ...props }, ref) => (
  <thead ref={ref} className={cn("[&_tr]:border-b", className)} {...props} />
));
TableHeader.displayName = "TableHeader";

const TableBody = React.forwardRef<
  HTMLTableSectionElement,
  React.HTMLAttributes<HTMLTableSectionElement>
>(({ className, ...props }, ref) => (
  <tbody
    ref={ref}
    className={cn("[&_tr:last-child]:border-0", className)}
    {...props}
  />
));
TableBody.displayName = "TableBody";

const TableFooter = React.forwardRef<
  HTMLTableSectionElement,
  React.HTMLAttributes<HTMLTableSectionElement>
>(({ className, ...props }, ref) => (
  <tfoot
    ref={ref}
    className={cn(
      "border-t bg-muted/50 font-medium [&>tr]:last:border-b-0",
      className
    )}
    {...props}
  />
));
TableFooter.displayName = "TableFooter";

const TableRow = React.forwardRef<
  HTMLTableRowElement,
  React.HTMLAttributes<HTMLTableRowElement>
>(({ className, ...props }, ref) => (
  <tr
    ref={ref}
    className={cn(
      "border-b transition-colors hover:bg-muted/50 data-[state=selected]:bg-muted",
      className
    )}
    {...props}
  />
));
TableRow.displayName = "TableRow";

/** Redesign header: 12 px / 600, text-3, 10 px by 16 px (P:259). */
const HEAD_CLASS = [
  "h-[var(--th-h)] p-[var(--th-p)] text-left align-middle",
  "text-[length:var(--th-fs)] font-[weight:var(--th-fw)]",
  "[--th-h:3rem] [--th-p:0_1rem] [--th-fs:inherit] [--th-fw:500]",
  "[.bn_&]:[--th-h:auto] [.bn_&]:[--th-p:10px_16px] [.bn_&]:[--th-fs:12px] [.bn_&]:[--th-fw:600]",
  "[.bn_&]:whitespace-nowrap",
  "text-muted-foreground [.bn_&]:text-[color:var(--bn-text-3)]",
  "[&:has([role=checkbox])]:pr-0",
].join(" ");

/** A column header: `scope="col"` unless the caller says otherwise. */
const TableHead = React.forwardRef<
  HTMLTableCellElement,
  React.ThHTMLAttributes<HTMLTableCellElement>
>(({ className, scope = "col", ...props }, ref) => (
  <th
    ref={ref}
    scope={scope}
    className={cn(HEAD_CLASS, className)}
    {...props}
  />
));
TableHead.displayName = "TableHead";

/** A row's own header cell (`th scope="row"`): the name a screen reader reads for the row. */
const TableRowHeader = React.forwardRef<
  HTMLTableCellElement,
  React.ThHTMLAttributes<HTMLTableCellElement>
>(({ className, scope = "row", ...props }, ref) => (
  <th
    ref={ref}
    scope={scope}
    className={cn(
      "p-[var(--cell-p)] text-left align-middle [--cell-p:1rem] [.bn_&]:[--cell-p:13px_16px] font-medium [&:has([role=checkbox])]:pr-0",
      className
    )}
    {...props}
  />
));
TableRowHeader.displayName = "TableRowHeader";

const TableCell = React.forwardRef<
  HTMLTableCellElement,
  React.TdHTMLAttributes<HTMLTableCellElement>
>(({ className, ...props }, ref) => (
  <td
    ref={ref}
    className={cn(
      "p-[var(--cell-p)] align-middle [--cell-p:1rem] [.bn_&]:[--cell-p:13px_16px] [&:has([role=checkbox])]:pr-0",
      className
    )}
    {...props}
  />
));
TableCell.displayName = "TableCell";

const TableCaption = React.forwardRef<
  HTMLTableCaptionElement,
  React.HTMLAttributes<HTMLTableCaptionElement>
>(({ className, ...props }, ref) => (
  <caption
    ref={ref}
    className={cn("mt-4 text-sm text-muted-foreground", className)}
    {...props}
  />
));
TableCaption.displayName = "TableCaption";

export type SortDirection = "asc" | "desc" | null;

const ARIA_SORT = {
  asc: "ascending",
  desc: "descending",
} as const;

interface SortHeaderProps
  extends Omit<React.ThHTMLAttributes<HTMLTableCellElement>, "onClick"> {
  /** The direction this column is sorted in, or `null` when the table is sorted by another. */
  direction?: SortDirection;
  /** Called when the button is activated; the caller works out the next direction. */
  onSort: () => void;
}

/**
 * A sortable column header (P:693-694). The `th` carries `aria-sort` (`none` when the
 * column is sortable and not the current sort); the button inside it is named by the label
 * alone, the arrow is `aria-hidden`. The arrow is visible, so the direction is not colour.
 */
const SortHeader = React.forwardRef<HTMLTableCellElement, SortHeaderProps>(
  ({ direction = null, onSort, className, children, ...props }, ref) => {
    const Arrow =
      direction === "asc"
        ? ArrowUp
        : direction === "desc"
          ? ArrowDown
          : ArrowUpDown;
    return (
      <TableHead
        ref={ref}
        aria-sort={direction ? ARIA_SORT[direction] : "none"}
        className={className}
        {...props}
      >
        <button
          type="button"
          onClick={onSort}
          className={cn(
            "inline-flex min-h-6 items-center gap-1 rounded-sm bg-transparent p-0 font-[inherit] text-[length:inherit] text-muted-foreground hover:text-foreground hover:underline [.bn_&]:text-[color:var(--bn-text-2)] [.bn_&]:hover:text-[color:var(--bn-text)]",
            FOCUS_RING
          )}
        >
          {children}
          <Arrow
            aria-hidden="true"
            className={cn("size-3.5 shrink-0", !direction && "opacity-60")}
          />
        </button>
      </TableHead>
    );
  }
);
SortHeader.displayName = "SortHeader";

export {
  SortHeader,
  Table,
  TableBody,
  TableCaption,
  TableCell,
  TableFooter,
  TableHead,
  TableHeader,
  TableRow,
  TableRowHeader,
  TableWrap,
};
