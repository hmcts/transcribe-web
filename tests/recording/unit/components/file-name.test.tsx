import { render, screen } from "@testing-library/react";
import { describe, expect, it } from "vitest";
import { FileName } from "@/components/recording/file-name";

// DIAAT-459 / DIAAT-550d: the component came unchanged from the retired recording kit, so
// these are the cases it has always had.
describe("FileName", () => {
  it("shows a short name whole, with the name as its title", () => {
    render(<FileName name="hearing.mp3" />);
    const text = screen.getByText("hearing.mp3");
    expect(text.getAttribute("title")).toBe("hearing.mp3");
    expect(text.className).toContain("truncate");
  });

  it("shows a name of exactly 32 characters whole", () => {
    const name = `${"a".repeat(28)}.mp3`;
    expect(Array.from(name)).toHaveLength(32);
    render(<FileName name={name} />);
    expect(screen.getByText(name).getAttribute("title")).toBe(name);
  });

  it("keeps the last 16 characters visible and cuts in the middle", () => {
    const name = `${"a".repeat(30)}-2026-07-15-day-two-final.mp3`;
    const { container } = render(<FileName name={name} />);
    const visible = container.querySelectorAll('[aria-hidden="true"]');
    expect(visible).toHaveLength(2);
    expect(visible[0].textContent).toBe(name.slice(0, -16));
    expect(visible[1].textContent).toBe(name.slice(-16));
    expect(visible[1].textContent).toHaveLength(16);
    expect(visible[1].className).toContain("shrink-0");
    expect(visible[0].className).toContain("truncate");
  });

  it("gives screen readers the whole name as one piece of text", () => {
    const name = `${"b".repeat(40)}-end-of-the-name.wav`;
    render(<FileName name={name} />);
    const whole = screen.getByText(name);
    expect(whole.className).toContain("sr-only");
    expect(whole.parentElement?.getAttribute("title")).toBe(name);
  });

  it("counts characters, not UTF-16 units, so a name is not cut inside an emoji", () => {
    const name = `${"🎙".repeat(20)}-hearing-recording-2026.mp3`;
    const { container } = render(<FileName name={name} />);
    const visible = container.querySelectorAll('[aria-hidden="true"]');
    expect(Array.from(visible[1].textContent ?? "")).toHaveLength(16);
    expect(`${visible[0].textContent}${visible[1].textContent}`).toBe(name);
  });

  it("passes a class name through", () => {
    const { container } = render(
      <FileName name="a.mp3" className="max-w-48" />
    );
    expect(container.firstElementChild?.className).toContain("max-w-48");
  });
});
