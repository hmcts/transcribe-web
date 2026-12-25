import { render } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";
import { Table, TableBody, TableCaption } from "@/components/ui/table";
import {
  assertNoUnnamedTables,
  takeUnnamedTables,
} from "../unnamed-table-guard";

describe("the unnamed-table guard in tests/setup.ts", () => {
  it("records a table rendered with no caption, aria-label or aria-labelledby, and fails on it", () => {
    render(
      <Table>
        <TableBody />
      </Table>
    );
    expect(() => assertNoUnnamedTables()).toThrow(/without a name/);
    // assertNoUnnamedTables forgot it, so the afterEach in setup passes.
    expect(takeUnnamedTables()).toBe(0);
  });

  it("still records it when the test replaces console.error, and after the table has gone", () => {
    const spy = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { unmount } = render(
      <Table>
        <TableBody />
      </Table>
    );
    unmount();
    spy.mockRestore();
    expect(() => assertNoUnnamedTables()).toThrow(/1 table\(s\)/);
  });

  it("stays quiet for a caption, an aria-label and an aria-labelledby", () => {
    render(
      <>
        <h2 id="t-heading">Heading</h2>
        <Table>
          <TableCaption className="sr-only">By caption</TableCaption>
          <TableBody />
        </Table>
        <Table aria-label="By label">
          <TableBody />
        </Table>
        <Table aria-labelledby="t-heading">
          <TableBody />
        </Table>
      </>
    );
    expect(() => assertNoUnnamedTables()).not.toThrow();
  });
});
