import { render, screen, waitFor } from "@testing-library/react";
import userEvent from "@testing-library/user-event";
import { beforeEach, describe, expect, it, vi } from "vitest";
import YourDetailsPage from "@/app/your-details/page";
import { PreferredNamePrompt } from "@/components/account/preferred-name-prompt";

// How the judge's name appears on hearing documents: Your details, and the
// question asked the first time they record.

vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));
const settings = vi.hoisted(() => ({
  user: null as { id?: string; email: string; preferred_name?: string | null } | null,
  loading: false,
  update: vi.fn(),
}));
vi.mock("@/providers/user-settings", () => ({
  useUserSettings: () => ({
    user: settings.user,
    loading: settings.loading,
    updateUserSettings: settings.update,
  }),
}));

import { toast } from "sonner";

const EMAIL = "DDJ.Gareth.McMahon@ejudiciary.net";

beforeEach(() => {
  settings.user = { id: "u1", email: EMAIL, preferred_name: null };
  settings.loading = false;
  settings.update.mockReset();
  settings.update.mockImplementation(async (updates: { preferred_name: string }) => {
    settings.user = { email: EMAIL, ...settings.user, ...updates };
    return settings.user;
  });
  vi.mocked(toast.success).mockClear();
  vi.mocked(toast.error).mockClear();
  window.sessionStorage.clear();
});

describe("Your details", () => {
  it("starts with the name from their email until they have saved one", () => {
    render(<YourDetailsPage />);
    expect(screen.getByRole("heading", { name: "Your details" })).toBeTruthy();
    expect(
      (screen.getByLabelText("Name on hearing documents") as HTMLInputElement).value
    ).toBe("G McMahon");
    expect(screen.getByText(/documents already made do not change/)).toBeTruthy();
  });

  it("shows the saved name, and saves a change tidied to one line", async () => {
    settings.user = { id: "u1", email: EMAIL, preferred_name: "G McMahon" };
    const user = userEvent.setup();
    render(<YourDetailsPage />);
    const name = screen.getByLabelText("Name on hearing documents") as HTMLInputElement;
    expect(name.value).toBe("G McMahon");

    await user.clear(name);
    await user.type(name, "  District Judge   Gareth McMahon ");
    await user.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() =>
      expect(settings.update).toHaveBeenCalledWith({
        preferred_name: "District Judge Gareth McMahon",
      })
    );
    expect(toast.success).toHaveBeenCalledWith(
      "Saved. Your hearings will show your name as District Judge Gareth McMahon."
    );
    expect(name.value).toBe("District Judge Gareth McMahon");
  });

  it("will not save a blank name, and says why", async () => {
    const user = userEvent.setup();
    render(<YourDetailsPage />);
    const name = screen.getByLabelText("Name on hearing documents");
    await user.clear(name);
    await user.click(screen.getByRole("button", { name: "Save" }));

    expect(screen.getByText("Enter the name to show on hearing documents.")).toBeTruthy();
    expect(name.getAttribute("aria-invalid")).toBe("true");
    expect(settings.update).not.toHaveBeenCalled();
  });

  it("says so when the name could not be saved", async () => {
    settings.update.mockRejectedValue(new Error("Your details could not be saved. Try again."));
    const user = userEvent.setup();
    render(<YourDetailsPage />);
    await user.click(screen.getByRole("button", { name: "Save" }));

    await waitFor(() =>
      expect(toast.error).toHaveBeenCalledWith("Your details could not be saved. Try again.")
    );
  });

  it("says so when their details could not be loaded", () => {
    settings.user = null;
    render(<YourDetailsPage />);
    expect(screen.getByRole("alert").textContent).toMatch(/could not be loaded/);
  });
});

describe("the question the first time they record", () => {
  it("asks a judge who has not saved a name, starting with the one from their email", async () => {
    const user = userEvent.setup();
    render(<PreferredNamePrompt />);

    const dialog = await screen.findByRole("dialog", { name: "How should your name appear?" });
    const name = screen.getByLabelText("Name on hearing documents") as HTMLInputElement;
    expect(name.value).toBe("G McMahon");
    expect(dialog.textContent).toMatch(/change it later in Your details/);

    await user.clear(name);
    await user.type(name, "DJ McMahon");
    await user.click(screen.getByRole("button", { name: "Save my name" }));

    await waitFor(() =>
      expect(settings.update).toHaveBeenCalledWith({ preferred_name: "DJ McMahon" })
    );
    await waitFor(() => expect(screen.queryByRole("dialog")).toBeNull());
  });

  it("is not asked of a judge who has saved a name, nor by an API that does not know the setting", () => {
    settings.user = { id: "u1", email: EMAIL, preferred_name: "DJ McMahon" };
    const { unmount } = render(<PreferredNamePrompt />);
    expect(screen.queryByRole("dialog")).toBeNull();
    unmount();

    settings.user = { id: "u1", email: EMAIL };
    render(<PreferredNamePrompt />);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("can be put off: not asked again in this session, and nothing saved", async () => {
    const user = userEvent.setup();
    const { unmount } = render(<PreferredNamePrompt />);
    await user.click(await screen.findByRole("button", { name: "Not now" }));

    expect(screen.queryByRole("dialog")).toBeNull();
    expect(settings.update).not.toHaveBeenCalled();
    unmount();
    render(<PreferredNamePrompt />);
    expect(screen.queryByRole("dialog")).toBeNull();
  });

  it("puts it off for that user only: someone else signing in on the browser is asked", async () => {
    const user = userEvent.setup();
    const { unmount } = render(<PreferredNamePrompt />);
    await user.click(await screen.findByRole("button", { name: "Not now" }));
    unmount();

    settings.user = { id: "u2", email: "Tribunal.Judge.Jones@ejudiciary.net", preferred_name: null };
    render(<PreferredNamePrompt />);
    expect(await screen.findByRole("dialog", { name: "How should your name appear?" })).toBeTruthy();
  });

  it("starts again for another user signed in while it is open, never with the first one's name", async () => {
    const { rerender } = render(<PreferredNamePrompt />);
    expect(
      ((await screen.findByLabelText("Name on hearing documents")) as HTMLInputElement).value
    ).toBe("G McMahon");

    settings.user = { id: "u2", email: "Tribunal.Judge.Jones@ejudiciary.net", preferred_name: null };
    rerender(<PreferredNamePrompt />);

    expect(
      (screen.getByLabelText("Name on hearing documents") as HTMLInputElement).value
    ).not.toBe("G McMahon");
  });
});
