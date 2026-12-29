import { fireEvent, render, screen } from "@testing-library/react";
import { describe, expect, it, vi } from "vitest";

const mockSetTheme = vi.fn();

vi.mock("next-themes", () => ({
  useTheme: vi.fn(() => ({ theme: "light", setTheme: mockSetTheme })),
}));

import { useTheme } from "next-themes";
import { ThemeToggle } from "@/components/theme-toggle";

describe("ThemeToggle", () => {
  it("renders a button with accessible label when theme is light", () => {
    vi.mocked(useTheme).mockReturnValue({
      theme: "light",
      setTheme: mockSetTheme,
      themes: [],
      systemTheme: undefined,
      resolvedTheme: "light",
      forcedTheme: undefined,
    });
    render(<ThemeToggle />);
    expect(
      screen.getByRole("button", { name: "Switch to dark theme" })
    ).toBeTruthy();
  });

  it("calls setTheme with 'dark' when current resolvedTheme is light", async () => {
    vi.mocked(useTheme).mockReturnValue({
      theme: "light",
      setTheme: mockSetTheme,
      themes: [],
      systemTheme: undefined,
      resolvedTheme: "light",
      forcedTheme: undefined,
    });
    render(<ThemeToggle />);
    fireEvent.click(
      screen.getByRole("button", { name: "Switch to dark theme" })
    );
    expect(mockSetTheme).toHaveBeenCalledWith("dark");
  });

  it("calls setTheme with 'light' when current resolvedTheme is dark", async () => {
    vi.mocked(useTheme).mockReturnValue({
      theme: "dark",
      setTheme: mockSetTheme,
      themes: [],
      systemTheme: undefined,
      resolvedTheme: "dark",
      forcedTheme: undefined,
    });
    render(<ThemeToggle />);
    fireEvent.click(
      screen.getByRole("button", { name: "Switch to light theme" })
    );
    expect(mockSetTheme).toHaveBeenCalledWith("light");
  });

  describe('variant="shell" (the redesigned header)', () => {
    const dark = (resolvedTheme: "light" | "dark") =>
      vi.mocked(useTheme).mockReturnValue({
        theme: resolvedTheme,
        setTheme: mockSetTheme,
        themes: [],
        systemTheme: undefined,
        resolvedTheme,
        forcedTheme: undefined,
      });

    it("is named for what it does, with no aria-pressed, and toggles", () => {
      dark("light");
      render(<ThemeToggle variant="shell" />);
      const button = screen.getByRole("button", {
        name: "Use dark appearance",
      });
      expect(button.hasAttribute("aria-pressed")).toBe(false);
      fireEvent.click(button);
      expect(mockSetTheme).toHaveBeenLastCalledWith("dark");
    });

    it("says 'Use light appearance' in the dark theme", () => {
      dark("dark");
      render(<ThemeToggle variant="shell" />);
      const button = screen.getByRole("button", {
        name: "Use light appearance",
      });
      fireEvent.click(button);
      expect(mockSetTheme).toHaveBeenLastCalledWith("light");
    });

    it("leaves the live variant as it was: 'Switch to ... theme' and aria-pressed", () => {
      dark("dark");
      render(<ThemeToggle />);
      const button = screen.getByRole("button", {
        name: "Switch to light theme",
      });
      expect(button.getAttribute("aria-pressed")).toBe("true");
    });
  });
});
