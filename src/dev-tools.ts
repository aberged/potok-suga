import './dev-theme.css';
import type { BotView, GameOptions, Snapshot } from './app';
import { ARENA, distance, type Point, type Steer } from './physics';

// Dev only (main.ts imports it in its DEV block). The live room of the dev
// mock is this browser's tabs: open `/` and `/?viewer=member` side by side.
// - `?lang=en` or `?lang=sr-Cyrl` tries a language (the dark theme follows the system's);
// - `?bot=1` lets the tab play by itself: it runs from whoever is it, or
//   chases the nearest when it is it, so one person can try a round;
// - `window.sugaDebug()` shows what the page knows, for checks.

declare global {
  interface Window {
    sugaDebug?: () => Snapshot;
  }
}

let wander: Point = { x: Math.random() * 2 - 1, y: Math.random() * 2 - 1 };
let wanderAt = 0;

function away(from: Point, to: Point): Steer {
  const length = distance(from, to) || 1;
  return { x: (from.x - to.x) / length, y: (from.y - to.y) / length };
}

/** Runs and chases a little like a person: never perfectly, so a round has tags. */
function bot(view: BotView): Steer {
  const { own, meId, game, seen } = view;
  const now = performance.now();
  if (now - wanderAt > 1200) {
    wander = { x: Math.random() * 2 - 1, y: Math.random() * 2 - 1 };
    wanderAt = now;
  }

  // Off the walls: a pull back toward the middle near an edge.
  const middle = { x: (ARENA / 2 - own.x) / ARENA, y: (ARENA / 2 - own.y) / ARENA };
  const others = seen.filter((player) => !player.me);

  if (game.phase === 'play' && game.it === meId) {
    const nearest = others.sort((a, b) => distance(own, a.body) - distance(own, b.body))[0];
    if (nearest) {
      const to = away(nearest.body, own);
      return { x: to.x + wander.x * 0.35, y: to.y + wander.y * 0.35 };
    }
  }

  if (game.phase === 'play') {
    const it = others.find((player) => player.profile.profile_id === game.it);
    if (it && distance(own, it.body) < 320) {
      const from = away(own, it.body);
      return { x: from.x + middle.x * 1.5 + wander.x * 0.5, y: from.y + middle.y * 1.5 + wander.y * 0.5 };
    }
  }

  return { x: wander.x * 0.6 + middle.x, y: wander.y * 0.6 + middle.y };
}

export function devOptions(): GameOptions {
  const params = new URLSearchParams(location.search);
  const lang = params.get('lang');
  if (lang) document.documentElement.lang = lang;

  return {
    bot: params.get('bot') ? bot : undefined,
    expose: (snapshot) => {
      window.sugaDebug = snapshot;
    },
  };
}
