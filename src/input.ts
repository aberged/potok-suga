// Where the player wants to go: keys, a held mouse button, the mouse with a
// locked pointer (in full screen), or a finger dragged like a joystick. The
// pointer counts anywhere on the stage around the arena, so on a phone the
// thumb can steer from below it.

import { ARENA, STILL, limit, type Point, type Steer } from './physics';

const KEYS: Record<string, Point> = {
  ArrowUp: { x: 0, y: -1 },
  ArrowDown: { x: 0, y: 1 },
  ArrowLeft: { x: -1, y: 0 },
  ArrowRight: { x: 1, y: 0 },
  KeyW: { x: 0, y: -1 },
  KeyS: { x: 0, y: 1 },
  KeyA: { x: -1, y: 0 },
  KeyD: { x: 1, y: 0 },
};

/** A finger this far (CSS px) from where it went down is full speed. */
const STICK_REACH = 48;
const STICK_DEAD = 6;
/** Closer than this (arena units) to the mouse or the aim, the player stops instead of shaking. */
const ARRIVED = 10;
/** Within this distance the player slows down toward the mouse or the aim. */
const EASE = 60;

export type Stick = { from: Point; to: Point };

export class Controls {
  /** With a locked pointer: where the player runs, moved by the mouse. In arena units. */
  aim: Point | null = null;
  /** A finger's joystick, in CSS px over the stage, for drawing it. */
  stick: Stick | null = null;
  /** Called on the first key, click or touch: the hint can go. */
  onInput: () => void = () => {};

  private keys = new Set<string>();
  private mouse: Point | null = null;
  private finger: number | null = null;
  private stage: HTMLElement;
  private canvas: HTMLCanvasElement;
  /** The player's own position, for the aim to start from. */
  private here: () => Point;

  constructor(stage: HTMLElement, canvas: HTMLCanvasElement, here: () => Point) {
    this.stage = stage;
    this.canvas = canvas;
    this.here = here;
    const options = potok.eventListenerOptions;

    window.addEventListener('keydown', (event) => {
      if (!(event.code in KEYS)) return;
      event.preventDefault();
      this.keys.add(event.code);
      this.onInput();
    }, options);
    window.addEventListener('keyup', (event) => this.keys.delete(event.code), options);
    window.addEventListener('blur', () => this.release(), options);

    stage.addEventListener('pointerdown', (event) => this.down(event), options);
    stage.addEventListener('pointermove', (event) => this.move(event), options);
    stage.addEventListener('pointerup', (event) => this.up(event), options);
    stage.addEventListener('pointercancel', (event) => this.up(event), options);
    stage.addEventListener('contextmenu', (event) => event.preventDefault(), options);

    document.addEventListener('pointerlockchange', () => {
      this.aim = this.locked() ? { ...this.here() } : null;
    }, options);
  }

  locked(): boolean {
    return document.pointerLockElement === this.canvas;
  }

  /** Nothing held any more: a window that lost focus never hears the key go up. */
  release() {
    this.keys.clear();
    this.mouse = null;
    this.finger = null;
    this.stick = null;
  }

  private toArena(event: PointerEvent): Point {
    const box = this.canvas.getBoundingClientRect();
    return {
      x: ((event.clientX - box.left) / box.width) * ARENA,
      y: ((event.clientY - box.top) / box.height) * ARENA,
    };
  }

  private toStage(event: PointerEvent): Point {
    const box = this.stage.getBoundingClientRect();
    return { x: event.clientX - box.left, y: event.clientY - box.top };
  }

  private down(event: PointerEvent) {
    // Buttons and cards over the arena are for tapping, not steering.
    if (event.target instanceof Element && event.target.closest('button, a, [data-no-steer]')) return;
    this.onInput();

    if (event.pointerType === 'mouse') {
      if (event.button !== 0) return;
      // In full screen a click locks the pointer, and the mouse then steers the aim.
      if (document.fullscreenElement && !this.locked()) {
        void Promise.resolve(this.canvas.requestPointerLock()).catch(() => {});
        return;
      }
      if (this.locked()) return;
      this.mouse = this.toArena(event);
      this.stage.setPointerCapture(event.pointerId);
      return;
    }

    if (this.finger !== null) return;
    this.finger = event.pointerId;
    const at = this.toStage(event);
    this.stick = { from: at, to: at };
    this.stage.setPointerCapture(event.pointerId);
  }

  private move(event: PointerEvent) {
    if (event.pointerType === 'mouse') {
      if (this.locked() && this.aim) {
        const scale = ARENA / this.canvas.getBoundingClientRect().width;
        this.aim = {
          x: Math.min(ARENA, Math.max(0, this.aim.x + event.movementX * scale)),
          y: Math.min(ARENA, Math.max(0, this.aim.y + event.movementY * scale)),
        };
      } else if (this.mouse) {
        this.mouse = this.toArena(event);
      }
      return;
    }

    if (event.pointerId === this.finger && this.stick) this.stick = { ...this.stick, to: this.toStage(event) };
  }

  private up(event: PointerEvent) {
    if (event.pointerType === 'mouse') {
      this.mouse = null;
      return;
    }
    if (event.pointerId !== this.finger) return;
    this.finger = null;
    this.stick = null;
  }

  /** Where to go now. Keys win over the mouse, the mouse over a finger. */
  steer(): Steer {
    if (this.keys.size > 0) {
      let x = 0;
      let y = 0;
      for (const code of this.keys) {
        x += KEYS[code].x;
        y += KEYS[code].y;
      }
      return limit({ x, y });
    }

    const target = this.locked() ? this.aim : this.mouse;
    if (target) return toward(this.here(), target);

    if (this.stick) {
      const dx = this.stick.to.x - this.stick.from.x;
      const dy = this.stick.to.y - this.stick.from.y;
      if (Math.hypot(dx, dy) < STICK_DEAD) return STILL;
      return limit({ x: dx / STICK_REACH, y: dy / STICK_REACH });
    }

    return STILL;
  }
}

function toward(from: Point, to: Point): Steer {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  const length = Math.hypot(dx, dy);
  if (length < ARRIVED) return STILL;
  const speed = Math.min(1, length / EASE);
  return { x: (dx / length) * speed, y: (dy / length) * speed };
}
