import { render } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { Table, TableBody, TableCaption } from "@/components/ui/table";
import {
  assertNoUnnamedTables,
  takeUnnamedTableReports,
} from "../unnamed-table-guard";

describe("the unnamed-table guard in tests/setup.ts", () => {
  it("records a table rendered with no caption, aria-label or aria-labelledby, and fails on it", () => {
    render(
      <Table>
        <TableBody />
      </Table>
    );
    expect(() => assertNoUnnamedTables()).toThrow(/without a name/);
    // assertNoUnnamedTables drained the report, so the afterEach in setup passes.
    expect(takeUnnamedTableReports()).toEqual([]);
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
