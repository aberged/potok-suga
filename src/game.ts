// The rules of the game and the shape of what goes through the live room.
// Pure functions: the host page runs `decide`, every page runs `tick`.

import { ARENA, RADIUS, distance, type Body, type Point } from './physics';

/** wait: fewer than two players; play: a round runs; end: a round's results are on screen. */
export type Phase = 'wait' | 'play' | 'end';

export const MIN_PLAYERS = 2;
export const ROUND_MS = 60_000;
export const END_MS = 6_000;
/** Whoever was just tagged stands still this long, so the other one gets away. */
export const FREEZE_MS = 1_500;
/** A touch: the circles meet, give or take a little for the time messages take. */
export const TAG_REACH = 2 * RADIUS + 6;
/** Scores in one message at most: a few hundred bytes, far under the room's 4 KB. */
export const MAX_PLAYERS = 64;

/** The game as the host keeps it, and as every page shows it. */
export type Game = {
  phase: Phase;
  /** Names the round, so its result is saved once even if two pages thought they were the host. */
  round: string;
  /** The profile who is it, or null outside a round. */
  it: number | null;
  /** How long it still stands still. */
  frozenMs: number;
  /** In play the round's time left; in end how long the results stay. */
  leftMs: number;
  /** Milliseconds each player has been it this round. */
  scores: Record<number, number>;
};

export function waiting(): Game {
  return { phase: 'wait', round: '', it: null, frozenMs: 0, leftMs: 0, scores: {} };
}

/** The host: the lowest profile id in the room. Every page works it out from the same list. */
export function hostOf(players: readonly number[]): number | null {
  return players.length === 0 ? null : Math.min(...players);
}

/** Time passing, the same on every page: clocks run down and whoever is it collects time. */
export function tick(game: Game, dtMs: number): Game {
  if (game.phase === 'wait') return game;

  const scores = { ...game.scores };
  if (game.phase === 'play' && game.it !== null) scores[game.it] = (scores[game.it] ?? 0) + dtMs;

  return {
    ...game,
    scores,
    frozenMs: Math.max(0, game.frozenMs - dtMs),
    leftMs: Math.max(0, game.leftMs - dtMs),
  };
}

export type Placing = { profile_id: number; it_ms: number };

export type Decision = {
  game: Game;
  /** Worth telling the others at once, not only with the next second's repeat. */
  changed: boolean;
  /** Set when a round has just ended: the players who stayed to the end, best first. */
  finished?: Placing[];
};

function pick(players: readonly number[], random: () => number, except: number | null = null): number {
  const choice = players.filter((id) => id !== except);
  const from = choice.length > 0 ? choice : players;
  return from[Math.min(from.length - 1, Math.floor(random() * from.length))];
}

function roundName(random: () => number): string {
  return Math.floor(random() * 36 ** 8).toString(36).padStart(8, '0');
}

function start(players: readonly number[], random: () => number): Game {
  return {
    phase: 'play',
    round: roundName(random),
    it: pick(players, random),
    frozenMs: FREEZE_MS,
    leftMs: ROUND_MS,
    scores: Object.fromEntries(players.map((id) => [id, 0])),
  };
}

/** Best first: the least time as it, then the lower id, so every page ranks the same. */
export function ranking(scores: Record<number, number>, players: readonly number[]): Placing[] {
  return players
    .map((id) => ({ profile_id: id, it_ms: Math.round(scores[id] ?? 0) }))
    .sort((a, b) => a.it_ms - b.it_ms || a.profile_id - b.profile_id);
}

/**
 * What only the host decides, after `tick`: rounds starting and ending, and
 * who is it. `players` are the profiles in the room, `at` where each one is
 * as this page sees it.
 */
export function decide(
  game: Game,
  players: readonly number[],
  at: ReadonlyMap<number, Point>,
  random: () => number = Math.random,
): Decision {
  const enough = players.length >= MIN_PLAYERS;

  if (game.phase === 'wait') {
    return enough ? { game: start(players, random), changed: true } : { game, changed: false };
  }

  if (game.phase === 'end') {
    if (game.leftMs > 0) return { game, changed: false };
    return { game: enough ? start(players, random) : waiting(), changed: true };
  }

  if (!enough) return { game: waiting(), changed: true };

  // Newcomers join the round with no time as it. Who left keeps their time,
  // for coming back, unless the message would grow past what others read.
  let scores = game.scores;
  const newcomers = players.filter((id) => !(id in scores));
  if (newcomers.length > 0) scores = { ...scores, ...Object.fromEntries(newcomers.map((id) => [id, 0])) };
  if (Object.keys(scores).length > MAX_PLAYERS) {
    scores = Object.fromEntries(players.map((id) => [id, scores[id] ?? 0]));
  }

  if (game.leftMs <= 0) {
    return {
      game: { ...game, scores, phase: 'end', it: null, frozenMs: 0, leftMs: END_MS },
      changed: true,
      finished: ranking(scores, players),
    };
  }

  // It left the room: someone else is it.
  if (game.it === null || !players.includes(game.it)) {
    return { game: { ...game, scores, it: pick(players, random), frozenMs: FREEZE_MS }, changed: true };
  }

  const chaser = at.get(game.it);
  if (game.frozenMs <= 0 && chaser) {
    const touched = players.find((id) => {
      const runner = at.get(id);
      return id !== game.it && runner !== undefined && distance(chaser, runner) < TAG_REACH;
    });
    if (touched !== undefined) {
      return { game: { ...game, scores, it: touched, frozenMs: FREEZE_MS }, changed: true };
    }
  }

  return { game: scores === game.scores ? game : { ...game, scores }, changed: scores !== game.scores };
}

// --- Messages

/** Which page of a profile sent it: a random id, and when that page came in. */
export type PageMark = { p: string; a: number };

/** Where the sender's player is, 20 times a second while it moves. */
export type StateMessage = PageMark & { t: 's'; x: number; y: number; vx: number; vy: number };

/** The host's game, at every change and once a second. Times are what is left, as clocks differ. */
export type GameMessage = PageMark & {
  t: 'g';
  ph: Phase;
  r: string;
  it: number | null;
  fz: number;
  left: number;
  sc: Record<string, number>;
};

export type Message = StateMessage | GameMessage;

/** A page that came in later wins; on the same moment, the larger id. */
export function newer(a: PageMark, b: PageMark): boolean {
  return a.a !== b.a ? a.a > b.a : a.p > b.p;
}

export function stateMessage(mark: PageMark, body: Body): StateMessage {
  return {
    t: 's',
    p: mark.p,
    a: mark.a,
    x: Math.round(body.x),
    y: Math.round(body.y),
    vx: Math.round(body.vx),
    vy: Math.round(body.vy),
  };
}

export function gameMessage(mark: PageMark, game: Game): GameMessage {
  return {
    t: 'g',
    p: mark.p,
    a: mark.a,
    ph: game.phase,
    r: game.round,
    it: game.it,
    fz: Math.round(game.frozenMs),
    left: Math.round(game.leftMs),
    sc: Object.fromEntries(Object.entries(game.scores).map(([id, ms]) => [id, Math.round(ms)])),
  };
}

const MAX_SPEED = 1000;

function finite(value: unknown): value is number {
  return typeof value === 'number' && Number.isFinite(value);
}

function clamp(value: number, low: number, high: number): number {
  return Math.min(high, Math.max(low, value));
}

function profileId(value: unknown): value is number {
  return Number.isSafeInteger(value) && (value as number) > 0;
}

/** Whatever another page sent, as one of ours or null: the sender is Potok's word, `data` is not. */
export function readMessage(data: unknown): Message | null {
  if (typeof data !== 'object' || data === null) return null;
  const message = data as Record<string, unknown>;
  if (typeof message.p !== 'string' || message.p.length === 0 || message.p.length > 40) return null;
  if (!finite(message.a)) return null;
  const mark = { p: message.p, a: message.a };

  if (message.t === 's') {
    const { x, y, vx, vy } = message;
    if (!finite(x) || !finite(y) || !finite(vx) || !finite(vy)) return null;
    return {
      t: 's',
      ...mark,
      x: clamp(x, 0, ARENA),
      y: clamp(y, 0, ARENA),
      vx: clamp(vx, -MAX_SPEED, MAX_SPEED),
      vy: clamp(vy, -MAX_SPEED, MAX_SPEED),
    };
  }

  if (message.t === 'g') {
    const { ph, r, it, fz, left, sc } = message;
    if (ph !== 'wait' && ph !== 'play' && ph !== 'end') return null;
    if (typeof r !== 'string' || r.length > 40) return null;
    if (it !== null && !profileId(it)) return null;
    if (!finite(fz) || !finite(left)) return null;
    if (typeof sc !== 'object' || sc === null || Array.isArray(sc)) return null;
    const entries = Object.entries(sc as Record<string, unknown>);
    if (entries.length > MAX_PLAYERS) return null;
    const scores: Record<string, number> = {};
    for (const [id, ms] of entries) {
      if (!profileId(Number(id)) || !finite(ms)) return null;
      scores[id] = clamp(ms, 0, ROUND_MS);
    }
    return {
      t: 'g',
      ...mark,
      ph,
      r,
      it,
      fz: clamp(fz, 0, FREEZE_MS),
      left: clamp(left, 0, Math.max(ROUND_MS, END_MS)),
      sc: scores,
    };
  }

  return null;
}

export function gameOf(message: GameMessage): Game {
  return {
    phase: message.ph,
    round: message.r,
    it: message.it,
    frozenMs: message.fz,
    leftMs: message.left,
    scores: Object.fromEntries(Object.entries(message.sc).map(([id, ms]) => [Number(id), ms])),
  };
}
