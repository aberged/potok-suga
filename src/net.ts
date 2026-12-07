// The game's side of the app's live room: who is there, what they send, and
// what this page sends. Nothing goes through Potok but `broadcast`, so every
// page keeps its own picture of the room and the host's game.

import type { PotokLiveMessage, PotokLiveProfile, PotokSdk } from './potok';
import {
  decide,
  gameMessage,
  gameOf,
  hostOf,
  newer,
  readMessage,
  stateMessage,
  tick,
  waiting,
  type Game,
  type GameMessage,
  type Message,
  type PageMark,
  type Placing,
} from './game';
import { distance, predict, type Body, type Point } from './physics';

/** While moving, a page tells where it is this often: 20 a second, the rest is guessed. */
export const STATE_EVERY_MS = 50;
/** Frames come every 16.7 ms at 60 Hz, so three of them may add up to just under 50. */
const SEND_SLACK_MS = 4;
/** Standing still, once a second, so a newcomer sees everyone. */
export const STILL_EVERY_MS = 1_000;
/** The host repeats the game this often, for whoever came in late. */
export const GAME_EVERY_MS = 1_000;
/** A new host waits this long for the old host's game before starting from nothing. */
export const HOST_GRACE_MS = 1_500;
/** How quickly a drawn player catches up with where they probably are (per second). */
const SMOOTHING = 12;
/** Further than this, a drawn player jumps rather than glides. */
const SNAP = 200;

export type JoinResult = 'joined' | 'guest' | 'not_a_member' | 'unavailable' | 'failed';

/** Someone else in the room, as this page last heard from them. */
type Remote = {
  mark: PageMark | null;
  body: Body | null;
  heardAt: number;
  /** Where they are drawn: glides toward where they probably are. */
  shown: Body | null;
};

export type Seen = { profile: PotokLiveProfile; body: Body; me: boolean };

/** The calls the room needs: `window.potok` on the page, a stand-in in tests. */
export type RoomSdk = Pick<
  PotokSdk,
  'getCurrentProfile' | 'joinLive' | 'leaveLive' | 'broadcast' | 'onBroadcast' | 'onPresence'
>;

function randomId(): string {
  const bytes = new Uint8Array(8);
  crypto.getRandomValues(bytes);
  return Array.from(bytes, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

function glide(shown: Body | null, target: Body, dtSeconds: number): Body {
  if (!shown || distance(shown, target) > SNAP) return target;
  const share = 1 - Math.exp(-dtSeconds * SMOOTHING);
  return {
    x: shown.x + (target.x - shown.x) * share,
    y: shown.y + (target.y - shown.y) * share,
    vx: target.vx,
    vy: target.vy,
  };
}

export class Room {
  /** This page: a random id, and when it came in. The latest page of a profile plays. */
  mark: PageMark = { p: randomId(), a: Date.now() };
  meId: number | null = null;
  profiles: PotokLiveProfile[] = [];
  game: Game = waiting();
  /** False while another page of the same profile plays: this one only watches. */
  active = true;
  joined = false;
  /** Messages this page has sent, for checks. */
  sent = 0;

  /** Something the HUD shows changed: who is there, the phase, who is it, or who plays. */
  onChange: () => void = () => {};
  /** The host saw a round end: save it. */
  onFinished: (round: string, ranking: Placing[]) => void = () => {};

  private remotes = new Map<number, Remote>();
  /** The page of this profile that plays, while this one watches. */
  private mirror: Remote = { mark: null, body: null, heardAt: 0, shown: null };
  private latestOther: PageMark | null = null;
  private wasHost = false;
  private hostSince = 0;
  private gameHeardAt = -Infinity;
  private gameDirty = false;
  private stateSentAt = -Infinity;
  private gameSentAt = -Infinity;
  private sentBody: Body | null = null;
  private warned = new Set<string>();
  private sdk: RoomSdk;
  private signal: AbortSignal;
  /** The same clock as the `now` the loop passes in: `performance.now()` on the page. */
  private clock: () => number;

  constructor(
    sdk: RoomSdk = window.potok,
    signal: AbortSignal = potok.abortController.signal,
    clock: () => number = () => performance.now(),
  ) {
    this.sdk = sdk;
    this.signal = signal;
    this.clock = clock;
  }

  async join(): Promise<JoinResult> {
    const profile = await this.sdk.getCurrentProfile();
    if (!profile) return 'guest';
    this.meId = profile.id;

    // Listeners first: joinLive tells onPresence too.
    const stops = [
      this.sdk.onPresence((profiles) => this.presence(profiles)),
      this.sdk.onBroadcast((message) => this.receive(message)),
    ];
    this.signal.addEventListener('abort', () => stops.forEach((stop) => stop()), { once: true });

    const reply = await this.sdk.joinLive();
    if (!reply.ok) {
      if (reply.error === 'not_a_member' || reply.error === 'unavailable') return reply.error;
      return reply.error === 'forbidden' ? 'guest' : 'failed';
    }

    this.joined = true;
    this.presence(reply.profiles);
    return 'joined';
  }

  players(): number[] {
    return this.profiles.map((profile) => profile.profile_id);
  }

  host(): number | null {
    return hostOf(this.players());
  }

  isHost(): boolean {
    return this.active && this.meId !== null && this.host() === this.meId;
  }

  /** Back to playing on this page; the other page of the same profile goes to watching. */
  claim(): Body | null {
    this.mark = { p: this.mark.p, a: Math.max(Date.now(), (this.latestOther?.a ?? 0) + 1) };
    this.active = true;
    this.stateSentAt = -Infinity;
    this.gameDirty = true;
    this.hostChanged(this.clock());
    this.onChange();
    return this.mirror.body;
  }

  /**
   * Out of the room while the page is not on screen: a hidden page sends
   * nothing, so as the host it would stop the game, and as a player it would
   * stand still to be caught. The others hear it leave.
   */
  leave() {
    if (!this.joined) return;
    this.joined = false;
    this.profiles = [];
    this.remotes.clear();
    // The game goes on without this page: back in, it takes the game it hears.
    this.game = waiting();
    this.gameHeardAt = -Infinity;
    this.hostChanged(this.clock());
    this.onChange();
    void this.sdk.leaveLive();
  }

  /** Back on screen: in again, and this page plays, as it is the one being looked at. */
  async rejoin(): Promise<JoinResult> {
    if (this.joined || this.meId === null) return this.joined ? 'joined' : 'guest';
    this.claim();
    const reply = await this.sdk.joinLive();
    if (!reply.ok) return reply.error === 'not_a_member' || reply.error === 'unavailable' ? reply.error : 'failed';
    this.joined = true;
    this.presence(reply.profiles);
    return 'joined';
  }

  private presence(profiles: PotokLiveProfile[]) {
    // Late news from before leaving; joining tells the room again anyway.
    if (!this.joined) return;
    this.profiles = [...profiles].sort((a, b) => a.profile_id - b.profile_id);
    const here = new Set(this.players());
    for (const id of this.remotes.keys()) if (!here.has(id)) this.remotes.delete(id);
    for (const id of here) {
      if (id !== this.meId && !this.remotes.has(id)) {
        this.remotes.set(id, { mark: null, body: null, heardAt: 0, shown: null });
      }
    }

    // Someone came or went: tell where this page is and what the game is,
    // now rather than at the next repeat, for the newcomer.
    this.stateSentAt = -Infinity;
    this.gameDirty = true;
    this.hostChanged(this.clock());
    this.onChange();
  }

  /**
   * Keeps track of becoming the host. A page that stops being the host (a
   * lower id came, or a newer page of its profile) hands the game over first,
   * so the new host goes on with the same round.
   */
  private hostChanged(now: number) {
    const host = this.isHost();
    if (host && !this.wasHost) this.hostSince = now;
    if (!host && this.wasHost && this.joined) this.broadcast(gameMessage(this.mark, this.game));
    this.wasHost = host;
  }

  private receive(message: PotokLiveMessage) {
    if (!this.joined) return;
    const from = message.profile_id;
    // A member may send without being in the room: only those here play.
    if (!this.profiles.some((profile) => profile.profile_id === from)) return;
    const data = readMessage(message.data);
    if (!data) return;
    const mark: PageMark = { p: data.p, a: data.a };
    const now = this.clock();

    if (from === this.meId) {
      // Another page of this profile. The one that came in later plays.
      if (!newer(mark, this.mark)) {
        // An older page that was the host, handing its game over before it
        // goes quiet: the game to go on with.
        if (data.t === 'g' && this.isHost() && !this.deciding(now)) this.adopt(data, now);
        return;
      }
      if (!this.latestOther || newer(mark, this.latestOther)) this.latestOther = mark;
      if (this.active) {
        this.active = false;
        this.hostChanged(now);
        this.onChange();
      }
      this.take(this.mirror, data, mark, now, from);
      return;
    }

    const remote = this.remotes.get(from);
    if (remote) this.take(remote, data, mark, now, from);
  }

  private take(remote: Remote, data: Message, mark: PageMark, now: number, from: number) {
    // An older page of the same person, still talking before it heard the new one.
    if (remote.mark && remote.mark.p !== mark.p && newer(remote.mark, mark)) return;
    remote.mark = mark;

    if (data.t === 's') {
      remote.body = { x: data.x, y: data.y, vx: data.vx, vy: data.vy };
      remote.heardAt = now;
      return;
    }
    // The host's game; or, while this page has just become the host and does
    // not decide yet, the game the one before hands over.
    if (this.isHost() ? !this.deciding(now) : from === this.host()) this.adopt(data, now);
  }

  private adopt(message: GameMessage, now: number) {
    const before = this.game;
    this.game = gameOf(message);
    this.gameHeardAt = now;
    if (before.phase !== this.game.phase || before.it !== this.game.it || before.round !== this.game.round) {
      this.onChange();
    }
  }

  /**
   * The host decides and tells the game. A new host goes on with the game it
   * heard; with none, it gives the old host a moment to hand it over before
   * starting from nothing, and says nothing meanwhile, or everyone would take
   * its empty game.
   */
  private deciding(now: number): boolean {
    if (!this.isHost()) return false;
    return now - this.gameHeardAt < GAME_EVERY_MS * 2 || now - this.hostSince >= HOST_GRACE_MS;
  }

  /** One step of time. The host also decides, from where it sees everyone. */
  step(now: number, dtMs: number, own: Body) {
    const before = this.game;
    this.game = tick(this.game, dtMs);

    if (this.meId !== null && this.deciding(now)) {
      const at = new Map<number, Point>([[this.meId, own]]);
      for (const [id, remote] of this.remotes) {
        if (remote.body) at.set(id, predict(remote.body, now - remote.heardAt));
      }
      const decision = decide(this.game, this.players(), at);
      this.game = decision.game;
      if (decision.changed) this.gameDirty = true;
      if (decision.finished) this.onFinished(this.game.round, decision.finished);
    }

    if (before.phase !== this.game.phase || before.it !== this.game.it || before.round !== this.game.round) {
      this.onChange();
    }
  }

  /** Tells the room where this page is and, from the host, the game. */
  send(now: number, own: Body) {
    if (!this.joined || !this.active) return;

    const moving = Math.hypot(own.vx, own.vy) > 1;
    const moved = !this.sentBody || Math.round(own.x) !== this.sentBody.x || Math.round(own.y) !== this.sentBody.y;
    const since = now - this.stateSentAt;
    if (((moving || moved) && since >= STATE_EVERY_MS - SEND_SLACK_MS) || since >= STILL_EVERY_MS) {
      const message = stateMessage(this.mark, own);
      this.sentBody = { x: message.x, y: message.y, vx: message.vx, vy: message.vy };
      this.stateSentAt = now;
      this.broadcast(message);
    }

    if (this.deciding(now) && (this.gameDirty || now - this.gameSentAt >= GAME_EVERY_MS)) {
      this.gameDirty = false;
      this.gameSentAt = now;
      this.broadcast(gameMessage(this.mark, this.game));
    }
  }

  private broadcast(message: object) {
    this.sent += 1;
    void this.sdk.broadcast(message).then((reply) => {
      // Over the limit the next message soon says the same: skip it.
      if (reply.ok || reply.error === 'rate_limited' || this.warned.has(reply.error)) return;
      this.warned.add(reply.error);
      console.warn('suga: broadcast', reply.error);
    });
  }

  /** Everyone to draw, where they are now: this page's own player as it moves, the rest glided. */
  seen(now: number, dtSeconds: number, own: Body): Seen[] {
    return this.profiles.flatMap((profile): Seen[] => {
      if (profile.profile_id === this.meId) {
        if (this.active) return [{ profile, body: own, me: true }];
        const mirror = this.mirror;
        if (!mirror.body) return [];
        mirror.shown = glide(mirror.shown, predict(mirror.body, now - mirror.heardAt), dtSeconds);
        return [{ profile, body: mirror.shown, me: true }];
      }

      const remote = this.remotes.get(profile.profile_id);
      if (!remote?.body) return [];
      remote.shown = glide(remote.shown, predict(remote.body, now - remote.heardAt), dtSeconds);
      return [{ profile, body: remote.shown, me: false }];
    });
  }
}
