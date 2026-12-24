import { screen } from "@testing-library/react";
import type userEvent from "@testing-library/user-event";

// The day separator's options menu (workspace-10): the day's Change date and Delete are items in
// it, where the old page had a button for each.

type User = ReturnType<typeof userEvent.setup>;

/** Opens "Options for day N" (or its full name) and picks the item. */
export async function chooseFromDayMenu(
  user: User,
  day: string,
  item: string | RegExp
): Promise<void> {
  await user.click(screen.getByRole("button", { name: `Options for ${day}` }));
  await user.click(await screen.findByRole("menuitem", { name: item }));
}

/** Delete day N…, from its menu: the confirm is then open. */
export async function askToDeleteDay(user: User, n: number): Promise<void> {
  await chooseFromDayMenu(user, `day ${n}`, new RegExp(`^Delete day ${n}`));
}

/** Confirms the open "Delete day N?" or "Delete recording …?" dialog. */
export async function confirmDelete(user: User): Promise<void> {
  const dialog = await screen.findByRole("alertdialog");
  await user.click(
    // The confirm button, not the menu item that opened the dialog.
    // biome-ignore lint/style/noNonNullAssertion: the dialog has buttons
    Array.from(dialog.querySelectorAll("button")).find((button) =>
      /^delete (day|recording)$/i.test(button.textContent ?? "")
    )!
  );
}
