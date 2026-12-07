// Finished rounds, kept as the app's data values: the room stores nothing, so
// what should still be there tomorrow goes into values (the host writes one
// per round), and everyone reads the latest.

import type { PotokData, PotokValue } from './potok';
import { MAX_PLAYERS, type Placing } from './game';

export const KIND = 'suga-runda';
/** How many rounds the list shows. */
export const SHOWN = 10;

export type RoundPlayer = Placing & { username: string };

export type RoundResult = {
  kind: typeof KIND;
  round: string;
  ended_at: string;
  /** Best first: the least time as it. */
  players: RoundPlayer[];
};

/** A value as a round, or null: any member may write any value, so check it. */
export function readRound(data: unknown): RoundResult | null {
  if (typeof data !== 'object' || data === null) return null;
  const value = data as Record<string, unknown>;
  if (value.kind !== KIND) return null;
  if (typeof value.round !== 'string' || value.round.length === 0 || value.round.length > 40) return null;
  if (typeof value.ended_at !== 'string' || Number.isNaN(Date.parse(value.ended_at))) return null;
  if (!Array.isArray(value.players) || value.players.length === 0 || value.players.length > MAX_PLAYERS) return null;

  const players: RoundPlayer[] = [];
  for (const entry of value.players as unknown[]) {
    if (typeof entry !== 'object' || entry === null) return null;
    const { profile_id, username, it_ms } = entry as Record<string, unknown>;
    if (!Number.isSafeInteger(profile_id) || typeof username !== 'string' || username.length > 80) return null;
    if (typeof it_ms !== 'number' || !Number.isFinite(it_ms) || it_ms < 0) return null;
    players.push({ profile_id: profile_id as number, username, it_ms });
  }

  return { kind: KIND, round: value.round, ended_at: value.ended_at, players };
}

/** Newest first, each round once (two pages may both have thought they were the host), at most `SHOWN`. */
export function merge(rounds: readonly RoundResult[], more: readonly RoundResult[]): RoundResult[] {
  const seen = new Set<string>();
  return [...rounds, ...more]
    .sort((a, b) => Date.parse(b.ended_at) - Date.parse(a.ended_at))
    .filter((round) => !seen.has(round.round) && Boolean(seen.add(round.round)))
    .slice(0, SHOWN);
}

export function roundResult(round: string, ranking: readonly Placing[], names: ReadonlyMap<number, string>): RoundResult {
  return {
    kind: KIND,
    round,
    ended_at: new Date().toISOString(),
    players: ranking.map((placing) => ({ ...placing, username: names.get(placing.profile_id) ?? '?' })),
  };
}

/** The latest rounds, and from then on every new one. Returns a function that stops listening. */
export function followRounds(show: (rounds: RoundResult[]) => void): () => void {
  let rounds: RoundResult[] = [];

  const stop = window.potok.onNewValue((value: PotokValue<PotokData>) => {
    const round = readRound(value.data);
    if (!round) return;
    rounds = merge(rounds, [round]);
    show(rounds);
  });

  // Ten values of this kind, newest first. A guest or a page that may not
  // read values simply has no list.
  void window.potok
    .listValues({ match: { kind: KIND }, orderDir: 'desc', limit: SHOWN * 2 })
    .then((reply) => {
      if (!reply.ok) return;
      rounds = merge(rounds, reply.values.map((value) => readRound(value.data)).filter((round) => round !== null));
      show(rounds);
    });

  return stop;
}

export async function saveRound(result: RoundResult): Promise<void> {
  const reply = await window.potok.insertValue(result);
  if (!reply.ok) console.warn('suga: the round was not saved', reply.error);
}
