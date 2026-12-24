import { render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { useState } from "react";
import { describe, expect, it, vi } from "vitest";
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
  AlertDialogTrigger,
} from "@/components/ui/alert-dialog";
import {
  Dialog,
  DialogBody,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
  DialogTrigger,
} from "@/components/ui/dialog";
import {
  Sheet,
  SheetBody,
  SheetContent,
  SheetDescription,
  SheetHeader,
  SheetTitle,
  SheetTrigger,
} from "@/components/ui/sheet";

function Example({ wide = false }: { wide?: boolean }) {
  return (
    <Dialog>
      <DialogTrigger>Open dialog</DialogTrigger>
      <DialogContent wide={wide}>
        <DialogHeader>
          <DialogTitle>Edit details</DialogTitle>
          <DialogDescription>Change the case reference.</DialogDescription>
        </DialogHeader>
        <DialogBody data-testid="body">
          <label htmlFor="ref">Reference</label>
          <input id="ref" />
        </DialogBody>
        <DialogFooter>
          <button type="button">Save</button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

describe("Dialog (DIAAT-550a, AC-X2)", () => {
  it("names the dialog from its title and describes it", async () => {
    const user = userEvent.setup();
    render(<Example />);
    await user.click(screen.getByRole("button", { name: "Open dialog" }));
    const dialog = screen.getByRole("dialog", { name: "Edit details" });
    expect(dialog.getAttribute("aria-describedby")).toBeTruthy();
    expect(dialog.textContent).toContain("Change the case reference.");
  });

  it("moves focus in, keeps Tab inside, and Escape closes it and gives focus back to the opener", async () => {
    const user = userEvent.setup();
    render(<Example />);
    const opener = screen.getByRole("button", { name: "Open dialog" });
    await user.click(opener);
    const dialog = screen.getByRole("dialog");
    expect(dialog.contains(document.activeElement)).toBe(true);

    // Tab round more times than there are controls: focus never leaves the dialog.
    for (let i = 0; i < 6; i += 1) {
      await user.tab();
      expect(dialog.contains(document.activeElement)).toBe(true);
    }
    await user.tab({ shift: true });
    expect(dialog.contains(document.activeElement)).toBe(true);

    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(opener);
  });

  it("hides the page behind it from assistive technology while open (Radix aria-hidden)", async () => {
    const user = userEvent.setup();
    const { container } = render(<Example />);
    await user.click(screen.getByRole("button", { name: "Open dialog" }));
    expect(container.getAttribute("aria-hidden")).toBe("true");
  });

  it("has a Close button with a name", async () => {
    const user = userEvent.setup();
    render(<Example />);
    await user.click(screen.getByRole("button", { name: "Open dialog" }));
    const close = screen.getByRole("button", { name: "Close" });
    await user.click(close);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("a click on the backdrop closes it and does not reach an ancestor onClick (a clickable table row)", async () => {
    const user = userEvent.setup();
    const onRowClick = vi.fn();
    render(
      <div onClick={onRowClick}>
        <Example />
      </div>
    );
    await user.click(screen.getByRole("button", { name: "Open dialog" }));
    onRowClick.mockClear();

    const overlay = document.querySelector<HTMLElement>(
      '[data-state="open"].fixed.inset-0'
    );
    expect(overlay).not.toBeNull();
    await user.click(overlay as HTMLElement);

    expect(onRowClick).not.toHaveBeenCalled();
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("the long body scrolls and the header and footer stay (class check, S-0.2)", async () => {
    const user = userEvent.setup();
    render(<Example />);
    await user.click(screen.getByRole("button", { name: "Open dialog" }));
    const panel = screen.getByRole("dialog");
    const panelClasses = panel.className;
    // Capped at 100vh - 14vh - 16px, a flex column, with a body that takes the overflow.
    expect(panelClasses).toContain("max-h-[var(--dlg-max-h)]");
    expect(panelClasses).toContain("[--dlg-max-h:calc(100vh-14vh-16px)]");
    expect(panelClasses).toContain("[.bn_&]:flex-col");
    expect(panelClasses).toContain("[.bn_&]:top-[14vh]");
    const body = screen.getByTestId("body");
    expect(body.className).toContain("[.bn_&]:overflow-y-auto");
    expect(body.className).toContain("[.bn_&]:min-h-0");
  });

  it("is 560 wide, or 760 for `wide`, capped at the screen less 32 px", async () => {
    const user = userEvent.setup();
    const { unmount } = render(<Example />);
    await user.click(screen.getByRole("button", { name: "Open dialog" }));
    expect(screen.getByRole("dialog").className).toContain(
      "[.bn_&]:[--dlg-w:min(560px,calc(100vw-32px))]"
    );
    unmount();
    render(<Example wide />);
    await user.click(screen.getByRole("button", { name: "Open dialog" }));
    expect(screen.getByRole("dialog").className).toContain(
      "[.bn_&]:[--dlg-w:min(760px,calc(100vw-32px))]"
    );
  });

  it("a caller's own max width or max height replaces the kit's (the feedback dialog)", async () => {
    const user = userEvent.setup();
    render(
      <Dialog>
        <DialogTrigger>Open</DialogTrigger>
        <DialogContent className="max-h-[90dvh] rounded-2xl sm:max-w-xl">
          <DialogTitle>Feedback</DialogTitle>
        </DialogContent>
      </Dialog>
    );
    await user.click(screen.getByRole("button", { name: "Open" }));
    const cls = screen.getByRole("dialog").className;
    expect(cls).toContain("max-h-[90dvh]");
    expect(cls).not.toContain("max-h-[var(--dlg-max-h)]");
    expect(cls).toContain("rounded-2xl");
    expect(cls).not.toContain("rounded-[var(--dlg-r)]");
  });
});

describe("AlertDialog (DIAAT-550a)", () => {
  function Alert({ onRowClick }: { onRowClick?: () => void }) {
    return (
      <div onClick={onRowClick}>
        <AlertDialog>
          <AlertDialogTrigger>Delete</AlertDialogTrigger>
          <AlertDialogContent>
            <AlertDialogHeader>
              <AlertDialogTitle>Delete this record?</AlertDialogTitle>
              <AlertDialogDescription>
                It cannot be undone.
              </AlertDialogDescription>
            </AlertDialogHeader>
            <AlertDialogFooter>
              <AlertDialogCancel>Cancel</AlertDialogCancel>
              <AlertDialogAction variant="danger-solid">
                Delete
              </AlertDialogAction>
            </AlertDialogFooter>
          </AlertDialogContent>
        </AlertDialog>
      </div>
    );
  }

  it("is an alertdialog named by its title, and Escape gives focus back to the opener", async () => {
    const user = userEvent.setup();
    render(<Alert />);
    const opener = screen.getByRole("button", { name: "Delete" });
    await user.click(opener);
    expect(
      screen.getByRole("alertdialog", { name: "Delete this record?" })
    ).toBeTruthy();
    // Radix focuses Cancel first, so Enter does not confirm by accident.
    expect(document.activeElement).toBe(
      screen.getByRole("button", { name: "Cancel" })
    );
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(document.activeElement).toBe(opener);
  });

  it("a click on the backdrop does not reach an ancestor onClick (the jobs-table row fix)", async () => {
    const user = userEvent.setup();
    const onRowClick = vi.fn();
    render(<Alert onRowClick={onRowClick} />);
    await user.click(screen.getByRole("button", { name: "Delete" }));
    onRowClick.mockClear();
    const overlay = document.querySelector<HTMLElement>(
      '[data-state="open"].fixed.inset-0'
    );
    expect(overlay).not.toBeNull();
    await user.click(overlay as HTMLElement);
    expect(onRowClick).not.toHaveBeenCalled();
  });

  it("the danger-solid action carries the danger-solid token, not the primary fill", async () => {
    const user = userEvent.setup();
    render(<Alert />);
    await user.click(screen.getByRole("button", { name: "Delete" }));
    const action = screen
      .getAllByRole("button", { name: "Delete" })
      .find((b) => b.closest('[role="alertdialog"]'));
    expect(action?.className).toContain("--bn-danger-solid");
    expect(action?.className).not.toContain("bg-primary");
  });
});

describe("Sheet, the drawer (DIAAT-550a)", () => {
  function Drawer() {
    const [open, setOpen] = useState(false);
    return (
      <Sheet open={open} onOpenChange={setOpen}>
        <SheetTrigger>Open drawer</SheetTrigger>
        <SheetContent side="right">
          <SheetHeader>
            <SheetTitle>Details</SheetTitle>
            <SheetDescription>About this hearing.</SheetDescription>
          </SheetHeader>
          <SheetBody>Long content</SheetBody>
        </SheetContent>
      </Sheet>
    );
  }

  it("has a Close button, closes on Escape and returns focus to the opener", async () => {
    const user = userEvent.setup();
    render(<Drawer />);
    const opener = screen.getByRole("button", { name: "Open drawer" });
    await user.click(opener);
    const drawer = screen.getByRole("dialog", { name: "Details" });
    expect(drawer.contains(screen.getByRole("button", { name: "Close" }))).toBe(
      true
    );
    await user.keyboard("{Escape}");
    expect(screen.queryByRole("dialog")).toBeNull();
    expect(document.activeElement).toBe(opener);
  });

  it("is min(440px, 100vw) wide under the redesign and its body scrolls", async () => {
    const user = userEvent.setup();
    render(<Drawer />);
    await user.click(screen.getByRole("button", { name: "Open drawer" }));
    const drawer = screen.getByRole("dialog");
    expect(drawer.className).toContain("[.bn_&]:[--sheet-w:min(440px,100vw)]");
    expect(drawer.className).toContain("border-l");
    expect(screen.getByText("Long content").className).toContain(
      "[.bn_&]:overflow-y-auto"
    );
  });

  it("a caller's own width and padding replace the kit's", async () => {
    const user = userEvent.setup();
    render(
      <Sheet>
        <SheetTrigger>Open</SheetTrigger>
        <SheetContent side="right" className="w-full p-5 sm:max-w-3xl">
          <SheetTitle>T</SheetTitle>
        </SheetContent>
      </Sheet>
    );
    await user.click(screen.getByRole("button", { name: "Open" }));
    const cls = screen.getByRole("dialog").className;
    expect(cls).toContain("w-full");
    expect(cls).not.toContain("w-[var(--sheet-w)]");
    expect(cls).toContain("sm:max-w-3xl");
    expect(cls).toContain("p-5");
    expect(cls).not.toContain("p-[var(--sheet-pad)]");
  });
});
