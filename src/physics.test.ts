import { describe, expect, it } from 'vitest';
import { ARENA, PILLARS, RADIUS, RUN_SPEED, collide, distance, limit, predict, spawn, step } from './physics';

describe('step', () => {
  it('gets up to speed and no faster', () => {
    let body = { x: 100, y: 100, vx: 0, vy: 0 };
    for (let i = 0; i < 60; i++) body = step(body, { x: 1, y: 0 }, RUN_SPEED, 1 / 60);
    expect(body.vx).toBe(RUN_SPEED);
    expect(body.x).toBeGreaterThan(300);
  });

  it('is no faster on a diagonal', () => {
    let body = { x: 100, y: 100, vx: 0, vy: 0 };
    for (let i = 0; i < 60; i++) body = step(body, { x: 1, y: 1 }, RUN_SPEED, 1 / 60);
    expect(Math.hypot(body.vx, body.vy)).toBeCloseTo(RUN_SPEED, 5);
  });

  it('stops when nothing steers', () => {
    let body = { x: 100, y: 100, vx: RUN_SPEED, vy: 0 };
    for (let i = 0; i < 30; i++) body = step(body, { x: 0, y: 0 }, RUN_SPEED, 1 / 60);
    expect(body.vx).toBe(0);
  });
});

describe('collide', () => {
  it('keeps a player inside the walls without the speed into them', () => {
    expect(collide({ x: -50, y: ARENA + 50, vx: -100, vy: 100 })).toEqual({ x: RADIUS, y: ARENA - RADIUS, vx: 0, vy: 0 });
  });

  it('pushes a player out of a pillar', () => {
    const pillar = PILLARS[0];
    const body = collide({ x: pillar.x + 10, y: pillar.y, vx: -200, vy: 50 });
    expect(distance(body, pillar)).toBeCloseTo(pillar.r + RADIUS, 5);
    expect(body.vx).toBe(0);
    expect(body.vy).toBe(50);
  });
});

describe('predict', () => {
  it('runs ahead of the last message, but not for ever', () => {
    const body = { x: 100, y: 500, vx: 200, vy: 0 };
    expect(predict(body, 100).x).toBeCloseTo(120, 5);
    expect(predict(body, 5_000).x).toBeCloseTo(150, 5);
  });
});

describe('spawn', () => {
  it('comes in off the pillars', () => {
    let seed = 1;
    const random = () => ((seed = (seed * 16807) % 2147483647) / 2147483647);
    for (let i = 0; i < 100; i++) {
      const body = spawn(random);
      for (const pillar of PILLARS) expect(distance(body, pillar)).toBeGreaterThanOrEqual(pillar.r + RADIUS);
    }
  });
});

describe('limit', () => {
  it('shortens only what is longer than 1', () => {
    expect(limit({ x: 0.5, y: 0 })).toEqual({ x: 0.5, y: 0 });
    expect(Math.hypot(limit({ x: 3, y: 4 }).x, limit({ x: 3, y: 4 }).y)).toBeCloseTo(1, 10);
  });
});
