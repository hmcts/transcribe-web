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

    // The link names of the live header ("Go to hearing recordings", "Go to admin") and of the
    // redesigned one (redesign_shell: the item's own label, "Hearing recordings" or
    // "Hearings", and "Manage", which may be followed by a count of requests waiting).
    const recordings = page.getByRole("link", {
      name: /^(Go to hearing recordings|Hearing recordings|Hearings)$/,
    });
    const admin = page.getByRole("link", {
      name: /^(Go to admin|Manage( \d+ access requests? waiting)?)$/,
    });
    await expect(recordings.first()).toBeVisible();
    await expect(admin).toHaveCount(0);

    // The interim role control (RoleControl, redesign_front_door, D23) is the same native select
    // with the same name as the live one, so this step is unchanged with the flags on.
    await page
      .getByRole("combobox", { name: "Role" })
      .selectOption({ label: "Jurisdiction administrator" });

    await expect(admin.first()).toBeVisible();
    await expect(recordings).toHaveCount(0);
    await admin.first().click();
    await expect(
      // The live Admin opens on its templates; Manage opens on its Overview (`redesign_manage`).
      page.getByRole("heading", { name: /^(Templates of IAC|Manage)$/ })
    ).toBeVisible();

    await page.context().close();
  });
});
