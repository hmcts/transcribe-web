import { act, render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { SomethingWentWrong } from "@/components/states";
import { errorReference } from "@/lib/error-reference";

// shell-27, DIAAT-565a (S-0.5): the "Something went wrong" state, its reference and Copy reference.

const noop = () => undefined;
const announce = vi.hoisted(() => vi.fn());
vi.mock("@/lib/announce", () => ({ announce }));

function stubClipboard(writeText: (text: string) => Promise<void>) {
  Object.defineProperty(navigator, "clipboard", {
    configurable: true,
    value: { writeText },
  });
}

beforeEach(() => {
  announce.mockClear();
});
afterEach(() => {
  Reflect.deleteProperty(navigator, "clipboard");
});

describe("errorReference", () => {
  it("is the digest, exactly as it is", () => {
    expect(
      errorReference(Object.assign(new Error("x"), { digest: "d-1" }))
    ).toBe("d-1");
  });

  it.each([
    ["an error thrown in the browser", new Error("x")],
    ["an empty digest", Object.assign(new Error("x"), { digest: " " })],
    ["a thrown string", "boom"],
    ["null", null],
    ["a digest that is not text", { digest: 4 }],
  ])("is nothing for %s", (_name, error) => {
    expect(errorReference(error)).toBeUndefined();
  });
});

describe("SomethingWentWrong", () => {
  it("is an alert with one h1, the reference in full and no message of the error", () => {
    render(<SomethingWentWrong reference="1234567890" onRetry={noop} />);

    const headings = screen.getAllByRole("heading");
    expect(headings).toHaveLength(1);
    expect(headings[0].tagName).toBe("H1");
    expect(headings[0].textContent).toBe("Something went wrong");
    const alert = screen.getByRole("alert");
    expect(alert.textContent).toContain(
      "Tell the BenchNotes team this reference:"
    );
    const reference = alert.querySelector('[data-slot="error-reference"]');
    expect(reference?.textContent).toBe("1234567890");
    expect(reference?.className).toContain("font-mono");
  });

  it("says no reference was recorded, and does not offer Copy reference, without one", () => {
    render(<SomethingWentWrong onRetry={noop} />);

    expect(screen.getByRole("alert").textContent).toContain(
      "No reference was recorded for this error."
    );
    expect(screen.queryByRole("button", { name: "Copy reference" })).toBeNull();
    expect(screen.getByRole("button", { name: "Try again" })).toBeTruthy();
  });

  it("treats a null reference as none", () => {
    render(<SomethingWentWrong reference={null} />);
    expect(screen.queryByRole("button", { name: "Copy reference" })).toBeNull();
  });

  it("calls onRetry from Try again, and has no Try again without it", async () => {
    const onRetry = vi.fn();
    const { rerender } = render(
      <SomethingWentWrong reference="r" onRetry={onRetry} />
    );
    await userEvent.click(screen.getByRole("button", { name: "Try again" }));
    expect(onRetry).toHaveBeenCalledTimes(1);

    rerender(<SomethingWentWrong reference="r" />);
    expect(screen.queryByRole("button", { name: "Try again" })).toBeNull();
    expect(screen.getByRole("button", { name: "Copy reference" })).toBeTruthy();
  });

  it("keeps the actions outside the alert, so they are not read twice", () => {
    render(<SomethingWentWrong reference="r" onRetry={noop} />);
    const alert = screen.getByRole("alert");
    for (const button of screen.getAllByRole("button")) {
      expect(alert.contains(button)).toBe(false);
    }
  });

  it("Copy reference writes the reference to the clipboard and announces it", async () => {
    const writeText = vi.fn(async () => undefined);
    stubClipboard(writeText);
    render(<SomethingWentWrong reference="abc-123" onRetry={noop} />);

    await userEvent.click(
      screen.getByRole("button", { name: "Copy reference" })
    );

    expect(writeText).toHaveBeenCalledWith("abc-123");
    await waitFor(() =>
      expect(announce).toHaveBeenCalledWith("Reference copied")
    );
  });

  it("says so in the alert, and announces nothing, if the browser refuses", async () => {
    stubClipboard(async () => {
      throw new DOMException("denied", "NotAllowedError");
    });
    render(<SomethingWentWrong reference="abc-123" />);

    await userEvent.click(
      screen.getByRole("button", { name: "Copy reference" })
    );

    await waitFor(() =>
      expect(screen.getByRole("alert").textContent).toContain(
        "Your browser would not copy it."
      )
    );
    expect(announce).not.toHaveBeenCalled();
  });

  it("says so too when there is no clipboard at all", async () => {
    render(<SomethingWentWrong reference="abc-123" />);
    await userEvent.click(
      screen.getByRole("button", { name: "Copy reference" })
    );
    await waitFor(() =>
      expect(screen.getByRole("alert").textContent).toContain(
        "Your browser would not copy it."
      )
    );
  });

  it("forgets a refusal when the reference changes", async () => {
    const { rerender } = render(<SomethingWentWrong reference="one" />);
    await userEvent.click(
      screen.getByRole("button", { name: "Copy reference" })
    );
    await waitFor(() =>
      expect(screen.getByRole("alert").textContent).toContain("would not copy")
    );
    await act(async () => rerender(<SomethingWentWrong reference="two" />));
    expect(screen.getByRole("alert").textContent).not.toContain(
      "would not copy"
    );
  });

  it("can be used by keyboard: Tab reaches Try again, then Copy reference", async () => {
    render(<SomethingWentWrong reference="r" onRetry={noop} />);
    await userEvent.tab();
    expect(document.activeElement).toBe(
      screen.getByRole("button", { name: "Try again" })
    );
    await userEvent.tab();
    expect(document.activeElement).toBe(
      screen.getByRole("button", { name: "Copy reference" })
    );
  });
});
