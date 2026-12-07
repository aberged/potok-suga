import { describe, expect, it } from 'vitest';
import {
  END_MS,
  FREEZE_MS,
  ROUND_MS,
  TAG_REACH,
  decide,
  gameMessage,
  gameOf,
  hostOf,
  newer,
  ranking,
  readMessage,
  stateMessage,
  tick,
  waiting,
  type Game,
} from './game';
import type { Point } from './physics';

const first = () => 0;
const far = new Map<number, Point>([
  [1, { x: 100, y: 100 }],
  [2, { x: 900, y: 900 }],
  [3, { x: 100, y: 900 }],
]);

function playing(over: Partial<Game> = {}): Game {
  return { phase: 'play', round: 'r1', it: 1, frozenMs: 0, leftMs: 30_000, scores: { 1: 0, 2: 0 }, ...over };
}

describe('hostOf', () => {
  it('is the lowest profile id, or nobody', () => {
    expect(hostOf([7, 3, 9])).toBe(3);
    expect(hostOf([])).toBeNull();
  });
});

describe('decide', () => {
  it('waits alone, and starts a round when a second player comes', () => {
    expect(decide(waiting(), [1], far, first)).toEqual({ game: waiting(), changed: false });

    const { game, changed } = decide(waiting(), [1, 2], far, first);
    expect(changed).toBe(true);
    expect(game).toMatchObject({ phase: 'play', it: 1, frozenMs: FREEZE_MS, leftMs: ROUND_MS, scores: { 1: 0, 2: 0 } });
    expect(game.round).toMatch(/^[0-9a-z]{8}$/);
  });

  it('passes it on a touch, and the one tagged stands still', () => {
    const at = new Map<number, Point>([
      [1, { x: 500, y: 100 }],
      [2, { x: 500 + TAG_REACH - 1, y: 100 }],
    ]);
    const { game, changed } = decide(playing(), [1, 2], at, first);
    expect(changed).toBe(true);
    expect(game).toMatchObject({ it: 2, frozenMs: FREEZE_MS });
  });

  it('tags nobody while it stands still, or out of reach', () => {
    const at = new Map<number, Point>([
      [1, { x: 500, y: 100 }],
      [2, { x: 510, y: 100 }],
    ]);
    expect(decide(playing({ frozenMs: 200 }), [1, 2], at, first).game.it).toBe(1);
    expect(decide(playing(), [1, 2], far, first)).toMatchObject({ changed: false, game: { it: 1 } });
  });

  it('picks someone else when it leaves', () => {
    const { game, changed } = decide(playing({ it: 3, scores: { 1: 0, 2: 0, 3: 500 } }), [1, 2], far, first);
    expect(changed).toBe(true);
    expect(game).toMatchObject({ it: 1, frozenMs: FREEZE_MS, scores: { 3: 500 } });
  });

  it('gives a newcomer no time as it', () => {
    const { game, changed } = decide(playing(), [1, 2, 3], far, first);
    expect(changed).toBe(true);
    expect(game.scores).toEqual({ 1: 0, 2: 0, 3: 0 });
  });

  it('ends a round with the ranking of who stayed, then starts the next', () => {
    const ended = decide(playing({ leftMs: 0, scores: { 1: 9_000, 2: 4_000, 3: 100 } }), [1, 2], far, first);
    expect(ended.game).toMatchObject({ phase: 'end', it: null, leftMs: END_MS, round: 'r1' });
    expect(ended.finished).toEqual([
      { profile_id: 2, it_ms: 4_000 },
      { profile_id: 1, it_ms: 9_000 },
    ]);

    expect(decide(ended.game, [1, 2], far, first)).toMatchObject({ changed: false, game: { phase: 'end' } });
    const next = decide({ ...ended.game, leftMs: 0 }, [1, 2], far, () => 0.99);
    expect(next.game).toMatchObject({ phase: 'play', it: 2 });
    expect(next.game.round).not.toBe('r1');
  });

  it('drops the round when fewer than two are left', () => {
    expect(decide(playing(), [1], far, first)).toEqual({ game: waiting(), changed: true });
    expect(decide({ ...playing(), phase: 'end', leftMs: 0 }, [2], far, first).game).toEqual(waiting());
  });
});

describe('tick', () => {
  it('runs the clocks down and gives time to whoever is it', () => {
    const game = tick(playing({ frozenMs: 100, scores: { 1: 50, 2: 0 } }), 250);
    expect(game).toMatchObject({ frozenMs: 0, leftMs: 29_750, scores: { 1: 300, 2: 0 } });
  });

  it('leaves a waiting game alone and gives no time outside play', () => {
    const wait = waiting();
    expect(tick(wait, 1000)).toBe(wait);
    expect(tick({ ...playing(), phase: 'end', it: 1 }, 1000).scores).toEqual({ 1: 0, 2: 0 });
  });
});

describe('ranking', () => {
  it('puts the least time first, and the lower id on a tie', () => {
    expect(ranking({ 5: 100, 2: 100, 9: 50 }, [5, 2, 9]).map((placing) => placing.profile_id)).toEqual([9, 2, 5]);
  });
});

describe('messages', () => {
  const mark = { p: 'page', a: 1000 };

  it('go there and back', () => {
    const state = stateMessage(mark, { x: 10.4, y: 20.6, vx: -3.2, vy: 0 });
    expect(readMessage(JSON.parse(JSON.stringify(state)))).toEqual({ t: 's', p: 'page', a: 1000, x: 10, y: 21, vx: -3, vy: 0 });

    const game = playing({ scores: { 1: 1234.5, 2: 0 } });
    const message = readMessage(JSON.parse(JSON.stringify(gameMessage(mark, game))));
    expect(message?.t).toBe('g');
    if (message?.t === 'g') expect(gameOf(message)).toEqual({ ...game, scores: { 1: 1235, 2: 0 } });
  });

  it('keep what another page sent inside the arena and the rules', () => {
    expect(readMessage({ t: 's', p: 'x', a: 1, x: -500, y: 5000, vx: 1e9, vy: 0 })).toMatchObject({ x: 0, y: 1000, vx: 1000 });
    expect(readMessage({ t: 'g', p: 'x', a: 1, ph: 'play', r: 'r', it: 2, fz: 99_999, left: 1e9, sc: { 2: -5 } })).toMatchObject({
      fz: FREEZE_MS,
      left: ROUND_MS,
      sc: { 2: 0 },
    });
  });

  it('refuse what is not one of ours', () => {
    for (const data of [
      null,
      'text',
      { t: 's', p: 'x', a: 1, x: 'a', y: 0, vx: 0, vy: 0 },
      { t: 's', a: 1, x: 0, y: 0, vx: 0, vy: 0 },
      { t: 's', p: 'x', a: 1, x: NaN, y: 0, vx: 0, vy: 0 },
      { t: 'g', p: 'x', a: 1, ph: 'dance', r: 'r', it: null, fz: 0, left: 0, sc: {} },
      { t: 'g', p: 'x', a: 1, ph: 'play', r: 'r', it: 1.5, fz: 0, left: 0, sc: {} },
      { t: 'g', p: 'x', a: 1, ph: 'play', r: 'r', it: null, fz: 0, left: 0, sc: [] },
      { t: 'g', p: 'x', a: 1, ph: 'play', r: 'r', it: null, fz: 0, left: 0, sc: { abc: 1 } },
      { t: 'chat', p: 'x', a: 1 },
    ]) {
      expect(readMessage(data)).toBeNull();
    }
  });
});

describe('newer', () => {
  it('is the page that came in later, and the larger id on the same moment', () => {
    expect(newer({ p: 'a', a: 2 }, { p: 'b', a: 1 })).toBe(true);
    expect(newer({ p: 'a', a: 1 }, { p: 'b', a: 2 })).toBe(false);
    expect(newer({ p: 'b', a: 1 }, { p: 'a', a: 1 })).toBe(true);
  });
});
