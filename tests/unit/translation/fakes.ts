import { vi } from "vitest";
import type { TranslationSession } from "@/lib/translation/api";
import type {
  SocketLike,
  TranslationClientDeps,
} from "@/lib/translation/client";
import type { TranslationLanguage } from "@/lib/translation/languages";

export const ALBANIAN: TranslationLanguage = {
  code: "sq",
  name: "Albanian",
  nativeName: "Shqip",
  speechLocale: "sq-AL",
  textCode: "sq",
  rtl: false,
  speechInput: true,
};

export const ARABIC: TranslationLanguage = {
  code: "ar",
  name: "Arabic",
  nativeName: "العربية",
  speechLocale: "ar-SA",
  textCode: "ar",
  rtl: true,
  speechInput: true,
};

export const SORANI: TranslationLanguage = {
  code: "ku",
  name: "Kurdish Sorani",
  nativeName: "کوردیی ناوەندی",
  speechLocale: null,
  textCode: "ku",
  rtl: true,
  speechInput: false,
};

export class FakeSocket implements SocketLike {
  readyState = 0;
  bufferedAmount = 0;
  binaryType: BinaryType = "blob";
  sent: (string | ArrayBuffer)[] = [];
  closedWith: number | undefined;
  onmessage: SocketLike["onmessage"] = null;
  onclose: SocketLike["onclose"] = null;
  onerror: SocketLike["onerror"] = null;

  constructor(
    readonly url: string,
    readonly protocols: string[]
  ) {}

  send(data: string | ArrayBuffer) {
    if (this.readyState !== 1) throw new Error("not open");
    this.sent.push(data);
  }

  close(code?: number) {
    this.closedWith = code;
    this.readyState = 3;
  }

  open() {
    this.readyState = 1;
  }

  receive(message: object) {
    this.onmessage?.({ data: JSON.stringify(message) });
  }

  drop(code: number) {
    this.readyState = 3;
    this.onclose?.({ code });
  }

  controls() {
    return this.sent
      .filter((d): d is string => typeof d === "string")
      .map((d) => JSON.parse(d).type);
  }
}

export function fakeDeps(overrides: Partial<TranslationClientDeps> = {}) {
  const sockets: FakeSocket[] = [];
  let onFrame: ((frame: ArrayBuffer) => void) | undefined;
  const stopAudio = vi.fn();
  const setAudioPaused = vi.fn();
  let tickets = 0;
  const deps = {
    createSession: vi.fn(
      async (code: string): Promise<TranslationSession> => ({
        sessionId: `s${++tickets}`,
        ticket: `ticket-${tickets}`,
        websocketPath: "/translation/ws",
        language: code === "ar" ? ARABIC : ALBANIAN,
      })
    ),
    openSocket: vi.fn((url: string, protocols: string[]) => {
      const socket = new FakeSocket(url, protocols);
      sockets.push(socket);
      return socket;
    }),
    startAudio: vi.fn(async (frame: (f: ArrayBuffer) => void) => {
      onFrame = frame;
      return { stop: stopAudio, setPaused: setAudioPaused };
    }),
    socketUrl: (path: string) => `ws://test${path}`,
    now: () => 1000,
    onSwitchedOff: vi.fn(),
    ...overrides,
  } satisfies TranslationClientDeps;
  return {
    deps,
    sockets,
    stopAudio,
    setAudioPaused,
    frame: (bytes = 3200) => onFrame?.(new ArrayBuffer(bytes)),
    last: () => sockets[sockets.length - 1],
  };
}
