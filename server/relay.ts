import { WebSocketServer, WebSocket } from "ws";
import { Duplex } from "stream";
import crypto from "crypto";
import type { Server as HttpServer } from "http";

/* ── Server outbound IP (for Option B whitelist UI) ──────────────────────── */
let _serverIp: string | null = null;

export function getServerIp(): string | null { return _serverIp; }

async function resolveServerIp(): Promise<void> {
  const apis: Array<{ url: string; parse: (t: string) => string }> = [
    { url: "https://api.ipify.org?format=json",  parse: (t) => JSON.parse(t).ip },
    { url: "https://checkip.amazonaws.com/",     parse: (t) => t.trim() },
    { url: "https://api4.my-ip.io/ip.json",      parse: (t) => JSON.parse(t).ip },
    { url: "https://ifconfig.me/ip",             parse: (t) => t.trim() },
  ];
  for (const api of apis) {
    try {
      const r = await fetch(api.url, { signal: AbortSignal.timeout(5000) });
      const ip = api.parse(await r.text());
      if (ip && /^\d+\.\d+\.\d+\.\d+$/.test(ip)) {
        _serverIp = ip;
        console.log(`[relay] server outbound IP cached: ${ip}`);
        return;
      }
    } catch { /* try next */ }
  }
  console.warn("[relay] could not resolve server outbound IP from any service");
}

// Kick off non-blocking; retry once after 10 s if first attempt fails
resolveServerIp().catch(() => {
  setTimeout(() => resolveServerIp().catch(() => {}), 10_000);
});

/* ── Token / session registry ─────────────────────────────────────────────── */
const repoTokens = new Map<string, string>();        // repoId  → token
const activeSessions = new Map<string, RelaySession>(); // token → session

export function registerToken(repoId: string, token: string): void {
  repoTokens.set(repoId, token);
}

export function generateToken(): string {
  return crypto.randomBytes(24).toString("hex");
}

export function isRelayActive(repoId: string): boolean {
  const token = repoTokens.get(repoId);
  if (!token) return false;
  const sess = activeSessions.get(token);
  return !!sess && sess.isAlive;
}

export async function openRelaySocket(
  repoId: string,
  host: string,
  port: number
): Promise<Duplex> {
  const token = repoTokens.get(repoId);
  if (!token) throw new Error("No relay token registered for this repository");
  const sess = activeSessions.get(token);
  if (!sess || !sess.isAlive)
    throw new Error(
      "Local connector is not running. Start it on your device first."
    );
  return sess.openSocket(host, port);
}

/* ── RelaySocket — Duplex stream bridging tedious ↔ WebSocket ─────────────── */
class RelaySocket extends Duplex {
  readonly socketId: string;
  private ws: WebSocket;
  private opened = false;
  private sessionSockets: Map<string, RelaySocket>;

  constructor(
    ws: WebSocket,
    id: string,
    sessionSockets: Map<string, RelaySocket>
  ) {
    super({ allowHalfOpen: false });
    this.ws = ws;
    this.socketId = id;
    this.sessionSockets = sessionSockets;
  }

  _write(
    chunk: Buffer,
    _enc: BufferEncoding,
    cb: (err?: Error | null) => void
  ): void {
    if (!this.opened || this.ws.readyState !== WebSocket.OPEN) {
      cb(new Error("Relay socket not ready"));
      return;
    }
    try {
      this.ws.send(
        JSON.stringify({
          type: "data",
          id: this.socketId,
          data: chunk.toString("base64"),
        })
      );
      cb();
    } catch (e: any) {
      cb(e);
    }
  }

  _read(_size: number): void {
    /* data pushed externally via handleData() */
  }

  _destroy(err: Error | null, cb: (err: Error | null) => void): void {
    if (this.sessionSockets.has(this.socketId)) {
      try {
        this.ws.send(
          JSON.stringify({ type: "close", id: this.socketId })
        );
      } catch {}
      this.sessionSockets.delete(this.socketId);
    }
    cb(err);
  }

  markOpened(): void {
    this.opened = true;
  }
  handleData(buf: Buffer): void {
    this.push(buf);
  }
  handleClose(err?: Error): void {
    this.opened = false;
    this.sessionSockets.delete(this.socketId);
    if (err) this.destroy(err);
    else this.push(null);
  }
}

/* ── RelaySession — one WebSocket connection from the user's machine ────────── */
class RelaySession {
  isAlive = true;
  private ws: WebSocket;
  private sockets = new Map<string, RelaySocket>();

  constructor(ws: WebSocket) {
    this.ws = ws;

    ws.on("message", (raw) => {
      try {
        const msg = JSON.parse(raw.toString()) as {
          type: string;
          id: string;
          data?: string;
          message?: string;
        };
        const sock = this.sockets.get(msg.id);
        if (!sock) return;
        if (msg.type === "opened") {
          sock.markOpened();
          sock.emit("_relay_opened");
        } else if (msg.type === "data" && msg.data) {
          sock.handleData(Buffer.from(msg.data, "base64"));
        } else if (msg.type === "closed") {
          sock.handleClose();
        } else if (msg.type === "error") {
          sock.handleClose(new Error(msg.message ?? "Relay error"));
        }
      } catch {}
    });

    ws.on("close", () => {
      this.isAlive = false;
      Array.from(this.sockets.values()).forEach((s) =>
        s.handleClose(new Error("Local connector disconnected"))
      );
      this.sockets.clear();
    });
    ws.on("error", () => {
      this.isAlive = false;
    });

    const hb = setInterval(() => {
      if (!this.isAlive) { clearInterval(hb); return; }
      try { ws.ping(); } catch {}
    }, 25_000);
    ws.on("pong", () => { this.isAlive = true; });
    ws.on("close", () => clearInterval(hb));
  }

  async openSocket(host: string, port: number): Promise<Duplex> {
    const id = crypto.randomBytes(8).toString("hex");
    const sock = new RelaySocket(this.ws, id, this.sockets);
    this.sockets.set(id, sock);

    try {
      this.ws.send(JSON.stringify({ type: "open", id, host, port }));
    } catch (e) {
      this.sockets.delete(id);
      throw e;
    }

    await new Promise<void>((resolve, reject) => {
      const timer = setTimeout(() => {
        this.sockets.delete(id);
        reject(new Error("Local connector did not respond within 15s"));
      }, 15_000);
      sock.once("_relay_opened", () => { clearTimeout(timer); resolve(); });
      sock.once("error", (e) => { clearTimeout(timer); reject(e); });
      sock.once("close", () => {
        clearTimeout(timer);
        reject(new Error("Relay socket closed unexpectedly"));
      });
    });

    return sock;
  }
}

/* ── Attach WebSocket relay server to existing HTTP server ──────────────────── */
export function attachRelayServer(httpServer: HttpServer): void {
  const wss = new WebSocketServer({ noServer: true });

  httpServer.on("upgrade", (req, socket, head) => {
    const url = req.url ?? "";
    const match = url.match(/^\/ws\/relay\/([a-f0-9]+)$/);
    if (!match) return; // let Vite HMR and other handlers through

    const token = match[1];
    const valid = Array.from(repoTokens.values()).includes(token);
    if (!valid) { socket.destroy(); return; }

    wss.handleUpgrade(req, socket as any, head, (ws) => {
      const sess = new RelaySession(ws);
      activeSessions.set(token, sess);
      ws.on("close", () => activeSessions.delete(token));
    });
  });
}

/* ── Relay script (pure Node.js, no external deps) ──────────────────────────── */
export function getRelayScript(): string {
  return `#!/usr/bin/env node
// Zyphos Local Connector — pure Node.js, no external dependencies (Node 14+)
// Usage: node relay.js <wss://your-zyphos-app/ws/relay/TOKEN>
'use strict';
const net = require('net');
const tls = require('tls');
const crypto = require('crypto');

const wsUrl = process.argv[2];
if (!wsUrl) { console.error('Usage: node relay.js wss://...'); process.exit(1); }

function connect(urlStr) {
  const u = new URL(urlStr);
  const secure = u.protocol === 'wss:';
  const host = u.hostname;
  const port = Number(u.port) || (secure ? 443 : 80);
  const path = u.pathname || '/';
  const wsKey = crypto.randomBytes(16).toString('base64');
  const conns = new Map();

  const raw = secure
    ? tls.connect({ host, port, servername: host, rejectUnauthorized: false })
    : net.connect({ host, port });

  let upgraded = false, headBuf = '', frameBuf = Buffer.alloc(0);

  function send(obj) {
    const payload = Buffer.from(JSON.stringify(obj));
    const mask = crypto.randomBytes(4);
    const masked = Buffer.alloc(payload.length);
    for (let i = 0; i < payload.length; i++) masked[i] = payload[i] ^ mask[i % 4];
    const len = payload.length;
    let h;
    if (len < 126) {
      h = Buffer.from([0x81, 0x80 | len]);
    } else if (len < 65536) {
      h = Buffer.alloc(4); h[0] = 0x81; h[1] = 0xfe; h.writeUInt16BE(len, 2);
    } else {
      h = Buffer.alloc(10); h[0] = 0x81; h[1] = 0xff; h.writeBigUInt64BE(BigInt(len), 2);
    }
    raw.write(Buffer.concat([h, mask, masked]));
  }

  function parseFrames(chunk) {
    frameBuf = Buffer.concat([frameBuf, chunk]);
    while (frameBuf.length >= 2) {
      const op = frameBuf[0] & 0x0f;
      let len = frameBuf[1] & 0x7f, off = 2;
      if (len === 126) { if (frameBuf.length < 4) break; len = frameBuf.readUInt16BE(2); off = 4; }
      else if (len === 127) { if (frameBuf.length < 10) break; len = Number(frameBuf.readBigUInt64BE(2)); off = 10; }
      if (frameBuf.length < off + len) break;
      const data = frameBuf.slice(off, off + len);
      frameBuf = frameBuf.slice(off + len);
      if (op === 0x08) { raw.destroy(); return; }
      if (op === 0x09) { raw.write(Buffer.from([0x8a, 0x00])); continue; }
      if (op === 0x01 || op === 0x02) { try { handle(JSON.parse(data.toString())); } catch {} }
    }
  }

  function handle(msg) {
    if (msg.type === 'open') {
      const s = net.connect(msg.port, msg.host);
      s.on('connect', () => send({ type: 'opened', id: msg.id }));
      s.on('data', d => send({ type: 'data', id: msg.id, data: d.toString('base64') }));
      s.on('close', () => { send({ type: 'closed', id: msg.id }); conns.delete(msg.id); });
      s.on('error', e => { send({ type: 'error', id: msg.id, message: e.message }); conns.delete(msg.id); });
      conns.set(msg.id, s);
    } else if (msg.type === 'data') {
      conns.get(msg.id)?.write(Buffer.from(msg.data, 'base64'));
    } else if (msg.type === 'close') {
      const s = conns.get(msg.id); if (s) { s.destroy(); conns.delete(msg.id); }
    }
  }

  raw.on('data', chunk => {
    if (!upgraded) {
      headBuf += chunk.toString('binary');
      const i = headBuf.indexOf('\\r\\n\\r\\n');
      if (i === -1) return;
      if (!headBuf.includes(' 101 ')) { console.error('[zyphos] WebSocket upgrade rejected'); raw.destroy(); return; }
      upgraded = true;
      const rest = Buffer.from(headBuf.slice(i + 4), 'binary'); headBuf = '';
      console.log('[zyphos] ✓ Local connector active — database queries route via your machine. Keep this running.');
      if (rest.length) parseFrames(rest);
    } else { parseFrames(chunk); }
  });

  raw.on('connect', () => {
    raw.write(
      'GET ' + path + ' HTTP/1.1\\r\\n' +
      'Host: ' + host + '\\r\\n' +
      'Upgrade: websocket\\r\\n' +
      'Connection: Upgrade\\r\\n' +
      'Sec-WebSocket-Key: ' + wsKey + '\\r\\n' +
      'Sec-WebSocket-Version: 13\\r\\n' +
      '\\r\\n'
    );
  });

  raw.on('error', e => console.error('[zyphos] Network error:', e.message));
  raw.on('close', () => {
    for (const s of conns.values()) s.destroy(); conns.clear();
    console.log('[zyphos] Disconnected. Reconnecting in 5s...');
    setTimeout(() => connect(urlStr), 5000);
  });
}

process.on('SIGINT', () => { console.log('\\n[zyphos] Local connector stopped.'); process.exit(0); });
connect(wsUrl);
`;
}
