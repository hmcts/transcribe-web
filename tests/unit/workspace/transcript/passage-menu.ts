import { screen, waitFor, within } from "@testing-library/react";
import type userEvent from "@testing-library/user-event";
import { expect } from "vitest";

// The passage menu of the workspace row (DIAAT-557): the actions that were icon buttons on the live
// row are items of the menu behind "More for passage at <time>". These open it and choose an item.

type User = ReturnType<typeof userEvent.setup>;

/** The passage menu button inside `scope`, the page when there is none. */
export function passageMenuButton(scope?: HTMLElement): HTMLElement {
  const root = scope ? within(scope) : screen;
  return root.getByRole("button", { name: /^More for passage at / });
}

/** Open the menu of the passage in `scope` and choose the item called `name`. */
export async function choosePassageItem(
  user: User,
  scope: HTMLElement | undefined,
  name: string
): Promise<void> {
  await user.click(passageMenuButton(scope));
  const menu = await screen.findByRole("menu");
  await user.click(within(menu).getByRole("menuitem", { name }));
  await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
}

/** The names of the menu's items for the passage in `scope`; the menu is closed again. */
export async function passageMenuItems(
  user: User,
  scope?: HTMLElement
): Promise<string[]> {
  await user.click(passageMenuButton(scope));
  const menu = await screen.findByRole("menu");
  const names = within(menu)
    .getAllByRole("menuitem")
    .map((item) => item.textContent?.trim() ?? "");
  await user.keyboard("{Escape}");
  await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
  return names;
}

/**
 * Whether the item called `name` in the menu of the passage in `scope` is there and whether it can
 * be chosen. The menu is opened and closed again. `undefined` when the passage has no such item.
 */
export async function passageItemDisabled(
  user: User,
  scope: HTMLElement | undefined,
  name: string
): Promise<boolean | undefined> {
  await user.click(passageMenuButton(scope));
  const menu = await screen.findByRole("menu");
  const item = within(menu).queryByRole("menuitem", { name });
  const disabled =
    item === null ? undefined : item.getAttribute("aria-disabled") === "true";
  await user.keyboard("{Escape}");
  await waitFor(() => expect(screen.queryByRole("menu")).toBeNull());
  return disabled;
}
