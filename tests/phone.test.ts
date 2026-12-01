import assert from 'node:assert/strict';
import { test } from 'node:test';
import { RACE_CONTROL, contactName, conversations, type SmsView } from '../src/ui/phone';
import { Social, BOT_PHONE } from '../src/server/social';

test('conversations group texts by the other number, newest first', () => {
  const me = '555-0111';
  const inbox: SmsView[] = [
    { from: me, to: '555-0222', body: 'hi', t: 1 },
    { from: '555-0333', to: me, body: 'yo', t: 2 },
    { from: '555-0222', to: me, body: 'hey', t: 3 },
    { from: me, to: me, body: 'note to self', t: 4 },
  ];
  const c = conversations(inbox, me);
  assert.deepEqual(c.map((x) => x.with), [me, '555-0222', '555-0333']);
  assert.equal(c[1].msgs.length, 2);
  assert.equal(c[0].last.t, 4);
});

test('the bot number is shown as Race Control and the two constants agree', () => {
  assert.equal(contactName(RACE_CONTROL), 'Race Control');
  assert.equal(RACE_CONTROL, BOT_PHONE);
  assert.equal(contactName('555-0123'), '555-0123');
});

test('texting between two connected players delivers to both and unknown numbers are refused', () => {
  const out: Array<{ id: number; m: Record<string, any> }> = [];
  const social = new Social((id, m) => out.push({ id, m: m as Record<string, any> }));
  social.connect(1, 'Ann');
  social.connect(2, 'Bo');
  const a = social.hello(1, 'Ann', 'cid-ann-0001');
  const b = social.hello(2, 'Bo', 'cid-bo-00002');
  assert.notEqual(a.phone, b.phone);
  assert.match(a.phone, /^555-\d{4}$/);
  social.text(1, { to: b.phone, body: 'see you at the race' });
  const toBo = out.filter((o) => o.id === 2 && o.m.type === 'sms');
  const toAnn = out.filter((o) => o.id === 1 && o.m.type === 'sms');
  assert.equal(toBo.length, 1);
  assert.equal(toBo[0].m.msg.body, 'see you at the race');
  assert.equal(toBo[0].m.msg.from, a.phone);
  assert.equal(toAnn.length, 1, 'the sender sees their own message');
  social.text(1, { to: '555-9999', body: 'anyone?' });
  assert.ok(out.some((o) => o.id === 1 && o.m.type === 'smsErr'));
  social.text(1, { to: b.phone, body: '   ' });
  assert.equal(out.filter((o) => o.id === 2 && o.m.type === 'sms').length, 1, 'blank texts are dropped');
  social.text(1, { to: BOT_PHONE, body: 'help' });
  assert.ok(out.some((o) => o.id === 1 && o.m.type === 'sms' && o.m.msg.from === BOT_PHONE));
  // the same browser gets the same number back, with its history
  const again = social.hello(1, 'Ann', 'cid-ann-0001');
  assert.equal(again.phone, a.phone);
  assert.ok(again.inbox.length >= 2);
});

test('every person gets their own phone number and home address, different on every server too', () => {
  const nums = new Set<string>();
  const addrs = new Set<string>();
  const first: string[] = [];
  for (let run = 0; run < 3; run++) {
    const social = new Social(() => {});
    for (let i = 1; i <= 200; i++) {
      social.connect(i, `P${i}`);
      const h = social.hello(i, `P${i}`, `client-${run}-${i}`);
      if (run === 0) {
        assert.ok(!nums.has(h.phone), 'unique number');
        assert.ok(!addrs.has(h.address), 'unique address');
        nums.add(h.phone);
        addrs.add(h.address);
      }
      if (i === 1) first.push(`${h.phone}|${h.address}`);
    }
  }
  assert.equal(nums.size, 200);
  assert.equal(new Set(first).size, 3, 'the first player does not always get the same number and address');
  assert.ok(![...nums].includes(BOT_PHONE));
});
