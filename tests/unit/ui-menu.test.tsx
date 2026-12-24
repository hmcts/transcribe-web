import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { Pencil, Trash2 } from "lucide-react";
import { useState } from "react";
import { describe, expect, it } from "vitest";
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuRadioGroup,
  DropdownMenuRadioItem,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from "@/components/ui/dropdown-menu";

function Menu() {
  const [value, setValue] = useState("light");
  return (
    <DropdownMenu>
      <DropdownMenuTrigger>Open menu</DropdownMenuTrigger>
      <DropdownMenuContent>
        <DropdownMenuLabel>Actions</DropdownMenuLabel>
        <DropdownMenuItem>
          <Pencil aria-hidden />
          Rename
        </DropdownMenuItem>
        <DropdownMenuItem>Share</DropdownMenuItem>
        <DropdownMenuSeparator />
        <DropdownMenuRadioGroup value={value} onValueChange={setValue}>
          <DropdownMenuRadioItem value="light">Light</DropdownMenuRadioItem>
          <DropdownMenuRadioItem value="dark">Dark</DropdownMenuRadioItem>
        </DropdownMenuRadioGroup>
        <DropdownMenuSeparator />
        <DropdownMenuItem variant="danger">
          <Trash2 aria-hidden />
          Delete
        </DropdownMenuItem>
      </DropdownMenuContent>
    </DropdownMenu>
  );
}

async function openWithKeyboard() {
  const user = userEvent.setup();
  render(<Menu />);
  const trigger = screen.getByRole("button", { name: "Open menu" });
  trigger.focus();
  await user.keyboard("{Enter}");
  return { user, trigger };
}

describe("Menu (DIAAT-550a, AC-X2)", () => {
  it("is a role=menu with menu items (not the prototype's group of buttons)", async () => {
    await openWithKeyboard();
    expect(screen.getByRole("menu")).toBeTruthy();
    expect(screen.getAllByRole("menuitem").map((i) => i.textContent)).toEqual([
      "Rename",
      "Share",
      "Delete",
    ]);
    // Not the prototype's `role="group"` popover of plain buttons.
    expect(screen.queryAllByRole("button", { name: "Rename" })).toHaveLength(0);
  });

  it("arrow keys move between items, and Home and End jump", async () => {
    const { user } = await openWithKeyboard();
    // Opening with the keyboard highlights the first item.
    expect(document.activeElement?.textContent).toBe("Rename");
    await user.keyboard("{ArrowDown}");
    expect(document.activeElement?.textContent).toBe("Share");
    await user.keyboard("{ArrowDown}");
    expect(document.activeElement?.textContent).toBe("Light");
    await user.keyboard("{End}");
    expect(document.activeElement?.textContent).toBe("Delete");
    await user.keyboard("{ArrowUp}");
    expect(document.activeElement?.textContent).toBe("Dark");
    await user.keyboard("{Home}");
    expect(document.activeElement?.textContent).toBe("Rename");
  });

  it("typeahead moves to the item that starts with the letter typed", async () => {
    const { user } = await openWithKeyboard();
    await user.keyboard("d");
    // "Dark" comes before "Delete" in the menu.
    expect(document.activeElement?.textContent).toBe("Dark");
  });

  it("Escape closes the menu and gives focus back to the trigger", async () => {
    const { user, trigger } = await openWithKeyboard();
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("menu")).toBeNull();
    expect(document.activeElement).toBe(trigger);
  });

  it("the current choice is aria-checked on its radio item, and moves when another is chosen", async () => {
    const { user, trigger } = await openWithKeyboard();
    const light = screen.getByRole("menuitemradio", { name: "Light" });
    const dark = screen.getByRole("menuitemradio", { name: "Dark" });
    expect(light.getAttribute("aria-checked")).toBe("true");
    expect(dark.getAttribute("aria-checked")).toBe("false");
    // The check mark is drawn only for the checked item (the indicator is not rendered
    // for the other), and it is decoration: the state is in aria-checked.
    expect(light.querySelector("svg")).not.toBeNull();
    expect(dark.querySelector("svg")).toBeNull();

    dark.focus();
    await user.keyboard("{Enter}");
    // Choosing closes the menu; reopen to read the new state.
    expect(screen.queryByRole("menu")).toBeNull();
    trigger.focus();
    await user.keyboard("{Enter}");
    expect(
      screen
        .getByRole("menuitemradio", { name: "Dark" })
        .getAttribute("aria-checked")
    ).toBe("true");
    expect(
      screen
        .getByRole("menuitemradio", { name: "Light" })
        .getAttribute("aria-checked")
    ).toBe("false");
  });

  it("the checked radio item draws a check mark under the redesign and a dot before", async () => {
    await openWithKeyboard();
    const icons = screen
      .getByRole("menuitemradio", { name: "Light" })
      .querySelectorAll("svg");
    expect(icons).toHaveLength(2);
    expect(icons[0].getAttribute("class")).toContain("[.bn_&]:hidden");
    expect(icons[1].getAttribute("class")).toContain("[.bn_&]:block");
  });

  it("the danger item is in the danger colour, also while highlighted, and its icon too", async () => {
    await openWithKeyboard();
    const danger = screen.getByRole("menuitem", { name: "Delete" });
    expect(danger.className).toContain("var(--bn-danger");
    expect(danger.className).toContain("focus:text-[color:var(--bn-danger");
    expect(danger.className).toContain("[&_svg]:text-[color:var(--bn-danger");
    // A normal item has the icon in the secondary text colour instead.
    const rename = screen.getByRole("menuitem", { name: "Rename" });
    expect(rename.className).toContain("[&_svg]:text-[color:var(--bn-text-2)]");
    expect(rename.className).not.toContain("--bn-danger");
  });

  it("items are 8 x 10 padded with radius 8 under the redesign, and a caller's px wins", async () => {
    await openWithKeyboard();
    const rename = screen.getByRole("menuitem", { name: "Rename" });
    expect(rename.className).toContain("[.bn_&]:[--mi-px:10px]");
    expect(rename.className).toContain("[.bn_&]:[--mi-py:8px]");
    expect(rename.className).toContain("[.bn_&]:[--mi-r:8px]");
  });
});
