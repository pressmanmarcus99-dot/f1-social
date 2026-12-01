// Room logic for multiplayer, independent of the transport (see relay.mjs for the WebSocket server).
// The server is a relay: it owns room membership and the one authoritative race configuration (so every
// player runs identical mods), and it forwards each player's car state to the others. It does not simulate.

export const NET_VERSION = 1;
export const MAX_PLAYERS = 4;
const CODE_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789'; // no 0/O/1/I
const MODES = ['realistic', 'crazy'];
const DIFFICULTIES = ['easy', 'medium', 'hard'];

const DEFAULT_CONFIG = { name: 'Driver', mode: 'realistic', circuit: 'prototype', laps: 3, rounds: 0, bots: 0, difficulty: 'medium', mods: [] };

/** Keep only well-formed, in-range settings; anything else falls back to the room's current value. */
export function sanitizeConfig(input, base = DEFAULT_CONFIG) {
  const c = { ...base };
  if (input && typeof input === 'object') {
    if (MODES.includes(input.mode)) c.mode = input.mode;
    if (typeof input.circuit === 'string' && /^[a-z0-9_-]{1,24}$/.test(input.circuit)) c.circuit = input.circuit;
    if (Number.isInteger(input.laps) && input.laps >= 0 && input.laps <= 20) c.laps = input.laps;
    if (DIFFICULTIES.includes(input.difficulty)) c.difficulty = input.difficulty;
    if (Number.isInteger(input.bots) && input.bots >= 0 && input.bots <= 6) c.bots = input.bots;
    if (Array.isArray(input.mods)) {
      c.mods = [...new Set(input.mods.filter((m) => typeof m === 'string' && /^[A-Za-z]{1,24}$/.test(m)))].slice(0, 16).sort();
    }
  }
  // Championship length: 0 (single session) or 2..8 races. Bots are single-player only.
  if (input && Number.isInteger(input.rounds)) c.rounds = input.rounds >= 2 && input.rounds <= 8 ? input.rounds : 0;
  c.rounds = c.rounds >= 2 && c.rounds <= 8 ? c.rounds : 0;
  c.name = 'Driver';
  return c;
}

export function cleanName(name) {
  const n = typeof name === 'string' ? name.replace(/[^\p{L}\p{N} _.-]/gu, '').trim().slice(0, 14) : '';
  return n || 'Driver';
}

export class Rooms {
  /** @param {(connId: number, msg: object) => void} send */
  constructor(send, random = Math.random) {
    this.send = send;
    this.random = random;
    /** @type {Map<string, any>} */
    this.rooms = new Map();
    /** @type {Map<number, {room: any, index: number}>} */
    this.members = new Map();
  }

  newCode() {
    for (;;) {
      let code = '';
      for (let i = 0; i < 5; i++) code += CODE_ALPHABET[Math.floor(this.random() * CODE_ALPHABET.length)];
      if (!this.rooms.has(code)) return code;
    }
  }

  error(id, message) {
    this.send(id, { type: 'error', message });
  }

  describe(room, forId) {
    const me = room.players.find((p) => p.id === forId);
    return {
      type: 'room',
      code: room.code,
      you: me ? me.index : -1,
      host: room.players[0]?.index ?? -1,
      players: room.players.map((p) => ({ index: p.index, name: p.name })),
      config: room.config,
      running: room.running,
    };
  }

  broadcastRoom(room) {
    for (const p of room.players) this.send(p.id, this.describe(room, p.id));
  }

  message(id, msg) {
    if (!msg || typeof msg !== 'object' || typeof msg.type !== 'string') return;
    const m = this.members.get(id);
    switch (msg.type) {
      case 'create':
      case 'join':
        if (m) return this.error(id, 'Already in a room');
        if (msg.version !== NET_VERSION) return this.error(id, 'Version mismatch: reload the page so both players run the same build');
        return msg.type === 'create' ? this.create(id, msg) : this.join(id, msg);
      case 'config': {
        if (!m || m.room.players[0].id !== id) return this.error(id, 'Only the host can change room settings');
        if (m.room.running) return;
        m.room.config = sanitizeConfig(msg.config, m.room.config);
        return this.broadcastRoom(m.room);
      }
      case 'start': {
        if (!m || m.room.players[0].id !== id) return this.error(id, 'Only the host can start the race');
        const room = m.room;
        // During a championship the host starts each practice/race in turn, even while the previous session is still open.
        if (room.running && !room.series) return;
        if (!room.running && !room.series) room.series = room.config.rounds > 0;
        room.running = true;
        const session = msg.session && typeof msg.session === 'object' ? msg.session : null;
        const cfg = { ...room.config };
        if (room.series && session) {
          if (typeof session.circuit === 'string' && /^[a-z0-9_-]{1,24}$/.test(session.circuit)) cfg.circuit = session.circuit;
          if (Number.isInteger(session.laps) && session.laps >= 0 && session.laps <= 20) cfg.laps = session.laps;
        }
        for (const p of room.players) {
          p.applied = null;
          p.back = false;
        }
        const payload = { type: 'start', config: cfg, players: room.players.map((p) => ({ index: p.index, name: p.name })) };
        for (const p of room.players) this.send(p.id, payload);
        return;
      }
      case 'applied': {
        if (!m || !m.room.running) return;
        const me = m.room.players.find((p) => p.id === id);
        me.applied = typeof msg.hash === 'string' ? msg.hash.slice(0, 200) : '';
        const all = m.room.players;
        if (all.every((p) => p.applied !== null)) {
          if (all.every((p) => p.applied === all[0].applied)) for (const p of all) this.send(p.id, { type: 'ready' });
          else {
            for (const p of all) this.send(p.id, { type: 'abort', message: 'Players have different mods or settings; the race was cancelled.' });
            m.room.running = false;
            this.broadcastRoom(m.room);
          }
        }
        return;
      }
      case 'state': {
        if (!m || !m.room.running) return;
        const { type, from, ...rest } = msg;
        void type;
        void from;
        const out = JSON.stringify({ type: 'state', from: m.index, ...rest });
        if (out.length > 4000) return;
        for (const p of m.room.players) if (p.id !== id) this.send(p.id, { type: 'state', from: m.index, ...rest });
        return;
      }
      case 'lobby': {
        if (!m) return;
        const me = m.room.players.find((p) => p.id === id);
        if (msg.end && m.room.series) {
          // Someone left the championship: it ends for everybody.
          m.room.series = false;
          m.room.running = false;
          for (const p of m.room.players) {
            p.back = true;
            if (p.id !== id) this.send(p.id, { type: 'seriesEnd' });
          }
          return this.broadcastRoom(m.room);
        }
        const wasRacing = m.room.running && !me.back;
        me.back = true;
        // Leaving a race early: the others stop waiting for this car.
        if (wasRacing) for (const p of m.room.players) if (p.id !== id) this.send(p.id, { type: 'peerLeft', index: m.index });
        if (m.room.players.every((p) => p.back)) m.room.running = false;
        return this.broadcastRoom(m.room);
      }
      case 'leave':
        return this.disconnect(id);
      default:
    }
  }

  create(id, msg) {
    const room = { code: this.newCode(), players: [], config: { ...DEFAULT_CONFIG }, running: false };
    this.rooms.set(room.code, room);
    this.addPlayer(room, id, msg.name);
    this.broadcastRoom(room);
  }

  join(id, msg) {
    const code = typeof msg.code === 'string' ? msg.code.trim().toUpperCase() : '';
    const room = this.rooms.get(code);
    if (!room) return this.error(id, `No room "${code}"`);
    if (room.running || room.series) return this.error(id, room.series ? 'A championship is in progress' : 'That race is already in progress');
    if (room.players.length >= MAX_PLAYERS) return this.error(id, 'Room is full');
    this.addPlayer(room, id, msg.name);
    this.broadcastRoom(room);
  }

  addPlayer(room, id, name) {
    const used = new Set(room.players.map((p) => p.index));
    let index = 0;
    while (used.has(index)) index++;
    const base = cleanName(name);
    let unique = base;
    for (let n = 2; room.players.some((p) => p.name === unique); n++) unique = `${base.slice(0, 11)} ${n}`;
    room.players.push({ id, index, name: unique, applied: null, back: true });
    this.members.set(id, { room, index });
  }

  disconnect(id) {
    const m = this.members.get(id);
    if (!m) return;
    this.members.delete(id);
    const room = m.room;
    room.players = room.players.filter((p) => p.id !== id);
    if (room.players.length === 0) {
      this.rooms.delete(room.code);
      return;
    }
    if (room.running && room.players.every((p) => p.back)) room.running = false;
    for (const p of room.players) this.send(p.id, { type: 'peerLeft', index: m.index });
    this.broadcastRoom(room);
  }
}
