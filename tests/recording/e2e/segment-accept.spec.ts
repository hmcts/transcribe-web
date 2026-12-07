import { expect, test } from "../../e2e/support/preview-user";
import {
  FIRST_SEGMENT_START,
  openRecording,
} from "../../e2e/support/recordings";

test.describe("Segment accept-all", () => {
  test("accepting a segment clears it from review without editing the text", async ({
    page,
  }) => {
    await openRecording(page, "segment-accept");

    // The first segment has a low-confidence word, so it is offered for acceptance.
    const acceptButton = page
      .getByRole("button", { name: /accept as correct/i })
      .first();
    await expect(acceptButton).toBeVisible();

    // Capture the segment text so we can prove it is unchanged afterwards.
    await expect(page.getByText(FIRST_SEGMENT_START).first()).toBeVisible();

    await acceptButton.click();

    // An "Accepted" badge now marks the segment...
    await expect(page.getByText(/^Accepted$/).first()).toBeVisible();
    // ...the accept button is gone (the segment no longer needs review)...
    await expect(
      page.getByRole("button", { name: /accept as correct/i })
    ).toHaveCount(0);
    // ...and the underlying text is untouched.
    await expect(page.getByText(FIRST_SEGMENT_START).first()).toBeVisible();

    // The change is recorded in the history as an "accept" action, distinct
    // from a correction — open the history panel and check the label.
    await page
      .getByLabel(/view edit history/i)
      .first()
      .click();
    await expect(page.getByText(/accepted as-is/i)).toBeVisible();
  });
});
