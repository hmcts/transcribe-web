import { render, screen, waitFor } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { type ApiResponse, apiClient } from "@/lib/api-client";
import { usePreContextRedesign } from "@/lib/flags/pre-context-flags";

// DIAAT-547: screens drawn above RuntimeFlagsProvider (picker, no access,
// deactivated, could not load) read one flag with one call to GET /api/flags.

vi.mock("@/lib/api-client", () => ({ apiClient: { request: vi.fn() } }));
const request = vi.mocked(apiClient.request);

function Probe({ name, signedIn }: { name: string; signedIn: boolean }) {
  return (
    <p>{`${name} ${usePreContextRedesign(name, signedIn) ? "on" : "off"}`}</p>
  );
}

const hasBn = () => document.documentElement.classList.contains("bn");

beforeEach(() => request.mockReset());
afterEach(() => {
  vi.unstubAllEnvs();
  document.documentElement.className = "";
});

describe("usePreContextRedesign", () => {
  it("is the deploy default and reads nothing while signed out", async () => {
    vi.stubEnv("NEXT_PUBLIC_REDESIGN", "true");
    render(<Probe name="redesign_front_door" signedIn={false} />);
    expect(screen.getByText("redesign_front_door on")).toBeTruthy();
    await Promise.resolve();
    expect(request).not.toHaveBeenCalled();
  });

  it("is off with no flag set anywhere, signed in or not", async () => {
    request.mockResolvedValue({ data: { dictation_enabled: true } });
    render(<Probe name="redesign_front_door" signedIn />);
    expect(screen.getByText("redesign_front_door off")).toBeTruthy();
    await waitFor(() => expect(request).toHaveBeenCalledTimes(1));
    expect(screen.getByText("redesign_front_door off")).toBeTruthy();
  });

  it("reads the flags once when signed in, and follows the API", async () => {
    request.mockResolvedValue({
      data: { dictation_enabled: true, redesign_front_door: true },
    });
    const { rerender } = render(<Probe name="redesign_front_door" signedIn />);
    expect(screen.getByText("redesign_front_door off")).toBeTruthy();
    expect(await screen.findByText("redesign_front_door on")).toBeTruthy();
    expect(request).toHaveBeenCalledTimes(1);
    expect(request).toHaveBeenCalledWith(
      "/flags",
      expect.objectContaining({ method: "GET" })
    );

    rerender(<Probe name="redesign_front_door" signedIn />);
    expect(request).toHaveBeenCalledTimes(1);
  });

  it("the API's false beats a deploy default of true", async () => {
    vi.stubEnv("NEXT_PUBLIC_REDESIGN", "true");
    request.mockResolvedValue({
      data: { dictation_enabled: true, redesign_front_door: false },
    });
    render(<Probe name="redesign_front_door" signedIn />);
    expect(await screen.findByText("redesign_front_door off")).toBeTruthy();
  });

  it("keeps the deploy default when the flags cannot be read", async () => {
    vi.stubEnv("NEXT_PUBLIC_REDESIGN", "true");
    request.mockResolvedValue({ error: "down", status: 503 });
    render(<Probe name="redesign_front_door" signedIn />);
    await waitFor(() => expect(request).toHaveBeenCalled());
    expect(screen.getByText("redesign_front_door on")).toBeTruthy();
  });

  it("goes back to the default when the user signs out, whatever was read", async () => {
    request.mockResolvedValue({
      data: { dictation_enabled: true, redesign_front_door: true },
    });
    const { rerender } = render(<Probe name="redesign_front_door" signedIn />);
    expect(await screen.findByText("redesign_front_door on")).toBeTruthy();
    rerender(<Probe name="redesign_front_door" signedIn={false} />);
    expect(screen.getByText("redesign_front_door off")).toBeTruthy();
  });

  it("ignores an answer that arrives after it was unmounted", async () => {
    let answer: (value: ApiResponse<unknown>) => void = () => undefined;
    request.mockReturnValue(
      new Promise<ApiResponse<unknown>>((resolve) => {
        answer = resolve;
      })
    );
    const errors = vi
      .spyOn(console, "error")
      .mockImplementation(() => undefined);
    const { unmount } = render(<Probe name="redesign_front_door" signedIn />);
    unmount();
    answer({ data: { dictation_enabled: true, redesign_front_door: true } });
    await Promise.resolve();
    expect(errors).not.toHaveBeenCalled();
    errors.mockRestore();
  });
});

describe("usePreContextRedesign and the bn class on <html>", () => {
  it("sets bn for redesign_shell when the runtime flag is on and the default is off", async () => {
    request.mockResolvedValue({
      data: { dictation_enabled: true, redesign_shell: true },
    });
    render(<Probe name="redesign_shell" signedIn />);
    expect(hasBn()).toBe(false);
    await waitFor(() => expect(hasBn()).toBe(true));
  });

  it("removes bn when the runtime flag is off and the default is on", async () => {
    vi.stubEnv("NEXT_PUBLIC_REDESIGN", "true");
    document.documentElement.classList.add("bn");
    request.mockResolvedValue({
      data: { dictation_enabled: true, redesign_shell: false },
    });
    render(<Probe name="redesign_shell" signedIn />);
    expect(hasBn()).toBe(true);
    await waitFor(() => expect(hasBn()).toBe(false));
  });

  it("follows the deploy default while signed out", () => {
    vi.stubEnv("NEXT_PUBLIC_REDESIGN", "true");
    render(<Probe name="redesign_shell" signedIn={false} />);
    expect(hasBn()).toBe(true);
  });

  it("leaves bn alone for any other flag (the picker has its own scope)", async () => {
    request.mockResolvedValue({
      data: { dictation_enabled: true, redesign_front_door: true },
    });
    render(<Probe name="redesign_front_door" signedIn />);
    expect(await screen.findByText("redesign_front_door on")).toBeTruthy();
    expect(hasBn()).toBe(false);
  });
});
