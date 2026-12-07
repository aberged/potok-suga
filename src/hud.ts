// Everything around and over the arena: the round's clock, who plays, the
// results, and what to do when the game cannot start.

import { html, nothing, type TemplateResult } from 'lit-html';
import type { PotokLiveProfile } from './potok';
import type { Game } from './game';
import type { JoinResult } from './net';
import type { RoundResult } from './results';
import { clock, seconds, type Translate } from './i18n';

export type Status = JoinResult | 'joining';

export type HudState = {
  status: Status;
  lang: string;
  meId: number | null;
  profiles: readonly PotokLiveProfile[];
  game: Game;
  active: boolean;
  rounds: readonly RoundResult[];
  showResults: boolean;
  hinted: boolean;
  fullscreen: boolean;
  canFullscreen: boolean;
  locked: boolean;
  /** The frame has the keyboard: keys reach the game only after a click into it. */
  focused: boolean;
};

export type HudHandlers = {
  logIn: () => void;
  retry: () => void;
  playHere: () => void;
  toggleResults: () => void;
  toggleFullscreen: () => void;
};

// Drawn here rather than taken from an icon set: four corners out, or in.
const EXPAND = html`<svg viewBox="0 0 24 24" class="h-5 w-5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/></svg>`;
const SHRINK = html`<svg viewBox="0 0 24 24" class="h-5 w-5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5"/></svg>`;

function nameOf(state: HudState, profileId: number | null): string {
  return state.profiles.find((profile) => profile.profile_id === profileId)?.username ?? '?';
}

function status(state: HudState, t: Translate): TemplateResult {
  const { game } = state;
  if (state.status === 'joining') return html`<span class="opacity-70">${t('joining')}</span>`;
  if (state.status !== 'joined') return html`<span class="font-semibold">${t('title')}</span>`;
  if (game.phase === 'wait') return html`<span class="opacity-80">${t('waiting')}</span>`;
  if (game.phase === 'end') return html`<span class="font-semibold">${t('roundOver')}</span>`;

  const mine = game.it !== null && game.it === state.meId;
  return html`
    <span class="shrink-0 tabular-nums font-semibold" id="suga-clock">${t('round')} ${clock(game.leftMs)}</span>
    <span
      id="suga-it"
      class=${['min-w-0 truncate rounded-full px-2 py-0.5 text-xs font-semibold', mine ? 'bg-error text-error-content animate-pulse' : 'bg-base-300/70'].join(' ')}
    >${mine ? t('youAreIt') : t('isIt', nameOf(state, game.it))}${game.frozenMs > 0
      ? html` · ${t('standsStill', seconds(game.frozenMs, state.lang))}`
      : nothing}</span>
  `;
}

function chips(state: HudState, t: Translate): TemplateResult | typeof nothing {
  if (state.status !== 'joined' || state.profiles.length === 0) return nothing;
  const { game } = state;

  return html`
    <ul id="suga-players" class="order-last flex w-full gap-1 overflow-x-auto py-0.5 sm:order-none sm:w-auto sm:min-w-0 sm:flex-1">
      ${state.profiles.map((profile) => {
        const isIt = game.phase === 'play' && profile.profile_id === game.it;
        const me = profile.profile_id === state.meId;
        const ms = game.scores[profile.profile_id];
        return html`
          <li
            data-profile=${profile.profile_id}
            class=${[
              'flex shrink-0 items-center gap-1 rounded-full border bg-base-100/70 py-0.5 pl-0.5 pr-2 text-xs transition-colors',
              isIt ? 'border-error text-error' : 'border-base-300',
            ].join(' ')}
          >
            <img src=${profile.profile_picture_url} alt="" referrerpolicy="no-referrer" class="h-5 w-5 rounded-full object-cover" />
            <span class=${['max-w-28 truncate', me ? 'font-bold' : ''].join(' ')}>${profile.username}${me ? html` <span class="opacity-60">(${t('you')})</span>` : nothing}</span>
            ${game.phase !== 'wait' && ms !== undefined ? html`<span class="tabular-nums opacity-70">${seconds(ms, state.lang)}</span>` : nothing}
          </li>
        `;
      })}
    </ul>
  `;
}

function card(id: string, body: TemplateResult): TemplateResult {
  return html`
    <div class="pointer-events-auto mx-3 max-w-sm rounded-2xl border border-base-300 bg-base-100/95 p-4 text-center shadow-lg backdrop-blur" id=${id} data-no-steer>
      ${body}
    </div>
  `;
}

function blocker(state: HudState, t: Translate, on: HudHandlers): TemplateResult | typeof nothing {
  switch (state.status) {
    case 'guest':
      return card('suga-guest', html`
        <p class="mb-3">${t('guestText')}</p>
        <button type="button" class="d-btn d-btn-primary d-btn-sm" id="suga-log-in" @click=${on.logIn}>${t('logIn')}</button>
      `);
    case 'not_a_member':
      return card('suga-not-member', html`<p>${t('notMember')}</p>`);
    case 'unavailable':
      return card('suga-unavailable', html`<p>${t('unavailable')}</p>`);
    case 'failed':
      return card('suga-failed', html`
        <p class="mb-3">${t('failed')}</p>
        <button type="button" class="d-btn d-btn-sm" id="suga-retry" @click=${on.retry}>${t('retry')}</button>
      `);
    default:
      break;
  }

  if (state.status === 'joined' && !state.active) {
    return card('suga-other-page', html`
      <p class="mb-3">${t('otherPage')}</p>
      <button type="button" class="d-btn d-btn-primary d-btn-sm" id="suga-play-here" @click=${on.playHere}>${t('playHere')}</button>
    `);
  }
  return nothing;
}

function ranking(round: RoundResult, state: HudState, t: Translate): TemplateResult {
  return html`
    <ol class="flex flex-col gap-1 text-left text-sm">
      ${round.players.map((player, index) => html`
        <li class=${['flex items-center justify-between gap-3', player.profile_id === state.meId ? 'font-bold' : ''].join(' ')}>
          <span class="truncate">${index + 1}. ${player.username}${index === 0
            ? html` <span class="rounded-full bg-success px-1.5 text-xs font-semibold text-success-content">${t('winner')}</span>`
            : nothing}</span>
          <span class="shrink-0 tabular-nums opacity-70">${t('asIt', seconds(player.it_ms, state.lang))}</span>
        </li>
      `)}
    </ol>
  `;
}

function roundOver(state: HudState, t: Translate): TemplateResult | typeof nothing {
  const { game } = state;
  if (state.status !== 'joined' || game.phase !== 'end') return nothing;

  // The host saves the round; until it comes back as a value, rank what the game holds.
  const saved = state.rounds.find((round) => round.round === game.round);
  const here = state.profiles.map((profile) => profile.profile_id);
  const shown: RoundResult = saved ?? {
    kind: 'suga-runda',
    round: game.round,
    ended_at: '',
    players: here
      .map((id) => ({ profile_id: id, username: nameOf(state, id), it_ms: Math.round(game.scores[id] ?? 0) }))
      .sort((a, b) => a.it_ms - b.it_ms || a.profile_id - b.profile_id),
  };

  return card('suga-round-over', html`
    <h2 class="mb-2 text-lg font-bold">${t('roundOver')}</h2>
    ${ranking(shown, state, t)}
    <p class="mt-3 text-xs opacity-70 tabular-nums">${t('nextRound', Math.ceil(game.leftMs / 1000))}</p>
  `);
}

function results(state: HudState, t: Translate, on: HudHandlers): TemplateResult | typeof nothing {
  if (!state.showResults) return nothing;
  const when = new Intl.DateTimeFormat(state.lang === 'en' ? 'en' : 'sr-Latn', { dateStyle: 'short', timeStyle: 'short' });

  return html`
    <div class="pointer-events-auto absolute inset-2 z-10 flex flex-col overflow-hidden rounded-2xl border border-base-300 bg-base-100/95 shadow-lg backdrop-blur" id="suga-results" data-no-steer>
      <div class="mx-auto flex w-full max-w-md items-center justify-between px-4 py-2">
        <h2 class="font-bold">${t('lastRounds')}</h2>
        <button type="button" class="d-btn d-btn-ghost d-btn-sm" id="suga-results-close" @click=${on.toggleResults}>${t('close')}</button>
      </div>
      <div class="mx-auto w-full max-w-md flex-1 overflow-y-auto px-4 py-3">
        ${state.rounds.length === 0
          ? html`<p class="opacity-70">${t('noRounds')}</p>`
          : html`<ul class="flex flex-col gap-4" id="suga-rounds">
              ${state.rounds.map((round) => html`
                <li data-round=${round.round}>
                  <p class="mb-1 text-xs opacity-60">${when.format(new Date(round.ended_at))}</p>
                  ${ranking(round, state, t)}
                </li>
              `)}
            </ul>`}
      </div>
    </div>
  `;
}

function hint(state: HudState, t: Translate): TemplateResult | typeof nothing {
  if (state.status !== 'joined' || !state.active || state.showResults || state.game.phase === 'end') return nothing;

  const mouse = matchMedia('(pointer: fine)').matches;
  let text: string | null = null;
  if (state.fullscreen && !state.locked && mouse) text = t('lockHint', 'Esc');
  else if (!state.hinted) text = mouse && !state.focused ? t('hintClick', 'WASD') : t('hint', 'WASD');
  else if (mouse && !state.focused) text = t('focusHint', 'WASD');
  else if (state.game.phase === 'wait') text = t('waitingHint');
  if (!text) return nothing;

  return html`
    <p class="pointer-events-none absolute inset-x-4 top-2 mx-auto max-w-md rounded-xl bg-base-100/85 px-3 py-2 text-center text-sm shadow backdrop-blur" id="suga-hint">${text}</p>
  `;
}

/** The bar over the arena. */
export function bar(state: HudState, t: Translate, on: HudHandlers): TemplateResult {
  return html`
    <div class="flex min-w-0 flex-1 items-center gap-2 sm:flex-none" id="suga-status">${status(state, t)}</div>
    ${chips(state, t)}
    <div class="ml-auto flex shrink-0 items-center gap-1">
      <button type="button" class="d-btn d-btn-ghost d-btn-sm" id="suga-results-toggle" @click=${on.toggleResults}>${t('results')}</button>
      ${state.canFullscreen
        ? html`<button
            type="button"
            class="d-btn d-btn-ghost d-btn-sm d-btn-square"
            id="suga-fullscreen"
            title=${state.fullscreen ? t('exitFullscreen') : t('fullscreen')}
            aria-label=${state.fullscreen ? t('exitFullscreen') : t('fullscreen')}
            @click=${on.toggleFullscreen}
          >${state.fullscreen ? SHRINK : EXPAND}</button>`
        : nothing}
    </div>
  `;
}

/** What lies over the arena: cards, the results, and the hint at the top, away from a thumb below. */
export function layer(state: HudState, t: Translate, on: HudHandlers): TemplateResult {
  const front = blocker(state, t, on);
  return html`
    ${front !== nothing ? front : roundOver(state, t)}
    ${results(state, t, on)}
    ${hint(state, t)}
  `;
}
