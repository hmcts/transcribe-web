import { act, renderHook, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { ALBANIAN, FakeSocket } from "./fakes";

const stop = vi.hoisted(() => vi.fn());
vi.mock("@/lib/translation/audio", () => ({
  startAudioCapture: vi.fn(async () => ({ stop })),
}));
vi.mock("@/lib/translation/api", () => ({
  createTranslationSession: vi.fn(async () => ({
    sessionId: "s1",
    ticket: "ticket-1",
    websocketPath: "/translation/ws",
    language: ALBANIAN,
  })),
}));

import { useTranslationSession } from "@/hooks/use-translation-session";

const sockets: FakeSocket[] = [];

function stubWebSocket() {
  vi.stubGlobal(
    "WebSocket",
    vi.fn(function WebSocket(url: string, protocols: string[]) {
      const socket = new FakeSocket(url, protocols);
      sockets.push(socket);
      return socket;
    })
  );
}

afterEach(() => {
  sockets.length = 0;
  stop.mockClear();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe("useTranslationSession", () => {
  it("connects to this origin's /translation/ws with the ticket as a subprotocol", async () => {
    stubWebSocket();
    const { result } = renderHook(() => useTranslationSession());
    act(() => result.current.start(ALBANIAN));
    await waitFor(() => expect(sockets).toHaveLength(1));
    expect(sockets[0].url).toBe(`ws://${window.location.host}/translation/ws`);
    expect(sockets[0].protocols).toEqual([
      "benchnotes.translation.v1",
      "ticket-1",
    ]);

    act(() => {
      sockets[0].open();
      sockets[0].receive({ type: "ready", language: "sq", speechInput: true });
    });
    expect(result.current.state.phase).toBe("live");
  });

  it("uses NEXT_PUBLIC_TRANSLATION_WS_URL locally", async () => {
    vi.stubEnv(
      "NEXT_PUBLIC_TRANSLATION_WS_URL",
      "ws://127.0.0.1:8001/translation/ws"
    );
    stubWebSocket();
    const { result } = renderHook(() => useTranslationSession());
    act(() => result.current.start(ALBANIAN));
    await waitFor(() => expect(sockets).toHaveLength(1));
    expect(sockets[0].url).toBe("ws://127.0.0.1:8001/translation/ws");
  });

  it("calls onSwitchedOff on 4403, and cleans up on unmount", async () => {
    stubWebSocket();
    const onSwitchedOff = vi.fn();
    const { result, unmount } = renderHook(() =>
      useTranslationSession({ onSwitchedOff })
    );
    act(() => result.current.start(ALBANIAN));
    await waitFor(() => expect(sockets).toHaveLength(1));
    act(() => {
      sockets[0].open();
      sockets[0].receive({ type: "ready", language: "sq", speechInput: true });
      sockets[0].drop(4403);
    });
    expect(onSwitchedOff).toHaveBeenCalled();
    expect(result.current.state.failure).toBe("switched_off");

    act(() => result.current.reset());
    expect(result.current.state.phase).toBe("idle");
    act(() => result.current.start(ALBANIAN));
    await waitFor(() => expect(sockets).toHaveLength(2));
    unmount();
    expect(sockets[1].closedWith).toBe(1000);
    expect(stop).toHaveBeenCalled();
  });
});
