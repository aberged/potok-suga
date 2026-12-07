import { beforeEach, describe, expect, it } from 'vitest';
import type { PotokData, PotokLiveMessage, PotokLiveProfile, PotokProfile } from './potok';
import { HOST_GRACE_MS, Room, type RoomSdk } from './net';
import { FREEZE_MS } from './game';
import type { Body } from './physics';

// A live room in one process: what Potok's AppLive does, for pages that are
// Room instances. One row per profile, the sender never hears itself, the
// sender's other pages do. Messages wait in a queue until `flush`, as on the
// wire, where a page sends several before the first one arrives.
const queue: (() => void)[] = [];
function flush() {
  for (const deliver of queue.splice(0)) deliver();
}

class Hub {
  pages: Page[] = [];

  here(): PotokLiveProfile[] {
    const rows = new Map<number, PotokLiveProfile>();
    for (const page of this.pages) {
      if (page.joined && page.profile) {
        rows.set(page.profile.id, { profile_id: page.profile.id, username: page.profile.username, profile_picture_url: '' });
      }
    }
    return [...rows.values()].sort((a, b) => a.username.localeCompare(b.username));
  }

  tell() {
    const profiles = this.here();
    for (const page of this.pages) if (page.joined) page.presence.forEach((listener) => listener(profiles));
  }
}

class Page implements RoomSdk {
  joined = false;
  presence = new Set<(profiles: PotokLiveProfile[]) => void>();
  messages = new Set<(message: PotokLiveMessage) => void>();
  hub: Hub;
  profile: PotokProfile | null;

  constructor(hub: Hub, id: number | null) {
    this.hub = hub;
    this.profile = id === null ? null : ({ id, username: `p${id}` } as PotokProfile);
    hub.pages.push(this);
  }

  getCurrentProfile = async () => this.profile;

  joinLive = async () => {
    this.joined = true;
    this.hub.tell();
    return { ok: true as const, profiles: this.hub.here() };
  };

  leaveLive = async () => {
    this.joined = false;
    this.hub.tell();
    return { ok: true as const };
  };

  broadcast = async (data: object | string) => {
    const copy = JSON.parse(JSON.stringify(data));
    const profile = this.profile!;
    queue.push(() => {
      for (const page of this.hub.pages) {
        if (page === this || !page.joined) continue;
        page.messages.forEach((listener) => listener({ data: copy, profile_id: profile.id, username: profile.username }));
      }
    });
    return { ok: true as const };
  };

  onBroadcast = <T extends object = PotokData>(listener: (message: PotokLiveMessage<T>) => void) => {
    const each = listener as unknown as (message: PotokLiveMessage) => void;
    this.messages.add(each);
    return () => void this.messages.delete(each);
  };

  onPresence = (listener: (profiles: PotokLiveProfile[]) => void) => {
    this.presence.add(listener);
    return () => this.presence.delete(listener);
  };
}

const still = (x: number, y: number): Body => ({ x, y, vx: 0, vy: 0 });

// One clock for every page, as performance.now() is on a real page.
let time = 0;
const clock = () => time;
beforeEach(() => {
  time = 10_000;
  queue.length = 0;
});

function makeRoom(hub: Hub, id: number | null): Room {
  return new Room(new Page(hub, id), new AbortController().signal, clock);
}

async function player(hub: Hub, id: number): Promise<Room> {
  const joined = makeRoom(hub, id);
  expect(await joined.join()).toBe('joined');
  return joined;
}

/** Time passing for every page, the host deciding and everyone sending. */
function run(rooms: { room: Room; own: Body }[], ms: number): number {
  for (let passed = 0; passed < ms; passed += 50) {
    time += 50;
    for (const { room, own } of rooms) {
      room.step(time, 50, own);
      room.send(time, own);
    }
    flush();
  }
  return time;
}

describe('Room', () => {
  it('tells a guest and joins a member', async () => {
    const hub = new Hub();
    expect(await makeRoom(hub, null).join()).toBe('guest');
    const room = await player(hub, 5);
    expect(room.players()).toEqual([5]);
    expect(room.isHost()).toBe(true);
  });

  it('lets the lowest id start a round, which the other page takes as it is', async () => {
    const hub = new Hub();
    const a = await player(hub, 2);
    const b = await player(hub, 1);
    expect(a.players()).toEqual([1, 2]);
    expect(b.isHost()).toBe(true);
    expect(a.isHost()).toBe(false);

    run([{ room: a, own: still(100, 100) }, { room: b, own: still(900, 900) }], HOST_GRACE_MS + 100);
    expect(b.game.phase).toBe('play');
    expect(a.game.round).toBe(b.game.round);
    expect(a.game.it).toBe(b.game.it);
  });

  it('shows the other players where they said they are', async () => {
    const hub = new Hub();
    const a = await player(hub, 1);
    const b = await player(hub, 2);
    const now = run([{ room: a, own: still(120, 340) }, { room: b, own: still(800, 800) }], 100);

    const seen = b.seen(now, 1, still(800, 800));
    expect(seen.find((entry) => entry.profile.profile_id === 1)?.body).toMatchObject({ x: 120, y: 340 });
    expect(seen.find((entry) => entry.me)?.body).toMatchObject({ x: 800, y: 800 });
  });

  it('passes it when the chaser touches someone', async () => {
    const hub = new Hub();
    const a = await player(hub, 1);
    const b = await player(hub, 2);
    run([{ room: a, own: still(100, 100) }, { room: b, own: still(900, 900) }], HOST_GRACE_MS + 100);
    const chaser = a.game.it!;
    const runner = chaser === 1 ? 2 : 1;

    // Wait out the freeze, then put both on the same spot.
    run([{ room: a, own: still(500, 120) }, { room: b, own: still(500, 120) }], FREEZE_MS + 200);
    expect(a.game.it).toBe(runner);
    expect(b.game.it).toBe(runner);
    // Time as it runs from the round's start, standing still included.
    expect(a.game.scores[chaser]).toBeGreaterThanOrEqual(FREEZE_MS);
    expect(a.game.scores[runner]).toBeGreaterThan(0);
  });

  it('goes on with the same round when the host leaves', async () => {
    const hub = new Hub();
    const host = await player(hub, 1);
    const b = await player(hub, 2);
    const c = await player(hub, 3);
    run(
      [{ room: host, own: still(100, 100) }, { room: b, own: still(900, 900) }, { room: c, own: still(100, 900) }],
      HOST_GRACE_MS + 100,
    );
    const round = b.game.round;
    expect(round).not.toBe('');

    host.leave();
    expect(b.players()).toEqual([2, 3]);
    expect(b.isHost()).toBe(true);
    run([{ room: b, own: still(900, 900) }, { room: c, own: still(100, 900) }], 200);
    expect(b.game.round).toBe(round);
    expect(c.game.round).toBe(round);
  });

  it('hands the game over to a newer page of the host, so the round goes on', async () => {
    const hub = new Hub();
    const old = await player(hub, 1);
    const other = await player(hub, 2);
    run([{ room: old, own: still(100, 100) }, { room: other, own: still(900, 900) }], HOST_GRACE_MS + 100);
    const round = other.game.round;
    expect(old.game.phase).toBe('play');

    const fresh = makeRoom(hub, 1);
    fresh.mark = { ...fresh.mark, a: old.mark.a + 1 };
    expect(await fresh.join()).toBe('joined');
    // The new page speaks first, before the old one's next message.
    const pages = [{ room: fresh, own: still(100, 100) }, { room: old, own: still(100, 100) }, { room: other, own: still(900, 900) }];
    // Never, not even for a step, does anyone see an empty game.
    for (let passed = 0; passed < HOST_GRACE_MS + 500; passed += 50) {
      run(pages, 50);
      expect([old.game.round, fresh.game.round, other.game.round]).toEqual([round, round, round]);
    }
    expect(old.active).toBe(false);
    expect(fresh.isHost()).toBe(true);
  });

  it('gives a returning lowest id the game that went on without it', async () => {
    const hub = new Hub();
    const a = await player(hub, 1);
    const b = await player(hub, 2);
    const c = await player(hub, 3);
    const pages = [{ room: a, own: still(100, 100) }, { room: b, own: still(900, 900) }, { room: c, own: still(100, 900) }];
    run(pages, HOST_GRACE_MS + 100);
    const round = b.game.round;

    // Away for a while: b hosts, the round runs on.
    a.leave();
    run(pages.slice(1), 5_000);
    expect(b.isHost()).toBe(true);
    const left = b.game.leftMs;

    // Back, and the host again: it goes on from b's game, not its own old one.
    expect(await a.rejoin()).toBe('joined');
    expect(a.isHost()).toBe(true);
    for (let passed = 0; passed < HOST_GRACE_MS + 500; passed += 50) {
      run(pages, 50);
      expect([a.game.round, b.game.round, c.game.round]).toEqual([round, round, round]);
    }
    expect(Math.abs(a.game.leftMs - (left - HOST_GRACE_MS - 500))).toBeLessThan(200);
    expect(b.game.leftMs).toBeCloseTo(a.game.leftMs, -3);
  });

  it('lets only the latest page of a profile play, until the other asks back', async () => {
    const hub = new Hub();
    const old = await player(hub, 1);
    const other = await player(hub, 2);
    old.mark = { ...old.mark, a: old.mark.a - 10_000 };
    const fresh = await player(hub, 1);
    expect(old.players()).toEqual([1, 2]);

    const now = run(
      [{ room: old, own: still(100, 100) }, { room: fresh, own: still(300, 300) }, { room: other, own: still(900, 900) }],
      HOST_GRACE_MS + 100,
    );
    expect(old.active).toBe(false);
    expect(fresh.active).toBe(true);
    expect(fresh.isHost()).toBe(true);
    // The watching page shows its profile where the playing page is.
    expect(old.seen(now, 1, still(100, 100)).find((entry) => entry.me)?.body).toMatchObject({ x: 300, y: 300 });
    // And the other player sees one of it, from the page that plays.
    expect(other.seen(now, 1, still(900, 900)).find((entry) => entry.profile.profile_id === 1)?.body).toMatchObject({ x: 300, y: 300 });

    expect(old.claim()).toMatchObject({ x: 300, y: 300 });
    run(
      [{ room: old, own: still(310, 310) }, { room: fresh, own: still(300, 300) }, { room: other, own: still(900, 900) }],
      200,
    );
    expect(old.active).toBe(true);
    expect(fresh.active).toBe(false);
    expect(old.game.round).toBe(other.game.round);
  });

  it('pays no attention to a member who sends without being in the room', async () => {
    const hub = new Hub();
    const a = await player(hub, 1);
    const outside = new Page(hub, 9);
    await outside.broadcast({ t: 's', p: 'x', a: 1, x: 10, y: 10, vx: 0, vy: 0 });
    flush();
    expect(a.seen(time, 1, still(500, 500)).map((entry) => entry.profile.profile_id)).toEqual([1]);
  });

  it('sends about 20 messages a second while moving, and once a second standing', async () => {
    const hub = new Hub();
    const a = await player(hub, 1);
    await player(hub, 2);
    let now = time + 10_000;
    let body: Body = { x: 100, y: 100, vx: 300, vy: 0 };
    const before = a.sent;
    for (let frame = 0; frame < 60; frame++) {
      now += 1000 / 60;
      body = { ...body, x: body.x + 5 };
      a.send(now, body);
    }
    const moving = a.sent - before;
    expect(moving).toBeGreaterThanOrEqual(19);
    expect(moving).toBeLessThanOrEqual(23);

    const standing = a.sent;
    body = { ...body, vx: 0 };
    for (let frame = 0; frame < 120; frame++) {
      now += 1000 / 60;
      a.send(now, body);
    }
    // One for coming to a stop, then the host's game and the state once a second.
    expect(a.sent - standing).toBeLessThanOrEqual(6);
  });
});
