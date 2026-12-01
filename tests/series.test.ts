import { test } from 'node:test';
import assert from 'node:assert/strict';
import { POINTS, Series, type ClassifiedCar } from '../src/game/series';

const car = (name: string, over: Partial<ClassifiedCar> = {}): ClassifiedCar => ({ name, isPlayer: name === 'Me', finished: true, retired: false, bestLap: 50, ...over });

test('series runs practice -> race -> next round, and ends after the last race', () => {
  const s = new Series(['a', 'b', 'c']);
  assert.deepEqual([s.index, s.phase, s.circuit, s.rounds, s.isLast], [0, 'practice', 'a', 3, false]);
  s.startRace();
  assert.equal(s.phase, 'race');
  s.recordRace([car('Me')]);
  s.advance();
  assert.deepEqual([s.index, s.phase, s.circuit], [1, 'practice', 'b']);
  s.advance();
  assert.ok(s.isLast);
  s.advance();
  assert.equal(s.phase, 'done');
});

test('points follow the F1 scale, DNFs score nothing, wins and podiums are counted', () => {
  const s = new Series(['a', 'b']);
  s.recordRace([car('Me'), car('Rossi'), car('Keller'), car('Duval', { finished: false, retired: true })]);
  s.advance();
  s.recordRace([car('Rossi'), car('Me'), car('Keller'), car('Duval')]);
  const st = s.standings();
  const me = st.find((r) => r.name === 'Me')!;
  const rossi = st.find((r) => r.name === 'Rossi')!;
  assert.equal(me.points, POINTS[0] + POINTS[1]);
  assert.equal(rossi.points, POINTS[1] + POINTS[0]);
  assert.equal(st.find((r) => r.name === 'Duval')!.points, POINTS[3], 'retired scores 0 in round 1, P4 in round 2');
  assert.equal(me.wins, 1);
  assert.equal(me.podiums, 2);
  assert.equal(me.races, 2);
  // Tie on points -> wins -> podiums -> name.
  assert.deepEqual(st.slice(0, 2).map((r) => r.name), ['Me', 'Rossi']);
});

test('recording the same round twice does not double count; a field bigger than 10 gives 0 to the rest', () => {
  const s = new Series(['a']);
  const field = Array.from({ length: 12 }, (_, i) => car(i === 0 ? 'Me' : `Bot${i}`));
  s.recordRace(field);
  s.recordRace(field);
  const st = s.standings();
  assert.equal(st[0].points, 25);
  assert.equal(st.find((r) => r.name === 'Bot11')!.points, 0);
  assert.equal(st.find((r) => r.name === 'Bot9')!.points, 1);
});

test('empty series is rejected', () => {
  assert.throws(() => new Series([]));
});
