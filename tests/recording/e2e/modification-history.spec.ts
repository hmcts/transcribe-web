import { expect, test } from "../../e2e/support/preview-user";
import { openRecording } from "../../e2e/support/recordings";

test.describe("Modification history table", () => {
  test("lists every modification action across the transcript in one table", async ({
    page,
  }) => {
    await openRecording(page, "modification-history");

    // A new transcript has no modifications: make one.
    const toggle = page.getByRole("button", { name: /modification history/i });
    await expect(toggle).toContainText("(0)");
    await page
      .getByRole("button", { name: /accept as correct/i })
      .first()
      .click();
    await expect(page.getByText(/^Accepted$/).first()).toBeVisible();

    // The modification-history section is collapsed by default; its toggle
    // shows a non-zero count for a job that has modifications.
    await expect(toggle).toBeVisible();
    await expect(toggle).not.toContainText("(0)");

    // Expand it and confirm the aggregated table appears with a header row.
    await toggle.click();
    const table = page.getByRole("table");
    await expect(table).toBeVisible();
    await expect(
      table.getByRole("columnheader", { name: /action/i })
    ).toBeVisible();
    await expect(
      table.getByRole("columnheader", { name: /changed by/i })
    ).toBeVisible();

    // At least one action row is present (header + >= 1 body row).
    const rowCount = await table.getByRole("row").count();
    expect(rowCount).toBeGreaterThan(1);

    // Collapsing hides the table again.
    await toggle.click();
    await expect(page.getByRole("table")).toHaveCount(0);
  });
});
