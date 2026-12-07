import { describe, expect, it } from 'vitest';
import { KIND, SHOWN, merge, readRound, roundResult, type RoundResult } from './results';

function round(name: string, endedAt: string): RoundResult {
  return { kind: KIND, round: name, ended_at: endedAt, players: [{ profile_id: 1, username: 'ana', it_ms: 10 }] };
}

describe('readRound', () => {
  it('takes a round as the host wrote it', () => {
    const result = roundResult('r1', [{ profile_id: 2, it_ms: 300 }, { profile_id: 1, it_ms: 900 }], new Map([[1, 'ana'], [2, 'bora']]));
    expect(readRound(JSON.parse(JSON.stringify(result)))).toEqual({
      ...result,
      players: [
        { profile_id: 2, username: 'bora', it_ms: 300 },
        { profile_id: 1, username: 'ana', it_ms: 900 },
      ],
    });
  });

  it('refuses any other value', () => {
    const good = round('r1', '2026-12-07T10:00:00Z');
    for (const data of [
      null,
      { ...good, kind: 'note' },
      { ...good, round: '' },
      { ...good, ended_at: 'yesterday' },
      { ...good, players: [] },
      { ...good, players: [{ profile_id: 'x', username: 'ana', it_ms: 1 }] },
      { ...good, players: [{ profile_id: 1, username: 'ana', it_ms: -1 }] },
    ]) {
      expect(readRound(data)).toBeNull();
    }
  });
});

describe('merge', () => {
  it('keeps the newest first, each round once, at most a page', () => {
    const many = Array.from({ length: SHOWN + 3 }, (_, i) => round(`r${i}`, new Date(Date.UTC(2026, 11, 7, 10, i)).toISOString()));
    const merged = merge(many.slice(0, 5), [...many.slice(3), round('r4', '2026-12-07T09:00:00Z')]);
    expect(merged).toHaveLength(SHOWN);
    expect(merged[0].round).toBe(`r${SHOWN + 2}`);
    expect(new Set(merged.map((entry) => entry.round)).size).toBe(SHOWN);
  });
});
