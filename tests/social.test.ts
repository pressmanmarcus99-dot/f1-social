import assert from 'node:assert/strict';
import { test } from 'node:test';
import { Social } from '../src/server/social';
import { World } from '../src/server/world';
import { newPlan } from '../src/watch/catalog';

type Out = Array<{ id: number; m: Record<string, any> }>;
const mk = () => {
  const out: Out = [];
  return { out, s: new Social((id, m) => out.push({ id, m: m as Record<string, any> })) };
};

test('people who have not picked a name are Guest plus the end of their number, so nobody looks the same', () => {
  const { s } = mk();
  s.connect(1, 'Driver');
  s.connect(2, 'Driver');
  const a = s.hello(1, 'Driver', 'cid-aaaaaa');
  const b = s.hello(2, 'Driver', 'cid-bbbbbb');
  assert.match(a.name, /^Guest \d{4}$/);
  assert.notEqual(a.name, b.name);
  assert.equal(s.hello(1, 'Maya', 'cid-aaaaaa').name, 'Maya');
});

test('a published home can be visited by address with its rooms and furniture; bad data is refused', () => {
  const { s, out } = mk();
  s.connect(1, 'A');
  s.connect(2, 'B');
  const a = s.hello(1, 'A', 'cid-aaaaaa');
  s.hello(2, 'B', 'cid-bbbbbb');
  const plan = JSON.parse(JSON.stringify(newPlan('flat')));
  s.publishHome(1, { typeId: 'flat', name: 'My flat', plan, items: [{ kind: 'sofa', x: 4, y: 4, rot: 0 }, { kind: 'ufo', x: 1, y: 1, rot: 0 }, { kind: 'bed', x: 1.5, y: 1, rot: 0 }] });
  s.visit(2, a.address);
  const info = out.filter((o) => o.id === 2 && o.m.type === 'homeInfo').at(-1)!.m;
  assert.equal(info.owner, 'A');
  assert.equal(info.home.plan.rooms.length, 4);
  assert.deepEqual(info.home.items.map((i: { kind: string }) => i.kind), ['sofa'], 'unknown kinds and fractional positions are dropped');
  s.publishHome(1, { typeId: 'x', plan: { rooms: 'nope' }, items: [] });
  s.visit(2, a.address);
  assert.equal(out.filter((o) => o.id === 2 && o.m.type === 'homeInfo').at(-1)!.m.home.name, 'My flat', 'a broken publish changes nothing');
  s.visit(2, '1 Nowhere Street');
  assert.ok(out.some((o) => o.id === 2 && o.m.type === 'visitErr'));
});

test('the world routes a home message to the right place (the plan inside it, not the whole message)', () => {
  const out: Out = [];
  const w = new World((id, m) => out.push({ id, m: m as Record<string, any> }), { botChannels: 1 });
  w.connect(1);
  w.connect(2);
  w.message(1, { type: 'hello', name: 'A', cid: 'cid-aaaaaa' });
  w.message(2, { type: 'hello', name: 'B', cid: 'cid-bbbbbb' });
  const addr = out.filter((o) => o.id === 1 && o.m.type === 'welcome').at(-1)!.m.address;
  assert.ok(addr, 'the hello with a client id assigns an address');
  assert.equal(out.find((o) => o.id === 1 && o.m.type === 'welcome')!.m.address, '', 'the bare connection has none');
  w.message(1, { type: 'home', home: { typeId: 'studio', name: 'Studio', plan: newPlan('studio'), items: [{ kind: 'bed', x: 6, y: 6, rot: 0 }] } });
  w.message(2, { type: 'visit', address: addr });
  assert.equal(out.filter((o) => o.id === 2 && o.m.type === 'homeInfo').at(-1)!.m.home.items.length, 1);
});

test('people in the same place see each other; when one leaves the other is told the room is empty', () => {
  const { s, out } = mk();
  for (const [id, n] of [[1, 'A'], [2, 'B']] as const) {
    s.connect(id, n);
    s.hello(id, n, `cid-${n}${n}${n}${n}${n}${n}`);
    s.setPlace(id, 'home:1 Test Road');
    s.setPos(id, { x: id, y: 1, z: 0, yaw: 0, pose: 'stand' });
  }
  s.tick(0.2);
  assert.equal(out.filter((o) => o.id === 1 && o.m.type === 'crowd').at(-1)!.m.people[0].name, 'B');
  s.setPlace(2, 'race:w1');
  out.length = 0;
  s.tick(0.2);
  assert.deepEqual(out.filter((o) => o.id === 1 && o.m.type === 'crowd').at(-1)!.m.people, []);
  // other places are separate
  s.setPos(2, { x: 1, y: 1, z: 0, yaw: 0, pose: 'sit' });
  out.length = 0;
  s.tick(0.2);
  assert.deepEqual(out.filter((o) => o.id === 1 && o.m.type === 'crowd').at(-1)!.m.people, []);
});

test('watch-party TV: the channel is shared, watchers are counted, and it disappears when everyone stops', () => {
  const { s, out } = mk();
  for (const id of [1, 2]) {
    s.connect(id, `P${id}`);
    s.hello(id, `P${id}`, `cid-pp${id}pp${id}`);
    s.setPlace(id, 'home:9 Test Road');
  }
  s.tvMessage(1, { ch: 'w2', watching: true });
  s.tvMessage(2, { watching: true });
  let last = out.filter((o) => o.id === 1 && o.m.type === 'tv').at(-1)!.m;
  assert.equal(last.watchers, 2);
  assert.equal(last.ch, 'w2');
  s.tvMessage(2, { ch: 'w3' });
  last = out.filter((o) => o.id === 1 && o.m.type === 'tv').at(-1)!.m;
  assert.equal(last.ch, 'w3');
  s.setPlace(2, 'race:w1'); // leaving the home stops watching
  last = out.filter((o) => o.id === 1 && o.m.type === 'tv').at(-1)!.m;
  assert.equal(last.watchers, 1);
});
