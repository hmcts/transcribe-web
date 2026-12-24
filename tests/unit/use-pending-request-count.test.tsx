import {
  act,
  render,
  renderHook,
  screen,
  waitFor,
} from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { MeResponse } from "@/lib/access/types";
import { ME } from "../access-helpers";

// S-6.1 third criterion, M-1: the number of waiting access requests beside Manage in the bar.

let mockPersona: MeResponse = ME.jurisdictionAdministrator;
const mockFetchPending = vi.fn();

vi.mock("@/providers/access", async () =>
  (await import("../access-helpers")).mockAccessModule(() => mockPersona)
);
vi.mock("@/lib/admin-access-requests-api", () => ({
  fetchPendingRequests: (...args: unknown[]) => mockFetchPending(...args),
}));
vi.mock("next/navigation", () => ({ usePathname: () => "/" }));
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
vi.mock("@/providers/jurisdiction", async () =>
  (await import("../jurisdiction-helpers")).mockJurisdictionModule("IAC")
);
vi.mock("@/providers/transcripts", () => ({
  useTranscripts: () => ({
    isRecording: false,
    selectedRecordingMode: null,
    isProcessingTranscription: false,
  }),
}));
vi.mock("@/providers/runtime-flags", () => ({
  useDictationEnabled: () => true,
  useRedesignFlag: () => false,
}));

import { NavLinks } from "@/components/shell/nav-links";
import {
  notifyRequestsChanged,
  REQUESTS_CHANGED_EVENT,
  usePendingRequestCount,
} from "@/hooks/use-pending-request-count";

const requests = (n: number) =>
  Array.from({ length: n }, (_, i) => ({ id: `r${i}` }));

function setVisibility(state: "visible" | "hidden") {
  Object.defineProperty(document, "visibilityState", {
    configurable: true,
    get: () => state,
  });
}

beforeEach(() => {
  mockPersona = ME.jurisdictionAdministrator;
  mockFetchPending.mockReset();
  setVisibility("visible");
});

afterEach(() => {
  setVisibility("visible");
});

describe("usePendingRequestCount", () => {
  it("counts the requests the API returns for someone who may approve", async () => {
    mockFetchPending.mockResolvedValue(requests(3));
    const { result } = renderHook(() => usePendingRequestCount());
    expect(result.current).toBeNull();
    await waitFor(() => expect(result.current).toBe(3));
    expect(mockFetchPending).toHaveBeenCalledTimes(1);
  });

  it("is 0 (not null) when nothing is waiting", async () => {
    mockFetchPending.mockResolvedValue([]);
    const { result } = renderHook(() => usePendingRequestCount());
    await waitFor(() => expect(result.current).toBe(0));
  });

  it.each([
    ["a judge", ME.judge],
    ["a legal text manager", ME.legalTextManager],
    ["a jurisdiction super administrator", ME.jurisdictionSuperAdministrator],
    ["a system administrator with no jurisdiction", ME.sysadminOnly],
  ])("does nothing for %s: null, and the API is not called", async (_who, persona) => {
    mockPersona = persona;
    mockFetchPending.mockResolvedValue(requests(4));
    const { result } = renderHook(() => usePendingRequestCount());
    await act(async () => {
      notifyRequestsChanged();
      document.dispatchEvent(new Event("visibilitychange"));
    });
    expect(result.current).toBeNull();
    expect(mockFetchPending).not.toHaveBeenCalled();
  });

  it("does nothing when told not to (the caller has the number already)", async () => {
    mockFetchPending.mockResolvedValue(requests(2));
    const { result } = renderHook(() =>
      usePendingRequestCount({ enabled: false })
    );
    await act(async () => {
      notifyRequestsChanged();
    });
    expect(result.current).toBeNull();
    expect(mockFetchPending).not.toHaveBeenCalled();
  });

  it("reads again when the tab becomes visible, and not when it is hidden", async () => {
    mockFetchPending.mockResolvedValueOnce(requests(1));
    const { result } = renderHook(() => usePendingRequestCount());
    await waitFor(() => expect(result.current).toBe(1));

    mockFetchPending.mockResolvedValueOnce(requests(5));
    setVisibility("hidden");
    await act(async () => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    expect(mockFetchPending).toHaveBeenCalledTimes(1);

    setVisibility("visible");
    await act(async () => {
      document.dispatchEvent(new Event("visibilitychange"));
    });
    await waitFor(() => expect(result.current).toBe(5));
  });

  it("reads again on manage:requests-changed", async () => {
    mockFetchPending.mockResolvedValueOnce(requests(2));
    const { result } = renderHook(() => usePendingRequestCount());
    await waitFor(() => expect(result.current).toBe(2));

    mockFetchPending.mockResolvedValueOnce(requests(1));
    await act(async () => {
      window.dispatchEvent(new Event(REQUESTS_CHANGED_EVENT));
    });
    await waitFor(() => expect(result.current).toBe(1));
    expect(REQUESTS_CHANGED_EVENT).toBe("manage:requests-changed");
  });

  it("reads again after the working jurisdiction changes", async () => {
    mockFetchPending.mockResolvedValueOnce(requests(2));
    const { result, rerender } = renderHook(() => usePendingRequestCount());
    await waitFor(() => expect(result.current).toBe(2));

    mockPersona = {
      ...ME.jurisdictionAdministrator,
      active: ME.jurisdictionAdministrator.active
        ? {
            ...ME.jurisdictionAdministrator.active,
            jurisdiction: { code: "ET", name: "Employment Tribunal" },
          }
        : null,
    };
    mockFetchPending.mockResolvedValueOnce(requests(7));
    rerender();
    await waitFor(() => expect(result.current).toBe(7));
    expect(mockFetchPending).toHaveBeenCalledTimes(2);
  });

  it("keeps the last number when a read fails, and shows nothing if there was none", async () => {
    mockFetchPending.mockRejectedValueOnce(new Error("down"));
    const first = renderHook(() => usePendingRequestCount());
    await act(async () => {
      await Promise.resolve();
    });
    expect(first.result.current).toBeNull();
    first.unmount();

    mockFetchPending.mockResolvedValueOnce(requests(4));
    const { result } = renderHook(() => usePendingRequestCount());
    await waitFor(() => expect(result.current).toBe(4));

    mockFetchPending.mockRejectedValueOnce(new Error("down"));
    await act(async () => {
      notifyRequestsChanged();
    });
    expect(mockFetchPending).toHaveBeenCalledTimes(3);
    expect(result.current).toBe(4);
  });

  it("lets only the latest read set the number", async () => {
    let resolveSlow: (v: unknown[]) => void = () => undefined;
    mockFetchPending.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveSlow = resolve;
        })
    );
    const { result } = renderHook(() => usePendingRequestCount());
    // A second read starts after the first one was settled elsewhere: the first answer is stale.
    mockFetchPending.mockResolvedValueOnce(requests(9));
    resolveSlow(requests(1));
    await waitFor(() => expect(result.current).not.toBeNull());
    await act(async () => {
      notifyRequestsChanged();
    });
    await waitFor(() => expect(result.current).toBe(9));
  });

  it("does not hand a read that is under way for one context to another (key by jurisdiction and role)", async () => {
    let resolveFirst: (v: unknown[]) => void = () => undefined;
    mockFetchPending.mockImplementationOnce(
      () =>
        new Promise((resolve) => {
          resolveFirst = resolve;
        })
    );
    const { result, rerender } = renderHook(() => usePendingRequestCount());
    await waitFor(() => expect(mockFetchPending).toHaveBeenCalledTimes(1));

    // The person switches jurisdiction while the first read is still under way.
    mockPersona = {
      ...ME.jurisdictionAdministrator,
      active: ME.jurisdictionAdministrator.active
        ? {
            ...ME.jurisdictionAdministrator.active,
            jurisdiction: { code: "ET", name: "Employment Tribunal" },
          }
        : null,
    };
    mockFetchPending.mockResolvedValueOnce(requests(7));
    rerender();
    // A new read is made for the new context; it does not join the old one.
    await waitFor(() => expect(mockFetchPending).toHaveBeenCalledTimes(2));
    await waitFor(() => expect(result.current).toBe(7));

    // The old context's answer arrives late and is not shown.
    await act(async () => {
      resolveFirst(requests(2));
    });
    expect(result.current).toBe(7);
  });

  it("shows nothing, not the previous context's number, when the read for the new context fails", async () => {
    mockFetchPending.mockResolvedValueOnce(requests(2));
    const { result, rerender } = renderHook(() => usePendingRequestCount());
    await waitFor(() => expect(result.current).toBe(2));

    mockPersona = {
      ...ME.jurisdictionAdministrator,
      active: ME.jurisdictionAdministrator.active
        ? {
            ...ME.jurisdictionAdministrator.active,
            jurisdiction: { code: "ET", name: "Employment Tribunal" },
          }
        : null,
    };
    mockFetchPending.mockRejectedValueOnce(new Error("down"));
    rerender();
    await waitFor(() => expect(mockFetchPending).toHaveBeenCalledTimes(2));
    await act(async () => {
      await Promise.resolve();
    });
    expect(result.current).toBeNull();
  });

  it("stops listening on unmount", async () => {
    mockFetchPending.mockResolvedValue(requests(1));
    const { result, unmount } = renderHook(() => usePendingRequestCount());
    await waitFor(() => expect(result.current).toBe(1));
    unmount();
    await act(async () => {
      notifyRequestsChanged();
      document.dispatchEvent(new Event("visibilitychange"));
    });
    expect(mockFetchPending).toHaveBeenCalledTimes(1);
  });
});

describe("the count beside Manage", () => {
  it("is shown in the bar with its name, from the hook", async () => {
    mockFetchPending.mockResolvedValue(requests(3));
    render(<NavLinks />);
    const badge = await screen.findByLabelText("3 access requests waiting");
    expect(badge.textContent).toBe("3");
    expect(
      screen.getByRole("link", { name: "Manage 3 access requests waiting" })
    ).toBeTruthy();
  });

  it("says '1 access request waiting' for one and shows nothing for 0", async () => {
    mockFetchPending.mockResolvedValueOnce(requests(1));
    const one = render(<NavLinks />);
    expect(
      await screen.findByLabelText("1 access request waiting")
    ).toBeTruthy();
    one.unmount();

    mockFetchPending.mockResolvedValueOnce([]);
    const zero = render(<NavLinks />);
    await waitFor(() => expect(mockFetchPending).toHaveBeenCalledTimes(2));
    await act(async () => {
      await Promise.resolve();
    });
    expect(zero.container.querySelector("[data-nav-badge]")).toBeNull();
  });

  it("shows no badge when the read fails", async () => {
    mockFetchPending.mockRejectedValue(new Error("down"));
    const { container } = render(<NavLinks />);
    await waitFor(() => expect(mockFetchPending).toHaveBeenCalled());
    await act(async () => {
      await Promise.resolve();
    });
    expect(container.querySelector("[data-nav-badge]")).toBeNull();
    expect(screen.getByRole("link", { name: "Manage" })).toBeTruthy();
  });

  it("is absent, and the API is not called, for someone without access.approve", async () => {
    mockPersona = ME.jurisdictionSuperAdministrator;
    mockFetchPending.mockResolvedValue(requests(5));
    const { container } = render(<NavLinks />);
    await act(async () => {
      await Promise.resolve();
    });
    expect(container.querySelector("[data-nav-badge]")).toBeNull();
    expect(mockFetchPending).not.toHaveBeenCalled();
  });

  it("is not read again by the list when the caller passes the number", async () => {
    render(<NavLinks counts={{ waitingRequests: 2 }} />);
    expect(screen.getByLabelText("2 access requests waiting")).toBeTruthy();
    expect(mockFetchPending).not.toHaveBeenCalled();
  });

  it("two lists on the page (the bar and the Menu) share one read", async () => {
    mockFetchPending.mockResolvedValue(requests(3));
    render(
      <>
        <NavLinks />
        <NavLinks orientation="column" />
      </>
    );
    await waitFor(() =>
      expect(
        screen.getAllByLabelText("3 access requests waiting")
      ).toHaveLength(2)
    );
    expect(mockFetchPending).toHaveBeenCalledTimes(1);
  });
});
