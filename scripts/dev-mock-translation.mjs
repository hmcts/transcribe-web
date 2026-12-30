#!/usr/bin/env node
/**
 * A stand-in for transcribe-api's translation service, for local development
 * of the Live translation page without the real service or Azure Speech.
 * DEVELOPMENT ONLY: it checks nothing but the shape of the ticket that
 * scripts/dev-mock-api.mjs issues, and stores nothing.
 *
 *   GET /health
 *   WS  /translation/ws   subprotocols ["benchnotes.translation.v1", "<ticket>"]
 *
 * It replays a short scripted exchange for the ticket's language, word by word
 * like live speech, as `partial` then `final` messages, and loops. It honours
 * pause, resume and end, and reports `no_audio` when no microphone frames have
 * arrived for 5 seconds. A ticket that is not the mock API's, or is used
 * twice, is closed with 4401.
 *
 *   node scripts/dev-mock-translation.mjs              # ws://127.0.0.1:8001/translation/ws
 *   PORT=8002 node scripts/dev-mock-translation.mjs
 *
 * WebSocket framing is hand-written (RFC 6455, server side) so the script
 * needs no dependency.
 */
import { createHash } from "node:crypto";
import { createServer } from "node:http";

const PORT = Number(process.env.PORT ?? 8001);
const SUBPROTOCOL = "benchnotes.translation.v1";
const WORD_MS = 260;
const GAP_MS = 1400;
const NO_AUDIO_MS = 5000;

const SCRIPTS = {
  sq: [
    ["en", "Please tell the tribunal your full name.", "Ju lutem i tregoni gjykatës emrin tuaj të plotë."],
    ["sq", "Emri im është Arben Hoxha.", "My name is Arben Hoxha."],
    ["en", "When did you arrive in the United Kingdom?", "Kur mbërritët në Mbretërinë e Bashkuar?"],
    ["sq", "Mbërrita në mars të vitit 2023.", "I arrived in March 2023."],
  ],
  ro: [
    ["en", "Please tell the tribunal your full name.", "Vă rog să spuneți instanței numele complet."],
    ["ro", "Numele meu este Andrei Popescu.", "My name is Andrei Popescu."],
    ["en", "When did you arrive in the United Kingdom?", "Când ați ajuns în Regatul Unit?"],
    ["ro", "Am ajuns în martie 2023.", "I arrived in March 2023."],
  ],
  pl: [
    ["en", "Please tell the tribunal your full name.", "Proszę podać sądowi swoje pełne imię i nazwisko."],
    ["pl", "Nazywam się Piotr Nowak.", "My name is Piotr Nowak."],
    ["en", "When did you arrive in the United Kingdom?", "Kiedy przyjechał pan do Wielkiej Brytanii?"],
    ["pl", "Przyjechałem w marcu 2023 roku.", "I arrived in March 2023."],
  ],
  ar: [
    ["en", "Please tell the tribunal your full name.", "من فضلك أخبر المحكمة باسمك الكامل."],
    ["ar", "اسمي أحمد حسن، وأعيش في Leeds.", "My name is Ahmed Hassan, and I live in Leeds."],
    ["en", "When did you arrive in the United Kingdom?", "متى وصلت إلى المملكة المتحدة؟"],
    ["ar", "وصلت في مارس 2023.", "I arrived in March 2023."],
  ],
  ku: [
    ["en", "Please tell the tribunal your full name.", "تکایە ناوی تەواوی خۆت بە دادگا بڵێ."],
    ["en", "When did you arrive in the United Kingdom?", "کەی گەیشتیتە شانشینی یەکگرتوو؟"],
    ["en", "Thank you. Please take a seat.", "سوپاس. تکایە دابنیشە."],
  ],
};

const usedSessions = new Set();

function ticketClaims(ticket) {
  if (typeof ticket !== "string" || !ticket.startsWith("mock-ticket.")) return null;
  try {
    const claims = JSON.parse(Buffer.from(ticket.slice("mock-ticket.".length), "base64url").toString());
    if (typeof claims.sid !== "string" || typeof claims.lang !== "string") return null;
    if (typeof claims.exp === "number" && claims.exp < Date.now()) return null;
    return claims;
  } catch {
    return null;
  }
}

function frame(opcode, payload) {
  const length = payload.length;
  const header =
    length < 126
      ? Buffer.from([0x80 | opcode, length])
      : length < 65536
        ? Buffer.from([0x80 | opcode, 126, length >> 8, length & 0xff])
        : (() => {
            const b = Buffer.alloc(10);
            b[0] = 0x80 | opcode;
            b[1] = 127;
            b.writeBigUInt64BE(BigInt(length), 2);
            return b;
          })();
  return Buffer.concat([header, payload]);
}

function connection(socket, claims) {
  let buffer = Buffer.alloc(0);
  let open = true;
  let paused = false;
  let timer;
  let lastAudio = Date.now();
  let audioState = "listening";
  const script = SCRIPTS[claims.lang] ?? SCRIPTS.sq;
  let line = 0;
  let counter = 0;

  const send = (message) => {
    if (open) socket.write(frame(0x1, Buffer.from(JSON.stringify(message))));
  };
  const close = (code) => {
    if (!open) return;
    const payload = Buffer.alloc(2);
    payload.writeUInt16BE(code);
    socket.write(frame(0x8, payload));
    open = false;
    clearTimeout(timer);
    clearInterval(watchdog);
    socket.end();
  };

  const speak = () => {
    if (!open) return;
    if (paused) {
      timer = setTimeout(speak, WORD_MS);
      return;
    }
    const [detected, source, translation] = script[line % script.length];
    line += 1;
    counter += 1;
    const id = `u${counter}`;
    const sourceWords = source.split(" ");
    const translationWords = translation.split(" ");
    let shown = 0;
    const step = () => {
      if (!open) return;
      if (paused) {
        timer = setTimeout(step, WORD_MS);
        return;
      }
      shown += 1;
      const ratio = shown / sourceWords.length;
      if (shown < sourceWords.length) {
        send({
          type: "partial",
          id,
          detectedLanguage: detected,
          source: sourceWords.slice(0, shown).join(" "),
          translation: translationWords.slice(0, Math.max(0, Math.floor(ratio * translationWords.length) - 1)).join(" "),
        });
        timer = setTimeout(step, WORD_MS);
      } else {
        send({ type: "final", id, detectedLanguage: detected, source, translation, offsetMs: counter * 4000, durationMs: sourceWords.length * WORD_MS });
        timer = setTimeout(speak, GAP_MS);
      }
    };
    step();
  };

  const watchdog = setInterval(() => {
    if (paused) return;
    const silent = Date.now() - lastAudio > NO_AUDIO_MS;
    if (silent && audioState !== "no_audio") {
      audioState = "no_audio";
      send({ type: "status", state: "no_audio" });
    }
  }, 1000);

  const onMessage = (opcode, payload) => {
    if (opcode === 0x2) {
      lastAudio = Date.now();
      if (audioState === "no_audio" && !paused) {
        audioState = "listening";
        send({ type: "status", state: "listening" });
      }
      return;
    }
    if (opcode === 0x8) return close(1000);
    if (opcode === 0x9) return socket.write(frame(0xa, payload));
    if (opcode !== 0x1) return;
    let message;
    try {
      message = JSON.parse(payload.toString());
    } catch {
      return;
    }
    if (message.type === "pause" && !paused) {
      paused = true;
      send({ type: "status", state: "paused" });
    } else if (message.type === "resume" && paused) {
      paused = false;
      lastAudio = Date.now();
      audioState = "listening";
      send({ type: "status", state: "listening" });
    } else if (message.type === "end") {
      send({ type: "ended" });
      close(1000);
    }
  };

  socket.on("data", (chunk) => {
    buffer = Buffer.concat([buffer, chunk]);
    while (buffer.length >= 2) {
      const opcode = buffer[0] & 0x0f;
      const masked = (buffer[1] & 0x80) !== 0;
      let length = buffer[1] & 0x7f;
      let offset = 2;
      if (length === 126) {
        if (buffer.length < 4) return;
        length = buffer.readUInt16BE(2);
        offset = 4;
      } else if (length === 127) {
        if (buffer.length < 10) return;
        length = Number(buffer.readBigUInt64BE(2));
        offset = 10;
      }
      const maskOffset = offset;
      if (masked) offset += 4;
      if (buffer.length < offset + length) return;
      const payload = Buffer.from(buffer.subarray(offset, offset + length));
      if (masked) {
        for (let i = 0; i < payload.length; i++) payload[i] ^= buffer[maskOffset + (i % 4)];
      }
      buffer = buffer.subarray(offset + length);
      onMessage(opcode, payload);
    }
  });
  socket.on("close", () => {
    open = false;
    clearTimeout(timer);
    clearInterval(watchdog);
  });
  socket.on("error", () => undefined);

  send({ type: "ready", language: claims.lang, speechInput: claims.lang !== "ku" });
  send({ type: "status", state: "listening" });
  timer = setTimeout(speak, 800);
}

const server = createServer((req, res) => {
  if (req.url === "/health") {
    res.writeHead(200, { "Content-Type": "application/json" });
    return res.end(JSON.stringify({ status: "ok", version: "mock" }));
  }
  res.writeHead(404);
  res.end();
});

server.on("upgrade", (req, socket) => {
  const path = new URL(req.url ?? "/", "http://mock").pathname;
  const key = req.headers["sec-websocket-key"];
  const protocols = String(req.headers["sec-websocket-protocol"] ?? "")
    .split(",")
    .map((p) => p.trim());
  if (path !== "/translation/ws" || typeof key !== "string" || protocols[0] !== SUBPROTOCOL) {
    socket.end("HTTP/1.1 400 Bad Request\r\n\r\n");
    return;
  }
  const accept = createHash("sha1").update(`${key}258EAFA5-E914-47DA-95CA-C5AB0DC85B11`).digest("base64");
  socket.write(
    `HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\nSec-WebSocket-Protocol: ${SUBPROTOCOL}\r\n\r\n`
  );
  const claims = ticketClaims(protocols[1]);
  if (!claims || usedSessions.has(claims.sid)) {
    const payload = Buffer.alloc(2);
    payload.writeUInt16BE(4401);
    socket.end(frame(0x8, payload));
    return;
  }
  usedSessions.add(claims.sid);
  console.log(`[mock-translation] session ${claims.sid} (${claims.lang})`);
  connection(socket, claims);
});

server.listen(PORT, "127.0.0.1", () => {
  console.log(`dev mock translation service on ws://127.0.0.1:${PORT}/translation/ws`);
});
