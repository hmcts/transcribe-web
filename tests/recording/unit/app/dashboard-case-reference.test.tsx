import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import DashboardPage from "@/app/recording/page";

// DIAAT-459: a new recording's case reference is asked for whether
// multi_day_hearings is on or off, and travels URL-encoded in a header.

vi.mock("@/providers/runtime-flags", async (importOriginal) => ({
  ...(await importOriginal<typeof import("@/providers/runtime-flags")>()),
  useMultiDayHearings: () => false,
}));
vi.mock("next/navigation", () => ({ useRouter: () => ({ push: vi.fn() }) }));
vi.mock("@/lib/toast", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
vi.mock("@/lib/recording/audio-duration", () => ({
  readAudioDurationSeconds: vi.fn().mockResolvedValue(undefined),
}));

const RECORDED =
  "audiostream0000_ABC1-000-1234567-2024_2026-12-01-14.05.30.000-UTC_0.mp4";

let fetchMock: ReturnType<typeof vi.fn>;

beforeEach(() => {
  fetchMock = vi.fn((_url: string, init?: RequestInit) =>
    Promise.resolve(
      init?.method === "POST"
        ? {
            ok: true,
            status: 201,
            json: () => Promise.resolve({ job: { id: "j" } }),
          }
        : {
            ok: true,
            status: 200,
            json: () => Promise.resolve({ hearings: [] }),
          }
    )
  );
  vi.stubGlobal("fetch", fetchMock);
});

const posted = () =>
  fetchMock.mock.calls.filter(([, init]) => init?.method === "POST");

describe("uploading a recording with multi_day_hearings off", () => {
  it("sends the case reference typed over the one filled in", async () => {
    const user = userEvent.setup();
    render(<DashboardPage />);

    await user.upload(
      screen.getByLabelText("Audio file input"),
      new File(["bytes"], RECORDED, { type: "video/mp4" })
    );
    const field = screen.getByLabelText("Case reference") as HTMLInputElement;
    expect(field.value).toBe("1234567/2024");
    expect(screen.queryByLabelText("Date of the hearing")).toBeNull();
    await user.clear(field);
    await user.type(field, "Llys – 1234567/2024");
    await user.click(
      screen.getByRole("button", { name: /transcribe a recording/i })
    );

    await waitFor(() => expect(posted()).toHaveLength(1));
    const [, init] = posted()[0] as [string, RequestInit];
    expect(init.headers).toMatchObject({
      "X-Case-Reference": encodeURIComponent("Llys – 1234567/2024"),
    });
  });

  it("does not upload without one", async () => {
    const user = userEvent.setup();
    render(<DashboardPage />);

    await user.upload(
      screen.getByLabelText("Audio file input"),
      new File(["bytes"], RECORDED, { type: "video/mp4" })
    );
    await user.clear(screen.getByLabelText("Case reference"));
    await user.click(
      screen.getByRole("button", { name: /transcribe a recording/i })
    );

    expect(await screen.findByText("Enter a case reference")).toBeDefined();
    expect(posted()).toHaveLength(0);
  });
});
