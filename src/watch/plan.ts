/**
 * Floor plans. A property is a plot of land on a 1 m grid ("room cells"). Rooms are rectangles of room cells; walls live on the
 * edges between cells. Between two different rooms an edge is a wall unless it was made a door or knocked through ("open");
 * on the outside of the building it is a wall unless it was made a window or the front door. Furniture sits on a finer 0.5 m grid.
 */
export const RC = 1; // metres per room cell
export const WALL_H = 2.7;
export const WALL_T = 0.12;

export type RoomKind = 'living' | 'bedroom' | 'kitchen' | 'bathroom' | 'office' | 'games' | 'cinema' | 'hall';
export const ROOM_KINDS: ReadonlyArray<{ kind: RoomKind; name: string; priceMul: number }> = [
  { kind: 'living', name: 'Living room', priceMul: 1 },
  { kind: 'bedroom', name: 'Bedroom', priceMul: 1 },
  { kind: 'kitchen', name: 'Kitchen', priceMul: 1.4 },
  { kind: 'bathroom', name: 'Bathroom', priceMul: 1.6 },
  { kind: 'office', name: 'Office', priceMul: 1 },
  { kind: 'games', name: 'Games room', priceMul: 1.1 },
  { kind: 'cinema', name: 'Cinema room', priceMul: 1.3 },
  { kind: 'hall', name: 'Hallway', priceMul: 0.8 },
];

export type FloorStyle = 'wood' | 'tile' | 'carpet' | 'concrete' | 'marble';
export const FLOORS: Record<FloorStyle, { name: string; color: number; alt: number; price: number }> = {
  wood: { name: 'Oak boards', color: 0x9c7a55, alt: 0x8d6d4b, price: 20 },
  tile: { name: 'Ceramic tile', color: 0xc9ced3, alt: 0xb5bbc2, price: 30 },
  carpet: { name: 'Carpet', color: 0x7a6f8a, alt: 0x72677f, price: 25 },
  concrete: { name: 'Polished concrete', color: 0x777b80, alt: 0x70747a, price: 15 },
  marble: { name: 'Marble', color: 0xe3e0da, alt: 0xd2cec6, price: 60 },
};
export const WALL_COLORS: ReadonlyArray<{ name: string; color: number }> = [
  { name: 'Cream', color: 0xd9d2c3 },
  { name: 'Sky', color: 0xc3d3e0 },
  { name: 'Sage', color: 0xb9c9b0 },
  { name: 'Blush', color: 0xe3c4c0 },
  { name: 'Charcoal', color: 0x5c6068 },
  { name: 'White', color: 0xece8e1 },
];

export interface Room {
  id: number;
  name: string;
  kind: RoomKind;
  x: number;
  y: number;
  w: number;
  d: number;
  floor: FloorStyle;
  wall: number;
}
export type EdgeState = 'door' | 'open' | 'window';
export interface Plan {
  plotW: number;
  plotD: number;
  rooms: Room[];
  /** Overrides by edge key (see edgeKey). */
  edges: Record<string, EdgeState>;
  nextRoom: number;
}
export type EdgeKind = 'none' | 'wall' | 'door' | 'open' | 'window';
export type Axis = 'h' | 'v';
export interface Rect {
  x: number;
  y: number;
  w: number;
  d: number;
}

/** 'h' edge (x,y): the horizontal line y between cell (x,y-1) and (x,y). 'v' edge (x,y): the vertical line x between (x-1,y) and (x,y). */
export const edgeKey = (axis: Axis, x: number, y: number): string => `${axis}:${x}:${y}`;
export function parseEdge(key: string): { axis: Axis; x: number; y: number } | null {
  const m = /^([hv]):(-?\d+):(-?\d+)$/.exec(key);
  return m ? { axis: m[1] as Axis, x: Number(m[2]), y: Number(m[3]) } : null;
}

export const MAX_PLOT = 40;
export const MAX_ROOMS = 24;
export const BUILD_PRICE = 300; // per m² of basic room
export const DOOR_PRICE = 150;
export const WINDOW_PRICE = 120;
export const WALL_PRICE = 100; // per metre, to divide a room
export const LAND_PRICE = 120; // per m² of extra land
export const PAINT_PRICE = 8; // per m²

export function clonePlan(p: Plan): Plan {
  return { plotW: p.plotW, plotD: p.plotD, rooms: p.rooms.map((r) => ({ ...r })), edges: { ...p.edges }, nextRoom: p.nextRoom };
}

export function roomAt(plan: Plan, cx: number, cy: number): Room | null {
  for (const r of plan.rooms) if (cx >= r.x && cx < r.x + r.w && cy >= r.y && cy < r.y + r.d) return r;
  return null;
}

export function edgeCells(axis: Axis, x: number, y: number): [[number, number], [number, number]] {
  return axis === 'h' ? [[x, y - 1], [x, y]] : [[x - 1, y], [x, y]];
}

export function edgeKind(plan: Plan, axis: Axis, x: number, y: number): EdgeKind {
  const [a, b] = edgeCells(axis, x, y);
  const ra = roomAt(plan, a[0], a[1]);
  const rb = roomAt(plan, b[0], b[1]);
  if (!ra && !rb) return 'none';
  if (ra && rb && ra === rb) return 'none';
  const ov = plan.edges[edgeKey(axis, x, y)];
  if (ra && rb) return ov === 'door' || ov === 'open' ? ov : 'wall';
  return ov === 'window' || ov === 'door' ? ov : 'wall';
}

/** Every edge that currently has something on it (wall, door, opening or window). */
export function allEdges(plan: Plan): Array<{ axis: Axis; x: number; y: number; kind: EdgeKind; a: Room | null; b: Room | null }> {
  const out: ReturnType<typeof allEdges> = [];
  for (const r of plan.rooms) {
    for (let i = 0; i < r.w; i++) for (const y of [r.y, r.y + r.d]) pushEdge(plan, out, 'h', r.x + i, y);
    for (let j = 0; j < r.d; j++) for (const x of [r.x, r.x + r.w]) pushEdge(plan, out, 'v', x, r.y + j);
  }
  return out;
}
function pushEdge(plan: Plan, out: ReturnType<typeof allEdges>, axis: Axis, x: number, y: number): void {
  if (out.some((e) => e.axis === axis && e.x === x && e.y === y)) return;
  const kind = edgeKind(plan, axis, x, y);
  if (kind === 'none') return;
  const [a, b] = edgeCells(axis, x, y);
  out.push({ axis, x, y, kind, a: roomAt(plan, a[0], a[1]), b: roomAt(plan, b[0], b[1]) });
}

/** Wall segments (metres) that block walking: walls, windows and the front door. */
export function solidSegments(plan: Plan): Array<[number, number, number, number]> {
  const segs: Array<[number, number, number, number]> = [];
  for (const e of allEdges(plan)) {
    const exteriorDoor = e.kind === 'door' && (!e.a || !e.b);
    if (e.kind === 'wall' || e.kind === 'window' || exteriorDoor) {
      segs.push(e.axis === 'h' ? [e.x * RC, e.y * RC, (e.x + 1) * RC, e.y * RC] : [e.x * RC, e.y * RC, e.x * RC, (e.y + 1) * RC]);
    }
  }
  return segs;
}

export function area(r: Rect): number {
  return r.w * r.d;
}

export function bounds(plan: Plan): Rect {
  return { x: 0, y: 0, w: plan.plotW, d: plan.plotD };
}

function overlapsRect(a: Rect, b: Rect): boolean {
  return a.x < b.x + b.w && b.x < a.x + a.w && a.y < b.y + b.d && b.y < a.y + a.d;
}

/** Length of wall shared between a rectangle and the existing rooms. */
function sharedLength(plan: Plan, rect: Rect): number {
  let n = 0;
  for (let i = 0; i < rect.w; i++) {
    if (roomAt(plan, rect.x + i, rect.y - 1)) n++;
    if (roomAt(plan, rect.x + i, rect.y + rect.d)) n++;
  }
  for (let j = 0; j < rect.d; j++) {
    if (roomAt(plan, rect.x - 1, rect.y + j)) n++;
    if (roomAt(plan, rect.x + rect.w, rect.y + j)) n++;
  }
  return n;
}

export function roomRectOk(plan: Plan, rect: Rect): string | null {
  if (![rect.x, rect.y, rect.w, rect.d].every(Number.isInteger)) return 'Rooms sit on whole metres.';
  if (rect.w < 1 || rect.d < 1) return 'Too small.';
  if (rect.x < 0 || rect.y < 0 || rect.x + rect.w > plan.plotW || rect.y + rect.d > plan.plotD) return 'That is outside your land.';
  if (plan.rooms.length >= MAX_ROOMS) return 'Too many rooms.';
  if (plan.rooms.some((r) => overlapsRect(r, rect))) return 'That overlaps another room.';
  if (plan.rooms.length > 0 && sharedLength(plan, rect) === 0) return 'A new room has to touch an existing room.';
  return null;
}

export function roomCost(rect: Rect, kind: RoomKind): number {
  const mul = ROOM_KINDS.find((k) => k.kind === kind)?.priceMul ?? 1;
  return Math.round(area(rect) * BUILD_PRICE * mul);
}

function kindName(plan: Plan, kind: RoomKind): string {
  const base = ROOM_KINDS.find((k) => k.kind === kind)?.name ?? 'Room';
  const n = plan.rooms.filter((r) => r.kind === kind).length;
  return n ? `${base} ${n + 1}` : base;
}

/** Put a door in the middle of the longest boundary a room shares with another room (so new rooms are reachable). */
export function autoDoor(plan: Plan, room: Room): void {
  let best: { key: string; len: number } | null = null;
  const consider = (axis: Axis, fixed: number, from: number, to: number) => {
    // walk along a side collecting cells that touch another room
    const cells: number[] = [];
    for (let t = from; t < to; t++) {
      const [a, b] = axis === 'h' ? edgeCells('h', t, fixed) : edgeCells('v', fixed, t);
      const ra = roomAt(plan, a[0], a[1]);
      const rb = roomAt(plan, b[0], b[1]);
      if (ra && rb && ra !== rb) cells.push(t);
    }
    if (cells.length && (!best || cells.length > best.len)) {
      const t = cells[Math.floor(cells.length / 2)];
      best = { key: axis === 'h' ? edgeKey('h', t, fixed) : edgeKey('v', fixed, t), len: cells.length };
    }
  };
  consider('h', room.y, room.x, room.x + room.w);
  consider('h', room.y + room.d, room.x, room.x + room.w);
  consider('v', room.x, room.y, room.y + room.d);
  consider('v', room.x + room.w, room.y, room.y + room.d);
  if (best) plan.edges[(best as { key: string }).key] = 'door';
}

export function addRoom(plan: Plan, rect: Rect, kind: RoomKind, floor: FloorStyle = 'wood', wall = WALL_COLORS[0].color): { plan: Plan; room: Room } | string {
  const err = roomRectOk(plan, rect);
  if (err) return err;
  const next = clonePlan(plan);
  const room: Room = { id: next.nextRoom++, name: kindName(plan, kind), kind, x: rect.x, y: rect.y, w: rect.w, d: rect.d, floor, wall };
  next.rooms.push(room);
  autoDoor(next, room);
  return { plan: next, room };
}

export function demolishRoom(plan: Plan, id: number): { plan: Plan; refund: number; removed: Room } | string {
  const room = plan.rooms.find((r) => r.id === id);
  if (!room) return 'No such room.';
  if (plan.rooms.length <= 1) return 'You cannot demolish the last room.';
  const next = clonePlan(plan);
  next.rooms = next.rooms.filter((r) => r.id !== id);
  // Drop edge overrides that no longer have a wall under them.
  for (const k of Object.keys(next.edges)) {
    const e = parseEdge(k);
    if (!e || edgeKind(next, e.axis, e.x, e.y) === 'none') delete next.edges[k];
  }
  return { plan: next, refund: Math.floor(roomCost(room, room.kind) * 0.4), removed: room };
}

/** Split a room in two with a new wall. axis 'x': vertical wall on the line x = at; axis 'y': horizontal wall on y = at. */
export function divideRoom(plan: Plan, id: number, axis: 'x' | 'y', at: number): { plan: Plan; cost: number } | string {
  const room = plan.rooms.find((r) => r.id === id);
  if (!room) return 'No such room.';
  if (plan.rooms.length >= MAX_ROOMS) return 'Too many rooms.';
  const lo = axis === 'x' ? room.x : room.y;
  const len = axis === 'x' ? room.w : room.d;
  if (!Number.isInteger(at) || at <= lo || at >= lo + len) return 'Pick a line inside the room.';
  const next = clonePlan(plan);
  const r = next.rooms.find((q) => q.id === id)!;
  const second: Room = { ...r, id: next.nextRoom++, name: kindName(plan, 'living'), kind: 'living' };
  if (axis === 'x') {
    r.w = at - room.x;
    second.x = at;
    second.w = room.x + room.w - at;
  } else {
    r.d = at - room.y;
    second.y = at;
    second.d = room.y + room.d - at;
  }
  next.rooms.push(second);
  autoDoor(next, second);
  const wallLen = axis === 'x' ? room.d : room.w;
  return { plan: next, cost: wallLen * WALL_PRICE };
}

/** Click on an edge: walls become doors, doors become openings (wall knocked through), openings become walls again. Outside: wall → window → front door → wall. */
export function cycleEdge(plan: Plan, axis: Axis, x: number, y: number): { plan: Plan; cost: number; refund: number; state: EdgeKind } | string {
  const kind = edgeKind(plan, axis, x, y);
  if (kind === 'none') return 'There is no wall here.';
  const [a, b] = edgeCells(axis, x, y);
  const interior = !!roomAt(plan, a[0], a[1]) && !!roomAt(plan, b[0], b[1]);
  const next = clonePlan(plan);
  const key = edgeKey(axis, x, y);
  let cost = 0;
  let refund = 0;
  let state: EdgeKind;
  if (interior) {
    if (kind === 'wall') {
      next.edges[key] = 'door';
      cost = DOOR_PRICE;
      state = 'door';
    } else if (kind === 'door') {
      next.edges[key] = 'open';
      state = 'open';
    } else {
      delete next.edges[key];
      cost = WALL_PRICE;
      state = 'wall';
    }
  } else if (kind === 'wall') {
    next.edges[key] = 'window';
    cost = WINDOW_PRICE;
    state = 'window';
  } else if (kind === 'window') {
    for (const [k, v] of Object.entries(next.edges)) {
      if (v !== 'door') continue;
      const e = parseEdge(k);
      if (!e) continue;
      const [ea, eb] = edgeCells(e.axis, e.x, e.y);
      if (!(roomAt(next, ea[0], ea[1]) && roomAt(next, eb[0], eb[1]))) delete next.edges[k]; // only one front door
    }
    next.edges[key] = 'door';
    cost = DOOR_PRICE;
    state = 'door';
  } else {
    delete next.edges[key];
    refund = 0;
    state = 'wall';
  }
  return { plan: next, cost, refund, state };
}

export function paintRoom(plan: Plan, id: number, style: { floor?: FloorStyle; wall?: number; kind?: RoomKind; name?: string }): { plan: Plan; cost: number } | string {
  const room = plan.rooms.find((r) => r.id === id);
  if (!room) return 'No such room.';
  const next = clonePlan(plan);
  const r = next.rooms.find((q) => q.id === id)!;
  let cost = 0;
  if (style.floor && style.floor !== r.floor) {
    r.floor = style.floor;
    cost += area(r) * PAINT_PRICE + area(r) * FLOORS[style.floor].price * 0.2;
  }
  if (style.wall !== undefined && style.wall !== r.wall) {
    r.wall = style.wall;
    cost += area(r) * PAINT_PRICE * 0.5;
  }
  if (style.kind && style.kind !== r.kind) {
    r.kind = style.kind;
    if (/^(Living room|Bedroom|Kitchen|Bathroom|Office|Games room|Cinema room|Hallway)( \d+)?$/.test(r.name)) r.name = kindName(plan, style.kind);
  }
  if (style.name) r.name = style.name.slice(0, 24);
  return { plan: next, cost: Math.round(cost) };
}

export function expandPlot(plan: Plan, dw: number, dd: number): { plan: Plan; cost: number } | string {
  const w = plan.plotW + dw;
  const d = plan.plotD + dd;
  if (dw < 0 || dd < 0 || (dw === 0 && dd === 0)) return 'Pick an amount of land to add.';
  if (w > MAX_PLOT || d > MAX_PLOT) return 'That is the biggest plot the council allows.';
  const next = clonePlan(plan);
  next.plotW = w;
  next.plotD = d;
  return { plan: next, cost: (w * d - plan.plotW * plan.plotD) * LAND_PRICE };
}

// ------------------------------------------------------------------ queries
export function floorArea(plan: Plan): number {
  return plan.rooms.reduce((n, r) => n + area(r), 0);
}

/** Metres: a spot just inside the front door (or the first room) where a person arrives. */
export function spawnPoint(plan: Plan): { x: number; y: number; yaw: number } {
  for (const e of allEdges(plan)) {
    if (e.kind !== 'door' || (e.a && e.b)) continue;
    const southOrEast = !!e.b; // the room is on the far side of the line
    if (e.axis === 'h') return { x: (e.x + 0.5) * RC, y: (e.y + (southOrEast ? 0.6 : -0.6)) * RC, yaw: southOrEast ? Math.PI / 2 : -Math.PI / 2 };
    return { x: (e.x + (southOrEast ? 0.6 : -0.6)) * RC, y: (e.y + 0.5) * RC, yaw: southOrEast ? 0 : Math.PI };
  }
  const r = plan.rooms[0];
  return { x: (r.x + r.w / 2) * RC, y: (r.y + Math.min(r.d - 0.5, 1)) * RC, yaw: Math.PI / 2 };
}

/** True when the metre point is on the floor of some room. */
export function onFloor(plan: Plan, x: number, y: number): boolean {
  return roomAt(plan, Math.floor(x / RC), Math.floor(y / RC)) !== null;
}

function segDist2(px: number, py: number, s: [number, number, number, number]): number {
  const dx = s[2] - s[0];
  const dy = s[3] - s[1];
  const l2 = dx * dx + dy * dy || 1;
  const t = Math.max(0, Math.min(1, ((px - s[0]) * dx + (py - s[1]) * dy) / l2));
  const cx = s[0] + t * dx;
  const cy = s[1] + t * dy;
  return (px - cx) ** 2 + (py - cy) ** 2;
}

/** Would a person-sized disc at (x, y) metres hit a wall or leave the floor? */
export function wallBlocked(plan: Plan, segs: ReadonlyArray<[number, number, number, number]>, x: number, y: number, radius: number): boolean {
  if (!onFloor(plan, x, y)) return true;
  const r2 = (radius + WALL_T / 2) ** 2;
  for (const s of segs) if (segDist2(x, y, s) < r2) return true;
  return false;
}

// ------------------------------------------------------------------ snapshots (shared with the server)
export interface PlanSnapshotItem {
  kind: string;
  x: number;
  y: number;
  rot: number;
}
export interface HomeSnapshot {
  typeId: string;
  name: string;
  plan: Plan;
  items: PlanSnapshotItem[];
}

/** Validate untrusted plan data (from a save file or another player). Returns a clean plan or null. */
export function sanitizePlan(p: unknown): Plan | null {
  const o = p as Partial<Plan> | null;
  if (!o || typeof o !== 'object' || !Array.isArray(o.rooms) || o.rooms.length < 1 || o.rooms.length > MAX_ROOMS) return null;
  const int = (n: unknown, lo: number, hi: number): n is number => Number.isInteger(n) && (n as number) >= lo && (n as number) <= hi;
  if (!int(o.plotW, 1, MAX_PLOT) || !int(o.plotD, 1, MAX_PLOT)) return null;
  const rooms: Room[] = [];
  for (const r of o.rooms as Array<Partial<Room>>) {
    if (!r || !int(r.x, 0, MAX_PLOT) || !int(r.y, 0, MAX_PLOT) || !int(r.w, 1, MAX_PLOT) || !int(r.d, 1, MAX_PLOT) || !int(r.id, 0, 1e6)) return null;
    if (r.x + r.w > o.plotW || r.y + r.d > o.plotD) return null;
    const kind = ROOM_KINDS.some((k) => k.kind === r.kind) ? (r.kind as RoomKind) : 'living';
    const floor = r.floor && r.floor in FLOORS ? (r.floor as FloorStyle) : 'wood';
    const wall = int(r.wall, 0, 0xffffff) ? r.wall : WALL_COLORS[0].color;
    const room: Room = { id: r.id, name: typeof r.name === 'string' ? r.name.replace(/[^\p{L}\p{N} .'-]/gu, '').slice(0, 24) || 'Room' : 'Room', kind, x: r.x, y: r.y, w: r.w, d: r.d, floor, wall };
    if (rooms.some((q) => overlapsRect(q, room) || q.id === room.id)) return null;
    rooms.push(room);
  }
  const edges: Record<string, EdgeState> = {};
  for (const [k, v] of Object.entries(o.edges ?? {})) {
    if (parseEdge(k) && (v === 'door' || v === 'open' || v === 'window') && Object.keys(edges).length < 400) edges[k] = v;
  }
  const maxId = Math.max(...rooms.map((r) => r.id));
  return { plotW: o.plotW, plotD: o.plotD, rooms, edges, nextRoom: int(o.nextRoom, maxId + 1, 1e6) ? o.nextRoom : maxId + 1 };
}
