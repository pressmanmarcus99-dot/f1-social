// Minimal dependency-free WebSocket endpoint (RFC 6455: text frames, ping/pong, close) that connects clients to the Rooms logic.
import { createHash } from 'node:crypto';
import { Rooms } from './rooms.mjs';

const GUID = '258EAFA5-E914-47DA-95CA-C5AB0DC85B11';
const MAX_MESSAGE = 64 * 1024;

function frame(opcode, payload) {
  const body = Buffer.isBuffer(payload) ? payload : Buffer.from(payload);
  const n = body.length;
  let header;
  if (n < 126) header = Buffer.from([0x80 | opcode, n]);
  else if (n < 65536) {
    header = Buffer.alloc(4);
    header[0] = 0x80 | opcode;
    header[1] = 126;
    header.writeUInt16BE(n, 2);
  } else {
    header = Buffer.alloc(10);
    header[0] = 0x80 | opcode;
    header[1] = 127;
    header.writeBigUInt64BE(BigInt(n), 2);
  }
  return Buffer.concat([header, body]);
}

/** Attach the multiplayer-room relay at `path`. Returns { rooms, close }. */
export function attachRelay(server, path = '/ws') {
  let send = () => {};
  const rooms = new Rooms((id, msg) => send(id, msg));
  const ws = attachWs(server, path, { onMessage: (id, msg) => rooms.message(id, msg), onClose: (id) => rooms.disconnect(id) });
  send = ws.send;
  return { rooms, close: ws.close };
}

/**
 * Attach a dependency-free WebSocket endpoint at `path`. `handlers.onOpen(id)`, `onMessage(id, msg)`, `onClose(id)`.
 * Returns { send(id, msg), close() }. Several endpoints (rooms, world) can share one http server.
 */
export function attachWs(server, path, handlers) {
  let nextId = 1;
  const sockets = new Map();
  const send = (id, msg) => {
    const s = sockets.get(id);
    if (s && !s.destroyed) s.write(frame(0x1, JSON.stringify(msg)));
  };

  server.on('upgrade', (req, socket) => {
    const url = new URL(req.url ?? '/', 'http://localhost');
    const key = req.headers['sec-websocket-key'];
    if (url.pathname !== path) return; // another endpoint (or the caller's fallback) handles it
    if (!key || req.headers.upgrade?.toLowerCase() !== 'websocket') {
      socket.destroy();
      return;
    }
    const accept = createHash('sha1').update(key + GUID).digest('base64');
    socket.write(`HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\nSec-WebSocket-Accept: ${accept}\r\n\r\n`);
    socket.setNoDelay(true);
    const id = nextId++;
    sockets.set(id, socket);
    handlers.onOpen?.(id);
    let buf = Buffer.alloc(0);
    let fragments = [];
    let fragOpcode = 0;
    let closed = false;
    const cleanup = () => {
      if (closed) return;
      closed = true;
      sockets.delete(id);
      handlers.onClose?.(id);
    };
    socket.on('close', cleanup);
    socket.on('error', cleanup);
    socket.on('data', (chunk) => {
      buf = Buffer.concat([buf, chunk]);
      for (;;) {
        if (buf.length < 2) return;
        const fin = (buf[0] & 0x80) !== 0;
        const opcode = buf[0] & 0x0f;
        const masked = (buf[1] & 0x80) !== 0;
        let len = buf[1] & 0x7f;
        let off = 2;
        if (len === 126) {
          if (buf.length < 4) return;
          len = buf.readUInt16BE(2);
          off = 4;
        } else if (len === 127) {
          if (buf.length < 10) return;
          const big = buf.readBigUInt64BE(2);
          if (big > BigInt(MAX_MESSAGE)) return socket.destroy();
          len = Number(big);
          off = 10;
        }
        if (!masked || len > MAX_MESSAGE) return socket.destroy(); // clients must mask
        if (buf.length < off + 4 + len) return;
        const mask = buf.subarray(off, off + 4);
        const data = Buffer.from(buf.subarray(off + 4, off + 4 + len));
        for (let i = 0; i < data.length; i++) data[i] ^= mask[i & 3];
        buf = buf.subarray(off + 4 + len);
        if (opcode === 0x8) {
          socket.write(frame(0x8, Buffer.alloc(0)));
          socket.end();
          return cleanup();
        }
        if (opcode === 0x9) {
          socket.write(frame(0xa, data));
          continue;
        }
        if (opcode === 0xa) continue;
        if (opcode === 0x1 || opcode === 0x0) {
          if (opcode === 0x1) {
            fragments = [];
            fragOpcode = 1;
          }
          fragments.push(data);
          if (fragments.reduce((a, b) => a + b.length, 0) > MAX_MESSAGE) return socket.destroy();
          if (fin && fragOpcode === 1) {
            let msg = null;
            try {
              msg = JSON.parse(Buffer.concat(fragments).toString('utf8'));
            } catch {
              /* ignore malformed JSON */
            }
            fragments = [];
            if (msg) handlers.onMessage?.(id, msg);
          }
        }
      }
    });
  });

  return {
    send,
    close() {
      for (const s of sockets.values()) s.destroy();
    },
  };
}
