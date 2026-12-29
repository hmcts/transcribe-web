import { act, renderHook, waitFor } from "@testing-library/react";
import type React from "react";
import { describe, expect, it, vi } from "vitest";

vi.mock("@/lib/database", () => ({
  getCurrentUser: vi.fn(),
  updateCurrentUser: vi.fn(),
}));

import { getCurrentUser, updateCurrentUser } from "@/lib/database";
import {
  UserSettingsProvider,
  useUserSettings,
} from "@/providers/user-settings";

function wrapper({ children }: { children: React.ReactNode }) {
  return <UserSettingsProvider>{children}</UserSettingsProvider>;
}

describe("useUserSettings", () => {
  it("throws when used outside UserSettingsProvider", () => {
    expect(() => renderHook(() => useUserSettings())).toThrow(
      "useUserSettings must be used within a UserSettingsProvider"
    );
  });
});

describe("UserSettingsProvider", () => {
  it("starts with loading true and null user", () => {
    vi.mocked(getCurrentUser).mockReturnValue(
      new Promise((_resolve) => {
        /* never resolves */
      })
    );
    const { result } = renderHook(() => useUserSettings(), { wrapper });
    expect(result.current.loading).toBe(true);
    expect(result.current.user).toBeNull();
  });

  it("loads user on mount and sets loading false", async () => {
    const user = { id: "u1", email: "test@example.com" } as any;
    vi.mocked(getCurrentUser).mockResolvedValue(user);

    const { result } = renderHook(() => useUserSettings(), { wrapper });
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.user).toEqual(user);
  });

  it("handles null user when getCurrentUser returns null", async () => {
    vi.mocked(getCurrentUser).mockResolvedValue(null);

    const { result } = renderHook(() => useUserSettings(), { wrapper });
    await waitFor(() => expect(result.current.loading).toBe(false));
    expect(result.current.user).toBeNull();
  });

  it("updateUserSettings calls API and updates user state", async () => {
    const initial = { id: "u1", email: "old@example.com" } as any;
    const updated = { id: "u1", email: "new@example.com" } as any;
    vi.mocked(getCurrentUser).mockResolvedValue(initial);
    vi.mocked(updateCurrentUser).mockResolvedValue(updated);

    const { result } = renderHook(() => useUserSettings(), { wrapper });
    await waitFor(() => expect(result.current.loading).toBe(false));

    await act(async () => {
      await result.current.updateUserSettings({ email: "new@example.com" });
    });

    expect(updateCurrentUser).toHaveBeenCalledWith({
      email: "new@example.com",
    });
    expect(result.current.user).toEqual(updated);
  });

  it("keeps the user, and says so, when a change is not saved", async () => {
    const initial = { id: "u1", email: "judge@example.com" } as any;
    vi.mocked(getCurrentUser).mockResolvedValue(initial);
    vi.mocked(updateCurrentUser).mockResolvedValue(null);

    const { result } = renderHook(() => useUserSettings(), { wrapper });
    await waitFor(() => expect(result.current.loading).toBe(false));

    await act(async () => {
      await expect(
        result.current.updateUserSettings({ preferred_name: "HHJ Smith" })
      ).rejects.toThrow("Your details could not be saved. Try again.");
    });
    expect(result.current.user).toEqual(initial);
    expect(result.current.loading).toBe(false);
  });

  it("reads the settings again when the tab is shown, as another tab may have changed them", async () => {
    const before = {
      id: "u1",
      email: "judge@example.com",
      preferred_name: null,
    } as any;
    const after = { ...before, preferred_name: "HHJ Smith" };
    vi.mocked(getCurrentUser).mockReset();
    vi.mocked(getCurrentUser).mockResolvedValueOnce(before);

    const { result } = renderHook(() => useUserSettings(), { wrapper });
    await waitFor(() => expect(result.current.user).toEqual(before));

    vi.mocked(getCurrentUser).mockResolvedValueOnce(after);
    Object.defineProperty(document, "visibilityState", {
      value: "visible",
      configurable: true,
    });
    await act(async () => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await waitFor(() => expect(result.current.user).toEqual(after));

    // A read that fails keeps what was loaded.
    vi.mocked(getCurrentUser).mockResolvedValueOnce(null);
    await act(async () => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    expect(result.current.user).toEqual(after);
  });

  it("never lets a slow read put back older details over a newer read or a save", async () => {
    const loaded = {
      id: "u1",
      email: "judge@example.com",
      preferred_name: "Old",
    } as any;
    vi.mocked(getCurrentUser).mockReset();
    vi.mocked(getCurrentUser).mockResolvedValueOnce(loaded);
    const { result } = renderHook(() => useUserSettings(), { wrapper });
    await waitFor(() => expect(result.current.user).toEqual(loaded));
    Object.defineProperty(document, "visibilityState", {
      value: "visible",
      configurable: true,
    });

    // Two reads, the first slower: it ends last, with what it read before.
    let endFirst: (u: any) => void = () => undefined;
    vi.mocked(getCurrentUser)
      .mockImplementationOnce(
        () =>
          new Promise((resolve) => {
            endFirst = resolve;
          })
      )
      .mockResolvedValueOnce({ ...loaded, preferred_name: "Newer" });
    await act(async () => {
      document.dispatchEvent(new Event("visibilitychange"));
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await waitFor(() =>
      expect(result.current.user?.preferred_name).toBe("Newer")
    );
    await act(async () => endFirst({ ...loaded, preferred_name: "Old" }));
    expect(result.current.user?.preferred_name).toBe("Newer");

    // A read under way when a save is made ends after it: the save stands.
    let endRead: (u: any) => void = () => undefined;
    vi.mocked(getCurrentUser).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          endRead = resolve;
        })
    );
    vi.mocked(updateCurrentUser).mockResolvedValueOnce({
      ...loaded,
      preferred_name: "Saved",
    });
    await act(async () => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await act(async () => {
      await result.current.updateUserSettings({ preferred_name: "Saved" });
    });
    await act(async () => endRead({ ...loaded, preferred_name: "Newer" }));
    expect(result.current.user?.preferred_name).toBe("Saved");
  });

  it("uses a save made in another tab of the same user at once, and ignores another user's", async () => {
    const judge = {
      id: "u1",
      email: "judge@example.com",
      preferred_name: null,
    } as any;
    vi.mocked(getCurrentUser).mockReset();
    vi.mocked(getCurrentUser).mockResolvedValue(judge);
    // This tab, and the tab Your details opened in.
    const here = renderHook(() => useUserSettings(), { wrapper });
    const there = renderHook(() => useUserSettings(), { wrapper });
    await waitFor(() => expect(here.result.current.user).toEqual(judge));
    await waitFor(() => expect(there.result.current.user).toEqual(judge));

    vi.mocked(updateCurrentUser).mockResolvedValueOnce({
      ...judge,
      preferred_name: "HHJ Smith",
    });
    await act(async () => {
      await there.result.current.updateUserSettings({
        preferred_name: "HHJ Smith",
      });
    });
    await waitFor(() =>
      expect(here.result.current.user?.preferred_name).toBe("HHJ Smith")
    );

    const other = new BroadcastChannel("benchnotes.user-settings");
    other.postMessage({
      user: { id: "u2", email: "other@example.com", preferred_name: "X" },
    });
    other.close();
    await new Promise((resolve) => setTimeout(resolve, 50));
    expect(here.result.current.user?.id).toBe("u1");
    here.unmount();
    there.unmount();
  });

  it("keeps another user signed in while a save was under way", async () => {
    const first = {
      id: "u1",
      email: "judge@example.com",
      preferred_name: null,
    } as any;
    const second = {
      id: "u2",
      email: "other@example.com",
      preferred_name: null,
    } as any;
    vi.mocked(getCurrentUser).mockReset();
    vi.mocked(getCurrentUser).mockResolvedValueOnce(first);
    const { result } = renderHook(() => useUserSettings(), { wrapper });
    await waitFor(() => expect(result.current.user).toEqual(first));
    Object.defineProperty(document, "visibilityState", {
      value: "visible",
      configurable: true,
    });

    let endSave: (u: any) => void = () => undefined;
    vi.mocked(updateCurrentUser).mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          endSave = resolve;
        })
    );
    let saving: Promise<unknown> = Promise.resolve();
    act(() => {
      saving = result.current.updateUserSettings({
        preferred_name: "HHJ Smith",
      });
    });
    // Someone else signs in on the browser meanwhile.
    vi.mocked(getCurrentUser).mockResolvedValueOnce(second);
    await act(async () => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await waitFor(() => expect(result.current.user?.id).toBe("u2"));

    await act(async () => {
      endSave({ ...first, preferred_name: "HHJ Smith" });
      await saving;
    });
    expect(result.current.user?.id).toBe("u2");
  });
});
