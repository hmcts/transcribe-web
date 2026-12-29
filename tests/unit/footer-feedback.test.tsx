import { render, screen, within } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { AppFooter } from "@/components/shell/app-footer";

// manageother-7 (F-1, P:1776): "Give feedback" in the footer, a button styled as a link, after
// Help. The footer's own order and the rest of its links are tested in `app-footer.test.tsx`;
// the real provider and focus return are in `feedback-entry-points.test.tsx`.

const feedback = vi.hoisted(() => ({ enabled: true, openFeedback: vi.fn() }));
vi.mock("@/providers/feedback", () => ({
  useFeedback: () => ({
    enabled: feedback.enabled,
    openFeedback: feedback.openFeedback,
    setAbout: vi.fn(),
  }),
}));
vi.mock("next/link", () => ({
  default: ({
    children,
    href,
    ...props
  }: {
    children: React.ReactNode;
    href: string;
    [key: string]: unknown;
  }) => (
    <a href={href} {...props}>
      {children}
    </a>
  ),
}));

beforeEach(() => {
  feedback.enabled = true;
  feedback.openFeedback.mockReset();
});

describe("Give feedback in the footer", () => {
  it("is a button, not a link, in the Support links landmark, straight after Help", () => {
    render(<AppFooter />);
    const footer = screen.getByRole("contentinfo", { name: "Support links" });
    expect(
      within(footer).queryByRole("link", { name: "Give feedback" })
    ).toBeNull();
    const button = within(footer).getByRole("button", {
      name: "Give feedback",
    });
    expect(button.getAttribute("type")).toBe("button");
    expect(button.hasAttribute("data-feedback-entry")).toBe(true);
    const items = within(footer)
      .getAllByRole("listitem")
      .map((li) => li.textContent);
    expect(items.slice(0, 2)).toEqual(["Help", "Give feedback"]);
  });

  it("looks like the other links: underlined, muted, at least 24 px high, with a visible focus ring", () => {
    render(<AppFooter />);
    const button = screen.getByRole("button", { name: "Give feedback" });
    const help = screen.getByRole("link", { name: "Help" });
    for (const className of [
      "underline",
      "text-muted-foreground",
      "min-h-6",
      "focus-visible:ring-2",
    ]) {
      expect(button.className).toContain(className);
    }
    // No button chrome.
    expect(button.className).toContain("bg-transparent");
    expect(button.className).toContain("border-0");
    expect(help.className).toContain("underline");
  });

  it("opens the form from itself with Enter and with Space", async () => {
    const user = userEvent.setup();
    render(<AppFooter />);
    const button = screen.getByRole("button", { name: "Give feedback" });
    await user.tab(); // Help
    await user.tab();
    expect(document.activeElement).toBe(button);
    await user.keyboard("{Enter}");
    await user.keyboard(" ");
    expect(feedback.openFeedback).toHaveBeenCalledTimes(2);
    expect(feedback.openFeedback).toHaveBeenCalledWith(button);
  });

  it("is absent while feedback_reports is off, and Help and the rest stay", () => {
    feedback.enabled = false;
    render(<AppFooter />);
    expect(screen.queryByRole("button", { name: "Give feedback" })).toBeNull();
    expect(screen.getByRole("link", { name: "Help" })).toBeTruthy();
    expect(screen.getByRole("link", { name: "Cookies" })).toBeTruthy();
  });

  it("is absent from the signed-out footer (it needs a signed-in user)", () => {
    render(<AppFooter signedOut />);
    expect(screen.queryByRole("button", { name: "Give feedback" })).toBeNull();
  });
});
