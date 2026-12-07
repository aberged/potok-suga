// How a player moves in the arena. Pure functions, the same on every page, so
// a page can guess where someone is between two of their messages.

/** The arena is a square of this many units, whatever its size on screen. */
export const ARENA = 1000;
export const RADIUS = 28;

/** Units per second: the one who is it runs a little faster, or would never catch anyone. */
export const RUN_SPEED = 300;
export const CHASE_SPEED = 330;
/** How fast a player gets up to speed and stops, in units per second². */
const ACCELERATION = 2400;
/** A guess runs ahead of the last message at most this long, then stops. */
const PREDICT_MS = 250;

export type Point = { x: number; y: number };
export type Body = Point & { vx: number; vy: number };
/** Where a player wants to go: a direction no longer than 1, its length the share of full speed. */
export type Steer = Point;

export type Pillar = Point & { r: number };

/** Something to hide behind, always in the same places. */
export const PILLARS: readonly Pillar[] = [
  { x: 500, y: 500, r: 72 },
  { x: 230, y: 250, r: 46 },
  { x: 770, y: 250, r: 46 },
  { x: 230, y: 750, r: 46 },
  { x: 770, y: 750, r: 46 },
];

export const STILL: Steer = { x: 0, y: 0 };

export function distance(a: Point, b: Point): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

/** At most length 1, so a diagonal is no faster than a straight line. */
export function limit(steer: Steer): Steer {
  const length = Math.hypot(steer.x, steer.y);
  return length > 1 ? { x: steer.x / length, y: steer.y / length } : steer;
}

function approach(value: number, target: number, step: number): number {
  if (value < target) return Math.min(value + step, target);
  return Math.max(value - step, target);
}

/** One step of `dt` seconds: speed follows the steer, then walls and pillars push back. */
export function step(body: Body, steer: Steer, maxSpeed: number, dt: number): Body {
  const wanted = limit(steer);
  const change = ACCELERATION * dt;
  const vx = approach(body.vx, wanted.x * maxSpeed, change);
  const vy = approach(body.vy, wanted.y * maxSpeed, change);

  return collide({ x: body.x + vx * dt, y: body.y + vy * dt, vx, vy });
}

/** Out of walls and pillars, without the part of the speed that went into them. */
export function collide(body: Body): Body {
  let { x, y, vx, vy } = body;

  if (x < RADIUS) [x, vx] = [RADIUS, Math.max(vx, 0)];
  if (x > ARENA - RADIUS) [x, vx] = [ARENA - RADIUS, Math.min(vx, 0)];
  if (y < RADIUS) [y, vy] = [RADIUS, Math.max(vy, 0)];
  if (y > ARENA - RADIUS) [y, vy] = [ARENA - RADIUS, Math.min(vy, 0)];

  for (const pillar of PILLARS) {
    const dx = x - pillar.x;
    const dy = y - pillar.y;
    const gap = Math.hypot(dx, dy);
    const reach = pillar.r + RADIUS;
    if (gap >= reach) continue;

    // Straight on the centre: out to the right, as good as any side.
    const nx = gap === 0 ? 1 : dx / gap;
    const ny = gap === 0 ? 0 : dy / gap;
    x = pillar.x + nx * reach;
    y = pillar.y + ny * reach;
    const into = vx * nx + vy * ny;
    if (into < 0) {
      vx -= into * nx;
      vy -= into * ny;
    }
  }

  return { x, y, vx, vy };
}

/** Where someone probably is `ageMs` after their last message, if they kept going. */
export function predict(body: Body, ageMs: number): Body {
  const seconds = Math.min(Math.max(ageMs, 0), PREDICT_MS) / 1000;
  return collide({ ...body, x: body.x + body.vx * seconds, y: body.y + body.vy * seconds });
}

/** A free place to come in at: off the pillars, and away from the edges. */
export function spawn(random: () => number = Math.random): Body {
  const margin = RADIUS * 3;
  let place: Point = { x: margin, y: margin };

  for (let attempt = 0; attempt < 50; attempt++) {
    place = { x: margin + random() * (ARENA - 2 * margin), y: margin + random() * (ARENA - 2 * margin) };
    if (PILLARS.every((pillar) => distance(place, pillar) > pillar.r + RADIUS * 2)) break;
  }

  return collide({ ...place, vx: 0, vy: 0 });
}
