import { fireEvent, render, screen } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { describe, expect, it, vi } from "vitest";
import { PlayerBar } from "@/components/workspace/transcript/player";

// The sticky player of the workspace's Transcript tab (DIAAT-557, S-3.3). The buttons keep the
// names of the live player; the slider is new.

function setup(overrides: Partial<Parameters<typeof PlayerBar>[0]> = {}) {
  const onTogglePlay = vi.fn();
  const onSeek = vi.fn();
  const onSpeedChange = vi.fn();
  const onToggleSyncHighlight = vi.fn();
  render(
    <PlayerBar
      duration={200}
      position={50}
      playing={false}
      onTogglePlay={onTogglePlay}
      onSeek={onSeek}
      onSpeedChange={onSpeedChange}
      syncHighlight={true}
      onToggleSyncHighlight={onToggleSyncHighlight}
      {...overrides}
    />
  );
  return { onTogglePlay, onSeek, onSpeedChange, onToggleSyncHighlight };
}

const slider = () =>
  screen.getByRole("slider", { name: "Position in recording" });

describe("PlayerBar", () => {
  it("is a region named Recording player", () => {
    setup();
    expect(
      screen.getByRole("region", { name: "Recording player" })
    ).toBeDefined();
  });

  it("names the button Play, or Pause while playing, and toggles", async () => {
    const { onTogglePlay } = setup();
    await userEvent.click(screen.getByRole("button", { name: /^play$/i }));
    expect(onTogglePlay).toHaveBeenCalledOnce();
  });

  it("says Pause while playing", () => {
    setup({ playing: true });
    expect(screen.getByRole("button", { name: /^pause$/i })).toBeDefined();
    expect(screen.queryByRole("button", { name: /^play$/i })).toBeNull();
  });

  it("names the skip buttons by what they show, so that what a voice user says reaches them (WCAG 2.5.3)", () => {
    setup();
    for (const name of ["Back 10 seconds", "Forward 10 seconds"]) {
      const button = screen.getByRole("button", { name });
      expect(button.textContent).toBe(name);
      expect(button.hasAttribute("aria-label")).toBe(false);
    }
  });

  it.each([
    [5, 200, "back", 0],
    [195, 200, "forward", 200],
    [0, 200, "back", 0],
    [200, 200, "forward", 200],
    [100, 200, "back", 90],
    [100, 200, "forward", 110],
  ])("skips from %s of %s %s to %s", async (position, duration, way, to) => {
    const { onSeek } = setup({ position, duration });
    await userEvent.click(
      screen.getByRole("button", {
        name: new RegExp(`^${way} 10 seconds$`, "i"),
      })
    );
    expect(onSeek).toHaveBeenCalledWith(to);
  });

  describe("the slider", () => {
    it("has a name, a range, a value and a spoken value", () => {
      setup({ duration: 9660, position: 760 });
      const s = slider();
      expect(s.getAttribute("tabindex")).toBe("0");
      expect(s.getAttribute("aria-valuemin")).toBe("0");
      expect(s.getAttribute("aria-valuemax")).toBe("9660");
      expect(s.getAttribute("aria-valuenow")).toBe("760");
      expect(s.getAttribute("aria-valuetext")).toBe("12:40 of 2:41:00");
    });

    it("keeps the value inside the range", () => {
      setup({ duration: 100, position: 140 });
      expect(slider().getAttribute("aria-valuenow")).toBe("100");
    });

    it.each([
      ["ArrowRight", 110],
      ["ArrowUp", 110],
      ["ArrowLeft", 90],
      ["ArrowDown", 90],
      ["PageUp", 160],
      ["PageDown", 40],
      ["Home", 0],
      ["End", 200],
    ])("%s goes to %s", async (key, to) => {
      const { onSeek } = setup({ position: 100, duration: 200 });
      slider().focus();
      await userEvent.keyboard(`{${key}}`);
      expect(onSeek).toHaveBeenCalledOnce();
      expect(onSeek).toHaveBeenCalledWith(to);
    });

    it("does not go past the end", async () => {
      const { onSeek } = setup({ position: 195, duration: 200 });
      slider().focus();
      await userEvent.keyboard("{PageUp}");
      expect(onSeek).toHaveBeenLastCalledWith(200);
    });

    it("does not go before the start", async () => {
      const { onSeek } = setup({ position: 5, duration: 200 });
      slider().focus();
      await userEvent.keyboard("{PageDown}");
      expect(onSeek).toHaveBeenLastCalledWith(0);
    });

    it("leaves other keys and keys with a modifier alone", async () => {
      const { onSeek } = setup();
      slider().focus();
      await userEvent.keyboard("a");
      await userEvent.keyboard("{Alt>}{ArrowLeft}{/Alt}");
      await userEvent.keyboard("{Control>}{ArrowRight}{/Control}");
      expect(onSeek).not.toHaveBeenCalled();
    });

    it("stops the page scrolling on a key it uses", () => {
      setup();
      const notCancelled = fireEvent.keyDown(slider(), { key: "PageDown" });
      expect(notCancelled).toBe(false);
    });

    it("seeks to the place clicked", () => {
      const { onSeek } = setup({ duration: 200 });
      vi.spyOn(slider(), "getBoundingClientRect").mockReturnValue({
        left: 0,
        width: 1000,
        top: 0,
        height: 24,
        right: 1000,
        bottom: 24,
        x: 0,
        y: 0,
        toJSON() {
          return this;
        },
      });
      fireEvent.click(slider(), { clientX: 500 });
      expect(onSeek).toHaveBeenCalledWith(100);
    });

    it("has no waveform: no drawn bars, only a progress track", () => {
      setup();
      // The live bar drew 80 decorative bars; here the slider holds the track and the thumb.
      expect(slider().querySelectorAll("*").length).toBeLessThan(6);
    });
  });

  it("shows the time as text a screen reader skips, the slider speaking it instead", () => {
    setup({ duration: 200, position: 50 });
    const time = screen.getByText("0:50 / 3:20");
    expect(time.getAttribute("aria-hidden")).toBe("true");
  });

  it("offers the speeds 0.5×, 1×, 1.5× and 2×, and reports a change", async () => {
    const { onSpeedChange } = setup();
    const select = screen.getByLabelText("Playback speed") as HTMLSelectElement;
    expect(Array.from(select.options).map((o) => o.text)).toEqual([
      "0.5×",
      "1×",
      "1.5×",
      "2×",
    ]);
    expect(select.value).toBe("1");
    await userEvent.selectOptions(select, "1.5");
    expect(onSpeedChange).toHaveBeenCalledWith(1.5);
  });

  describe("Highlight words with audio", () => {
    it("is a checkbox that shows the choice", () => {
      setup({ syncHighlight: true });
      const box = screen.getByRole("checkbox", {
        name: "Highlight words with audio",
      }) as HTMLInputElement;
      expect(box.checked).toBe(true);
    });

    it("is unchecked when off, and toggles on a click of the box or its words", async () => {
      const { onToggleSyncHighlight } = setup({ syncHighlight: false });
      const box = screen.getByRole("checkbox", {
        name: "Highlight words with audio",
      }) as HTMLInputElement;
      expect(box.checked).toBe(false);
      await userEvent.click(box);
      await userEvent.click(screen.getByText("Highlight words with audio"));
      expect(onToggleSyncHighlight).toHaveBeenCalledTimes(2);
    });

    it("is at least 24 px high to hit", () => {
      setup();
      const label = screen
        .getByRole("checkbox", { name: "Highlight words with audio" })
        .closest("label");
      expect(label?.className).toContain("min-h-6");
    });
  });
});
