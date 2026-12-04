import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { Presence } from '../src/presence.ts';

class FakeSocket extends EventTarget {
  sent: any[] = [];
  closed = false;
  send(text: string) {
    this.sent.push(JSON.parse(text));
  }
  close() {
    this.closed = true;
  }
  receive(message: object) {
    this.dispatchEvent(new MessageEvent('message', { data: JSON.stringify(message) }));
  }
  end(code: number) {
    this.dispatchEvent(Object.assign(new Event('close'), { code, reason: '' }));
  }
}

function setUp(t: TestContext) {
  t.mock.timers.enable({ apis: ['Date'], now: 1_000_000 });
  t.mock.method(console, 'warn', () => {});
  t.mock.method(console, 'log', () => {});
  const values = new Map<string, unknown>();
  let alarm: number | null = null;
  const storage = {
    get: async <T>(key: string) => values.get(key) as T | undefined,
    put: async (key: string, value: number) => void values.set(key, value),
    getAlarm: async () => alarm,
    setAlarm: async (time: number) => void (alarm = time),
  };
  const sockets: FakeSocket[] = [];
  const open = () => {
    sockets.push(new FakeSocket());
    return sockets.at(-1);
  };
  const create = () => new Presence({ storage }, { DISCORD_TOKEN: 'token' }, open);
  /** Runs the alarms that are due within this many seconds. */
  const pass = async (presence: Presence, seconds: number) => {
    const end = Date.now() + seconds * 1000;
    while (alarm !== null && alarm <= end) {
      t.mock.timers.setTime(Math.max(alarm, Date.now()));
      alarm = null;
      await presence.alarm();
    }
    t.mock.timers.setTime(end);
  };
  return { create, pass, sockets };
}

test('logs in with a status, then sends heartbeats', async (t) => {
  const { create, pass, sockets } = setUp(t);
  const presence = create();
  await presence.fetch();
  await pass(presence, 0);
  sockets[0]!.receive({ op: 10, d: { heartbeat_interval: 41250 } });
  assert.equal(sockets[0]!.sent[0].op, 2);
  assert.equal(sockets[0]!.sent[0].d.token, 'token');
  assert.equal(sockets[0]!.sent[0].d.presence.activities[0].state, 'cs2stats.online');
  sockets[0]!.receive({ op: 0, t: 'READY', s: 1 });
  await pass(presence, 30);
  assert.deepEqual(sockets[0]!.sent[1], { op: 1, d: 1 });
  assert.equal(sockets[0]!.sent[2].op, 3);
  assert.equal(sockets[0]!.sent[2].d.status, 'online');
  sockets[0]!.receive({ op: 11 });
  assert.equal(await (await presence.fetch()).text(), 'online');
  assert.equal(sockets.length, 1);
});

test('connects again when Discord stops answering or asks for it', async (t) => {
  const { create, pass, sockets } = setUp(t);
  const presence = create();
  await presence.fetch();
  await pass(presence, 0);
  sockets[0]!.receive({ op: 10 });
  await pass(presence, 120);
  assert.equal(sockets[0]!.closed, true);
  assert.equal(sockets.length, 2);
  sockets[1]!.receive({ op: 10 });
  sockets[1]!.receive({ op: 7 });
  assert.equal(sockets[1]!.closed, true);
  await pass(presence, 120);
  assert.equal(sockets.length, 3);
});

test('never logs in too often, even when removed from memory each time', async (t) => {
  const { create, pass, sockets } = setUp(t);
  await create().fetch();
  for (let i = 0; i < 24 * 60 * 2; i++) {
    await pass(create(), 30);
    sockets.at(-1)!.end(1006);
  }
  assert.ok(sockets.length > 600 && sockets.length <= 721, `${sockets.length} logins`);
});

test('waits an hour after a wrong token', async (t) => {
  const { create, pass, sockets } = setUp(t);
  const presence = create();
  await presence.fetch();
  await pass(presence, 0);
  sockets[0]!.end(4004);
  await new Promise(setImmediate);
  await pass(presence, 59 * 60);
  assert.equal(sockets.length, 1);
  await pass(presence, 2 * 60);
  assert.equal(sockets.length, 2);
});
