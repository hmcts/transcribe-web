import {
  AS_JUDGE,
  expect,
  newBrowserSession,
  signInWorkingAs,
  test,
} from "./support/preview-user";

test.describe("where and as what the user works", () => {
  // It switches role, so it signs in a browser of its own.
  test("switching role in the header changes what the user is offered", async ({
    browser,
    baseURL,
  }) => {
    const page = await newBrowserSession(browser, baseURL);
    await signInWorkingAs(page, AS_JUDGE);

    const recordings = page.getByRole("link", {
      name: "Go to hearing recordings",
    });
    const admin = page.getByRole("link", { name: "Go to admin" });
    await expect(recordings.first()).toBeVisible();
    await expect(admin).toHaveCount(0);

    await page
      .getByRole("combobox", { name: "Role" })
      .selectOption({ label: "Jurisdiction administrator" });

    await expect(admin.first()).toBeVisible();
    await expect(recordings).toHaveCount(0);
    await admin.first().click();
    await expect(
      page.getByRole("heading", { name: "Templates of IAC" })
    ).toBeVisible();

    await page.context().close();
  });
});
