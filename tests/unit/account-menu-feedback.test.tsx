import { fireEvent, render, screen, waitFor } from "@testing-library/react";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { ContextSwitcher } from "@/components/access/context-switcher";

// DIAAT-461: "Give feedback" in the account menu, between leaving a
// jurisdiction and signing out, while the flag is on.

vi.mock("next/navigation", () => ({ usePathname: () => "/" }));
vi.mock("next/link", () => ({
  default: ({
    href,
    children,
  }: {
    href: string;
    children: React.ReactNode;
  }) => <a href={href}>{children}</a>,
}));
vi.mock("@/providers/access", async () => {
  const helpers = await import("../access-helpers");
  return helpers.mockAccessModule(helpers.ME.judge);
});
let mockFeedbackOn = true;
const openFeedback = vi.fn();
vi.mock("@/providers/feedback", () => ({
  useFeedback: () => ({
    enabled: mockFeedbackOn,
    openFeedback,
    setAbout: vi.fn(),
  }),
}));

function openMenu() {
  const trigger = screen.getByRole("button", { name: /Your access/ });
  // Radix opens its menu on pointer down.
  fireEvent.pointerDown(trigger, { button: 0, ctrlKey: false });
  return trigger;
}

beforeEach(() => {
  mockFeedbackOn = true;
  openFeedback.mockReset();
});

describe("Give feedback in the account menu (DIAAT-461)", () => {
  it("sits between leaving a jurisdiction and signing out", () => {
    render(<ContextSwitcher />);
    openMenu();

    expect(
      screen.getAllByRole("menuitem").map((item) => item.textContent)
    ).toEqual(["Leave Employment Tribunal", "Give feedback", "Sign out"]);
  });

  it("is not there while the flag is off", () => {
    mockFeedbackOn = false;
    render(<ContextSwitcher />);
    openMenu();

    expect(
      screen.queryByRole("menuitem", { name: "Give feedback" })
    ).toBeNull();
  });

  it("opens the form once the menu has closed, with focus to come back to the account button", async () => {
    render(<ContextSwitcher />);
    const trigger = openMenu();
    fireEvent.click(screen.getByRole("menuitem", { name: "Give feedback" }));

    await waitFor(() => expect(openFeedback).toHaveBeenCalledWith(trigger));
    expect(openFeedback).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole("menu")).toBeNull();
  });

  it("leaves opening the form to the narrow-screen menu when it asks to", async () => {
    const onGiveFeedback = vi.fn();
    render(<ContextSwitcher stacked onGiveFeedback={onGiveFeedback} />);
    openMenu();
    fireEvent.click(screen.getByRole("menuitem", { name: "Give feedback" }));

    await waitFor(() => expect(onGiveFeedback).toHaveBeenCalledTimes(1));
    expect(openFeedback).not.toHaveBeenCalled();
  });

  it("gives focus back to the account button when the menu closes otherwise", async () => {
    render(<ContextSwitcher />);
    const trigger = openMenu();
    fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });

    await waitFor(() => expect(document.activeElement).toBe(trigger));
    expect(openFeedback).not.toHaveBeenCalled();
  });
});
