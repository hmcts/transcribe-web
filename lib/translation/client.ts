import type { TranslationSession } from "@/lib/translation/api";
import type { AudioCapture } from "@/lib/translation/audio";
import type { TranslationLanguage } from "@/lib/translation/languages";
import {
  CLOSE_BAD_TICKET,
  CLOSE_FLAG_OFF,
  type ClientControl,
  parseServerMessage,
  TRANSLATION_SUBPROTOCOL,
} from "@/lib/translation/protocol";
import type { Failure, TranslationAction } from "@/lib/translation/state";

export interface SocketLike {
  readonly readyState: number;
  readonly bufferedAmount: number;
  binaryType: BinaryType;
  send(data: string | ArrayBuffer): void;
  close(code?: number, reason?: string): void;
  onmessage: ((event: { data: unknown }) => void) | null;
  onclose: ((event: { code: number }) => void) | null;
  onerror: ((event: unknown) => void) | null;
}

export interface TranslationClientDeps {
  createSession: (language: string) => Promise<TranslationSession>;
  openSocket: (url: string, protocols: string[]) => SocketLike;
  startAudio: (
    onFrame: (frame: ArrayBuffer) => void,
    signal?: AbortSignal
  ) => Promise<AudioCapture>;
  socketUrl: (websocketPath: string) => string;
  now?: () => number;
  onSwitchedOff?: () => void;
}

const SOCKET_OPEN = 1;
export const RECONNECT_DELAYS_MS = [1000, 2000, 4000, 8000, 15000, 15000];
export const END_GRACE_MS = 2000;
// About 2 s of 16 kHz 16-bit audio. Beyond this the connection is not keeping
// up, and queuing more would only make the captions later.
export const MAX_BUFFERED_BYTES = 64000;

/**
 * One live translation session: microphone, ticket and WebSocket. It reports
 * what happens as reducer actions (lib/translation/state.ts) and holds no
 * transcript itself.
 */
export class TranslationClient {
  private socket: SocketLike | undefined;
  private audio: AudioCapture | undefined;
  private audioStarting: AbortController | undefined;
  private paused = false;
  private userPaused = false;
  private stopped = true;
  private ready = false;
  private attempt = 0;
  private generation = 0;
  private reconnectTimer: ReturnType<typeof setTimeout> | undefined;
  private endTimer: ReturnType<typeof setTimeout> | undefined;

  constructor(
    private readonly dispatch: (action: TranslationAction) => void,
    private readonly deps: TranslationClientDeps
  ) {}

  private now(): number {
    return this.deps.now ? this.deps.now() : Date.now();
  }

  async start(language: TranslationLanguage): Promise<void> {
    this.teardown();
    const generation = ++this.generation;
    this.stopped = false;
    this.paused = false;
    this.userPaused = false;
    this.ready = false;
    this.attempt = 0;
    this.dispatch({ type: "starting", language, at: this.now() });

    let audio: AudioCapture;
    try {
      this.audioStarting = new AbortController();
      audio = await this.deps.startAudio(
        (frame) => this.sendFrame(frame),
        this.audioStarting.signal
      );
    } catch (error) {
      if (generation !== this.generation || this.stopped) return;
      const kind = (error as { kind?: unknown } | null)?.kind;
      this.fail(
        kind === "microphone_blocked" || kind === "no_microphone"
          ? kind
          : "unavailable"
      );
      return;
    }
    if (generation !== this.generation || this.stopped) {
      audio.stop();
      return;
    }
    this.audioStarting = undefined;
    this.audio = audio;
    await this.connect(generation, language.code);
  }

  pause(): void {
    if (this.stopped || this.userPaused) return;
    this.userPaused = true;
    this.sendControl({ type: "pause" });
    this.setPaused(true);
  }

  resume(): void {
    if (this.stopped || !this.paused) return;
    this.userPaused = false;
    this.sendControl({ type: "resume" });
    this.setPaused(false);
  }

  private setPaused(paused: boolean): void {
    if (this.paused === paused) return;
    this.paused = paused;
    // Drops the samples the worklet holds, so no frame mixes speech from
    // either side of a pause.
    this.audio?.setPaused?.(paused);
    this.dispatch({ type: paused ? "paused" : "resumed" });
  }

  end(): void {
    if (this.stopped) return;
    this.sendControl({ type: "end" });
    this.stopped = true;
    this.stopAudio();
    this.clearReconnect();
    this.dispatch({ type: "ended", at: this.now() });
    const socket = this.socket;
    if (socket && socket.readyState === SOCKET_OPEN) {
      this.endTimer = setTimeout(() => this.closeSocket(), END_GRACE_MS);
    } else {
      this.closeSocket();
    }
  }

  dispose(): void {
    this.generation++;
    this.teardown();
  }

  private async connect(generation: number, language: string): Promise<void> {
    let session: TranslationSession;
    try {
      session = await this.deps.createSession(language);
    } catch (error) {
      if (generation !== this.generation || this.stopped) return;
      if ((error as { kind?: unknown } | null)?.kind === "switched_off") {
        this.fail("switched_off");
        this.deps.onSwitchedOff?.();
      } else if (this.ready) {
        this.scheduleReconnect(generation, language);
      } else {
        this.fail("unavailable");
      }
      return;
    }
    if (generation !== this.generation || this.stopped) return;
    this.dispatch({ type: "session", language: session.language });

    let socket: SocketLike;
    try {
      socket = this.deps.openSocket(
        this.deps.socketUrl(session.websocketPath),
        [TRANSLATION_SUBPROTOCOL, session.ticket]
      );
    } catch {
      this.fail("unavailable");
      return;
    }
    socket.binaryType = "arraybuffer";
    this.socket = socket;

    socket.onmessage = (event) => {
      if (socket !== this.socket) return;
      const message = parseServerMessage(event.data);
      if (!message) return;
      if (message.type === "ready") {
        this.ready = true;
        this.attempt = 0;
        if (this.userPaused) this.sendControl({ type: "pause" });
      }
      if (message.type === "status" && message.state === "paused") {
        this.setPaused(true);
        return;
      }
      if (
        message.type === "status" &&
        message.state === "listening" &&
        this.paused
      ) {
        if (this.userPaused) return;
        this.setPaused(false);
      }
      this.dispatch({
        type: "server",
        // Each reconnect is a new session whose ids may start again (u1, u2, ...).
        message:
          message.type === "partial" || message.type === "final"
            ? { ...message, id: `${session.sessionId}:${message.id}` }
            : message,
        at: this.now(),
      });
      if (message.type === "ended") {
        this.stopped = true;
        this.stopAudio();
        this.clearReconnect();
        this.closeSocket();
      }
    };
    socket.onerror = () => undefined;
    socket.onclose = (event) => {
      if (socket !== this.socket) return;
      this.socket = undefined;
      if (this.stopped) return;
      if (event.code === CLOSE_FLAG_OFF) {
        this.fail("switched_off");
        this.deps.onSwitchedOff?.();
      } else if (event.code === CLOSE_BAD_TICKET || !this.ready) {
        this.fail("unavailable");
      } else {
        this.scheduleReconnect(generation, language);
      }
    };
  }

  private scheduleReconnect(generation: number, language: string): void {
    if (this.attempt >= RECONNECT_DELAYS_MS.length) {
      this.fail("unavailable");
      return;
    }
    const delay = RECONNECT_DELAYS_MS[this.attempt];
    this.attempt += 1;
    this.dispatch({ type: "reconnecting" });
    this.clearReconnect();
    this.reconnectTimer = setTimeout(() => {
      this.reconnectTimer = undefined;
      void this.connect(generation, language);
    }, delay);
  }

  private sendFrame(frame: ArrayBuffer): void {
    if (this.paused || this.stopped) return;
    const socket = this.socket;
    if (socket?.readyState !== SOCKET_OPEN) return;
    if (socket.bufferedAmount > MAX_BUFFERED_BYTES) return;
    socket.send(frame);
  }

  private sendControl(control: ClientControl): void {
    if (this.socket?.readyState === SOCKET_OPEN) {
      this.socket.send(JSON.stringify(control));
    }
  }

  private fail(failure: Failure): void {
    this.teardown();
    this.dispatch({ type: "failed", failure, at: this.now() });
  }

  private stopAudio(): void {
    this.audioStarting?.abort();
    this.audioStarting = undefined;
    this.audio?.stop();
    this.audio = undefined;
  }

  private clearReconnect(): void {
    clearTimeout(this.reconnectTimer);
    this.reconnectTimer = undefined;
  }

  private closeSocket(): void {
    clearTimeout(this.endTimer);
    this.endTimer = undefined;
    const socket = this.socket;
    this.socket = undefined;
    if (!socket) return;
    socket.onmessage = null;
    socket.onclose = null;
    socket.onerror = null;
    try {
      socket.close(1000);
    } catch {
      // Already closing.
    }
  }

  private teardown(): void {
    this.stopped = true;
    this.stopAudio();
    this.clearReconnect();
    this.closeSocket();
  }
}
