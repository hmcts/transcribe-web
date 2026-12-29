import { render, screen, waitFor, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import * as React from "react";
import { describe, expect, it, vi } from "vitest";
import { ConfirmDialog } from "@/components/ui/confirm-dialog";

function setup(
  props: Partial<React.ComponentProps<typeof ConfirmDialog>> = {}
) {
  const onConfirm = vi.fn();
  render(
    <ConfirmDialog
      title="Leave Immigration and Asylum Chamber?"
      description="You will lose every role you have there, straight away."
      confirmLabel="Leave"
      onConfirm={onConfirm}
      trigger={<button type="button">Leave jurisdiction</button>}
      {...props}
    />
  );
  return { onConfirm };
}

describe("ConfirmDialog (AC-X13)", () => {
  it("names the thing in its title and describes what happens", async () => {
    const user = userEvent.setup();
    setup();
    await user.click(
      screen.getByRole("button", { name: "Leave jurisdiction" })
    );
    const dialog = screen.getByRole("alertdialog", {
      name: "Leave Immigration and Asylum Chamber?",
    });
    expect(dialog.textContent).toContain("You will lose every role");
    expect(dialog.getAttribute("aria-describedby")).toBeTruthy();
  });

  it("puts Cancel before the confirm button, and focuses Cancel first", async () => {
    const user = userEvent.setup();
    setup();
    await user.click(
      screen.getByRole("button", { name: "Leave jurisdiction" })
    );
    const dialog = screen.getByRole("alertdialog");
    const buttons = Array.from(dialog.querySelectorAll("button")).filter(
      (b) => b.textContent !== "Close"
    );
    expect(buttons.map((b) => b.textContent)).toEqual(["Cancel", "Leave"]);
    expect(document.activeElement).toBe(buttons[0]);
  });

  it("a destructive confirm is the solid danger button; a plain one is not", async () => {
    const user = userEvent.setup();
    const { unmount } = render(
      <ConfirmDialog
        title="Delete Case 123?"
        confirmLabel="Delete record"
        destructive
        onConfirm={() => undefined}
        trigger={<button type="button">Open</button>}
      />
    );
    await user.click(screen.getByRole("button", { name: "Open" }));
    expect(
      screen.getByRole("button", { name: "Delete record" }).className
    ).toContain("--bn-danger-solid");
    unmount();

    setup();
    await user.click(
      screen.getByRole("button", { name: "Leave jurisdiction" })
    );
    expect(
      screen.getByRole("button", { name: "Leave" }).className
    ).not.toContain("--bn-danger-solid");
  });

  it("shows what the person fills in between the description and the buttons", async () => {
    const user = userEvent.setup();
    setup({
      children: (
        <label>
          Reason
          <input />
        </label>
      ),
    });
    await user.click(
      screen.getByRole("button", { name: "Leave jurisdiction" })
    );
    const dialog = screen.getByRole("alertdialog");
    const field = within(dialog).getByLabelText("Reason");
    const cancel = within(dialog).getByRole("button", { name: "Cancel" });
    expect(
      field.compareDocumentPosition(cancel) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
    expect(
      within(dialog)
        .getByText(/You will lose every role/)
        .compareDocumentPosition(field) & Node.DOCUMENT_POSITION_FOLLOWING
    ).toBeTruthy();
  });

  it("Cancel closes without confirming and gives focus back to the opener", async () => {
    const user = userEvent.setup();
    const { onConfirm } = setup();
    const opener = screen.getByRole("button", { name: "Leave jurisdiction" });
    await user.click(opener);
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onConfirm).not.toHaveBeenCalled();
    expect(screen.queryByRole("alertdialog")).toBeNull();
    expect(document.activeElement).toBe(opener);
  });

  it("Escape cancels", async () => {
    const user = userEvent.setup();
    const { onConfirm } = setup();
    await user.click(
      screen.getByRole("button", { name: "Leave jurisdiction" })
    );
    await user.keyboard("{Escape}");
    expect(onConfirm).not.toHaveBeenCalled();
    expect(screen.queryByRole("alertdialog")).toBeNull();
  });

  it("confirming runs onConfirm once and closes", async () => {
    const user = userEvent.setup();
    const { onConfirm } = setup();
    await user.click(
      screen.getByRole("button", { name: "Leave jurisdiction" })
    );
    await user.click(screen.getByRole("button", { name: "Leave" }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
    await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
  });

  it("stays open while the work runs, and when it fails, so the caller can show the error", async () => {
    const user = userEvent.setup();
    let reject: (e: Error) => void = () => undefined;
    const onConfirm = vi.fn(
      () =>
        new Promise<void>((_, rej) => {
          reject = rej;
        })
    );
    setup({ onConfirm });
    await user.click(
      screen.getByRole("button", { name: "Leave jurisdiction" })
    );
    await user.click(screen.getByRole("button", { name: "Leave" }));

    // In flight: Escape does not hide it and the buttons are off. The dialog is not aria-busy:
    // that would hold back a status the caller puts inside it ("Leaving...").
    await user.keyboard("{Escape}");
    const dialog = screen.getByRole("alertdialog");
    expect(dialog.getAttribute("aria-busy")).toBeNull();
    expect(
      (screen.getByRole("button", { name: "Cancel" }) as HTMLButtonElement)
        .disabled
    ).toBe(true);

    reject(new Error("nope"));
    await waitFor(() =>
      expect(
        (screen.getByRole("button", { name: "Cancel" }) as HTMLButtonElement)
          .disabled
      ).toBe(false)
    );
    expect(screen.getByRole("alertdialog")).toBeTruthy();
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it("can be controlled, without a trigger", async () => {
    const user = userEvent.setup();
    const onOpenChange = vi.fn();
    render(
      <ConfirmDialog
        open
        onOpenChange={onOpenChange}
        title="Delete Case 9?"
        confirmLabel="Delete"
        onConfirm={() => undefined}
      />
    );
    await user.click(screen.getByRole("button", { name: "Cancel" }));
    expect(onOpenChange).toHaveBeenCalledWith(false);
  });

  describe("focus on close, with no trigger (G-M1)", () => {
    function Host({ moveFocusOnConfirm }: { moveFocusOnConfirm: boolean }) {
      const [open, setOpen] = React.useState(false);
      // The dialog holds focus while it is open, so a caller moves it once the dialog has
      // closed (as the template publish step does), which is when Radix's close auto-focus runs.
      const moveAfterClose = React.useRef(false);
      React.useEffect(() => {
        if (open || !moveAfterClose.current) return;
        moveAfterClose.current = false;
        document.querySelector<HTMLElement>("h1")?.focus();
      }, [open]);
      return (
        <>
          <button type="button" onClick={() => setOpen(true)}>
            Remove row
          </button>
          <h1 tabIndex={-1}>Summary heading</h1>
          <ConfirmDialog
            open={open}
            onOpenChange={setOpen}
            title="Remove this row?"
            confirmLabel="Remove"
            onConfirm={() => {
              moveAfterClose.current = moveFocusOnConfirm;
            }}
          />
        </>
      );
    }

    it("puts focus back on the opener when nothing else took it", async () => {
      const user = userEvent.setup();
      render(<Host moveFocusOnConfirm={false} />);
      const opener = screen.getByRole("button", { name: "Remove row" });
      await user.click(opener);
      await user.click(screen.getByRole("button", { name: "Cancel" }));
      await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
      await waitFor(() => expect(document.activeElement).toBe(opener));
    });

    it("also does so after a confirm that moved nothing", async () => {
      const user = userEvent.setup();
      render(<Host moveFocusOnConfirm={false} />);
      const opener = screen.getByRole("button", { name: "Remove row" });
      await user.click(opener);
      await user.click(screen.getByRole("button", { name: "Remove" }));
      await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
      await waitFor(() => expect(document.activeElement).toBe(opener));
    });

    it("leaves focus where onConfirm put it on purpose", async () => {
      const user = userEvent.setup();
      render(<Host moveFocusOnConfirm />);
      await user.click(screen.getByRole("button", { name: "Remove row" }));
      await user.click(screen.getByRole("button", { name: "Remove" }));
      await waitFor(() => expect(screen.queryByRole("alertdialog")).toBeNull());
      // Let Radix's close auto-focus (a zero-delay timer) run before looking.
      await new Promise((resolve) => setTimeout(resolve, 20));
      expect(document.activeElement).toBe(
        screen.getByRole("heading", { name: "Summary heading" })
      );
    });
  });
});
