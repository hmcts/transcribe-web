import { act, render, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import AnimatedMicrophone, {
  useMicrophoneLevel,
} from "@/components/audio/animated-microphone";

describe("AnimatedMicrophone", () => {
  it("renders an SVG element", () => {
    const { container } = render(<AnimatedMicrophone />);
    expect(container.querySelector("svg")).toBeTruthy();
  });

  it("applies the given size to width and height", () => {
    const { container } = render(<AnimatedMicrophone size={64} />);
    const svg = container.querySelector("svg") as SVGElement;
    expect(svg.getAttribute("width")).toBe("64");
    expect(svg.getAttribute("height")).toBe("64");
  });

  it("shows strike-through lines when inactive", () => {
    const { container } = render(<AnimatedMicrophone isActive={false} />);
    const lines = container.querySelectorAll("line");
    expect(lines.length).toBe(2);
  });

  it("does not show strike-through lines when active", () => {
    const { container } = render(<AnimatedMicrophone isActive={true} />);
    const lines = container.querySelectorAll("line");
    expect(lines.length).toBe(0);
  });

  it("renders the mic outline path", () => {
    const { container } = render(<AnimatedMicrophone />);
    const paths = container.querySelectorAll("path");
    expect(paths.length).toBeGreaterThan(0);
  });

  it("uses a clipPath for the fill rects", () => {
    const { container } = render(<AnimatedMicrophone />);
    expect(container.querySelector("clipPath")).toBeTruthy();
  });

  it("applies a custom className to the SVG", () => {
    const { container } = render(<AnimatedMicrophone className="my-class" />);
    expect(container.querySelector("svg")?.className.baseVal).toContain(
      "my-class"
    );
  });
});

describe("useMicrophoneLevel (the dictation dock's meter, DIAAT-547)", () => {
  const stopped = vi.fn();
  const frames: (() => void)[] = [];
  let level = 0.1; // rms: (0.1 - 0.03) / (0.08 - 0.03) clamps to 1

  function Probe({
    active,
    onLevel,
  }: {
    active: boolean;
    onLevel: (level: number) => void;
  }) {
    useMicrophoneLevel(active, onLevel);
    return null;
  }

  beforeEach(() => {
    stopped.mockClear();
    frames.length = 0;
    level = 0.1;
    Object.defineProperty(navigator, "mediaDevices", {
      configurable: true,
      value: {
        getUserMedia: vi.fn().mockResolvedValue({
          getTracks: () => [{ stop: stopped }],
        }),
      },
    });
    (window as any).AudioContext = class {
      createMediaStreamSource() {
        return { connect: vi.fn() };
      }
      createAnalyser() {
        return {
          fftSize: 0,
          getFloatTimeDomainData: (data: Float32Array) => data.fill(level),
        };
      }
      close() {
        return Promise.resolve();
      }
    };
    vi.stubGlobal("requestAnimationFrame", (cb: () => void) => {
      frames.push(cb);
      return frames.length;
    });
    vi.stubGlobal("cancelAnimationFrame", vi.fn());
  });
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("reports the loudness of each frame from 0 to 1, and closes the microphone when it stops", async () => {
    const onLevel = vi.fn();
    const { rerender } = render(<Probe active onLevel={onLevel} />);
    await waitFor(() => expect(onLevel).toHaveBeenCalledTimes(1));
    expect(onLevel).toHaveBeenLastCalledWith(1);

    level = 0.03; // at the floor
    frames.shift()?.();
    expect(onLevel).toHaveBeenLastCalledWith(0);

    rerender(<Probe active={false} onLevel={onLevel} />);
    expect(stopped).toHaveBeenCalledTimes(1);
  });

  it("opens nothing while not active", () => {
    render(<Probe active={false} onLevel={vi.fn()} />);
    expect(navigator.mediaDevices.getUserMedia).not.toHaveBeenCalled();
  });

  it("does not keep the microphone if it stopped while the browser was asking", async () => {
    let grant: (stream: unknown) => void = () => undefined;
    (
      navigator.mediaDevices.getUserMedia as ReturnType<typeof vi.fn>
    ).mockReturnValue(new Promise((resolve) => (grant = resolve)));
    const onLevel = vi.fn();
    const { unmount } = render(<Probe active onLevel={onLevel} />);
    unmount();
    await act(async () => {
      grant({ getTracks: () => [{ stop: stopped }] });
    });
    expect(stopped).toHaveBeenCalledTimes(1);
    expect(onLevel).not.toHaveBeenCalled();
  });

  it("calls the latest onLevel", async () => {
    const first = vi.fn();
    const second = vi.fn();
    const { rerender } = render(<Probe active onLevel={first} />);
    await waitFor(() => expect(first).toHaveBeenCalledTimes(1));
    rerender(<Probe active onLevel={second} />);
    frames.shift()?.();
    expect(second).toHaveBeenCalledTimes(1);
    expect(first).toHaveBeenCalledTimes(1);
  });
});
