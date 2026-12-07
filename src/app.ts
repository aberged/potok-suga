// The game on the page: one loop moves this page's player, lets the room
// decide and send, and draws; the HUD follows what changed.

import { html, render } from 'lit-html';
import { Arena } from './render';
import { Controls } from './input';
import { Room, type Seen } from './net';
import { bar, layer, type HudHandlers, type HudState, type Status } from './hud';
import { translator } from './i18n';
import { CHASE_SPEED, RUN_SPEED, STILL, spawn, step, type Body, type Steer } from './physics';
import type { Game } from './game';
import { followRounds, roundResult, saveRound, type RoundResult } from './results';

/** The player moves in steps of a 60th of a second, however fast the screen draws. */
const STEP_MS = 1000 / 60;
/** The clock in the bar needs no more than this. */
const HUD_EVERY_MS = 200;

export type BotView = { own: Body; meId: number | null; game: Game; seen: readonly Seen[] };

export type Snapshot = {
  status: Status;
  meId: number | null;
  active: boolean;
  host: number | null;
  profiles: number[];
  game: Game;
  own: Body;
  seen: { id: number; x: number; y: number }[];
  rounds: RoundResult[];
  sent: number;
};

export type GameOptions = {
  /** Dev: the page plays by itself. */
  bot?: (view: BotView) => Steer;
  /** Dev: hands out a look inside, for checks. */
  expose?: (snapshot: () => Snapshot) => void;
};

export function startGame(root: HTMLElement, options: GameOptions = {}) {
  const lang = document.documentElement.lang;
  const t = translator(lang);
  const room = new Room();
  const listen = potok.eventListenerOptions;

  let status: Status = 'joining';
  let own: Body = spawn();
  let rounds: RoundResult[] = [];
  let showResults = false;
  let hinted = false;
  let seen: Seen[] = [];

  render(
    html`
      <div class="suga-game flex flex-col" id="suga-game">
        <header class="flex min-h-12 flex-wrap items-center gap-x-2 gap-y-1 px-3 py-1.5" id="suga-bar"></header>
        <div class="suga-stage relative flex min-h-0 flex-1 items-center justify-center px-2 pb-2" id="suga-stage">
          <canvas class="rounded-3xl shadow-sm" id="suga-canvas"></canvas>
          <div class="pointer-events-none absolute left-0 top-0 hidden" id="suga-stick">
            <div class="absolute -ml-11 -mt-11 h-22 w-22 rounded-full bg-base-content/15"></div>
            <div class="absolute -ml-5 -mt-5 h-10 w-10 rounded-full bg-primary/70 shadow" id="suga-knob"></div>
          </div>
          <div class="pointer-events-none absolute inset-0 flex items-center justify-center" id="suga-layer"></div>
        </div>
      </div>
    `,
    root,
  );

  const game = root.querySelector<HTMLElement>('#suga-game')!;
  const barRoot = root.querySelector<HTMLElement>('#suga-bar')!;
  const stage = root.querySelector<HTMLElement>('#suga-stage')!;
  const layerRoot = root.querySelector<HTMLElement>('#suga-layer')!;
  const canvas = root.querySelector<HTMLCanvasElement>('#suga-canvas')!;
  const stick = root.querySelector<HTMLElement>('#suga-stick')!;
  const knob = root.querySelector<HTMLElement>('#suga-knob')!;
  const arena = new Arena(canvas);
  const controls = new Controls(stage, canvas, () => own);

  const fitArena = () => arena.fit(stage.clientWidth - 16, stage.clientHeight - 8);
  new ResizeObserver(fitArena).observe(stage);
  fitArena();

  // --- HUD

  const handlers: HudHandlers = {
    logIn: () => void window.potok.openLogin(),
    retry: () => {
      status = 'joining';
      drawHud();
      void (room.meId === null ? room.join() : room.rejoin()).then(joined);
    },
    playHere: () => {
      own = room.claim() ?? own;
      drawHud();
    },
    toggleResults: () => {
      showResults = !showResults;
      drawHud();
    },
    toggleFullscreen: () => {
      if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
      // The phone apps refuse it or close it at once: the game goes on as it was.
      else void Promise.resolve(game.requestFullscreen()).catch(() => {});
    },
  };

  let hudAt = 0;
  function drawHud() {
    hudAt = performance.now();
    const state: HudState = {
      status,
      lang,
      meId: room.meId,
      profiles: room.profiles,
      game: room.game,
      active: room.active,
      rounds,
      showResults,
      hinted,
      fullscreen: document.fullscreenElement === game,
      canFullscreen: document.fullscreenEnabled,
      locked: controls.locked(),
      focused: document.hasFocus(),
    };
    render(bar(state, t, handlers), barRoot);
    render(layer(state, t, handlers), layerRoot);
  }

  room.onChange = drawHud;
  controls.onInput = () => {
    if (hinted) return;
    hinted = true;
    drawHud();
  };
  document.addEventListener('fullscreenchange', () => {
    drawHud();
    fitArena();
  }, listen);
  document.addEventListener('pointerlockchange', drawHud, listen);
  window.addEventListener('focus', drawHud, listen);
  window.addEventListener('blur', drawHud, listen);

  // --- The room and the rounds

  const names = () => new Map(room.profiles.map((profile) => [profile.profile_id, profile.username]));
  room.onFinished = (round, ranking) => void saveRound(roundResult(round, ranking, names()));

  const stopRounds = followRounds((list) => {
    rounds = list;
    drawHud();
  });
  potok.abortController.signal.addEventListener('abort', stopRounds, { once: true });

  function joined(result: Status) {
    status = result;
    drawHud();
  }

  // A page not on screen is out of the room (Room.leave); it joins when shown.
  if (document.hidden) {
    void window.potok.getCurrentProfile().then((profile) => {
      if (!profile) joined('guest');
    });
  } else {
    void room.join().then(joined);
  }
  document.addEventListener('visibilitychange', () => {
    controls.release();
    if (document.hidden) return room.leave();
    if (status === 'guest') return;
    void (room.meId === null ? room.join() : room.rejoin()).then(joined);
  }, listen);

  // A finger's joystick where the finger went down; the knob goes no further than the ring.
  function drawStick() {
    const held = controls.stick;
    stick.classList.toggle('hidden', !held);
    if (!held) return;
    const dx = held.to.x - held.from.x;
    const dy = held.to.y - held.from.y;
    const reach = Math.min(1, 44 / (Math.hypot(dx, dy) || 1));
    stick.style.transform = `translate(${held.from.x}px, ${held.from.y}px)`;
    knob.style.transform = `translate(${dx * reach}px, ${dy * reach}px)`;
  }

  // --- The loop

  let last = performance.now();
  let owed = 0;

  function frame(now: number) {
    if (potok.abortController.signal.aborted) return;
    const dt = Math.min(100, now - last);
    last = now;
    owed += dt;

    while (owed >= STEP_MS) {
      owed -= STEP_MS;
      const current = room.game;
      const isIt = current.phase === 'play' && current.it !== null && current.it === room.meId;
      const playing = status === 'joined' && room.active;
      let steer: Steer = STILL;
      if (playing && !(isIt && current.frozenMs > 0)) {
        steer = options.bot ? options.bot({ own, meId: room.meId, game: current, seen }) : controls.steer();
      }
      own = step(own, steer, isIt ? CHASE_SPEED : RUN_SPEED, STEP_MS / 1000);
      room.step(now, STEP_MS, own);
    }

    room.send(now, own);
    seen = room.seen(now, dt / 1000, own);
    arena.draw(seen, room.game, now, controls.locked() ? controls.aim : null);
    drawStick();
    if (now - hudAt >= HUD_EVERY_MS) drawHud();
    requestAnimationFrame(frame);
  }
  requestAnimationFrame(frame);

  options.expose?.(() => ({
    status,
    meId: room.meId,
    active: room.active,
    host: room.host(),
    profiles: room.players(),
    game: room.game,
    own,
    seen: seen.map(({ profile, body }) => ({ id: profile.profile_id, x: Math.round(body.x), y: Math.round(body.y) })),
    rounds,
    sent: room.sent,
  }));
}
