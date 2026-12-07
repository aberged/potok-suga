// The arena on a canvas, in the colours of the page's theme.

import { FREEZE_MS, type Game } from './game';
import type { Seen } from './net';
import { ARENA, PILLARS, RADIUS, type Point } from './physics';

type Colors = {
  floor: string;
  line: string;
  pillar: string;
  text: string;
  primary: string;
  it: string;
  frozen: string;
};

const FALLBACK: Colors = {
  floor: '#f2f2f2',
  line: '#d9d9d9',
  pillar: '#c8c8c8',
  text: '#1f2937',
  primary: '#4f46e5',
  it: '#dc2626',
  frozen: '#d97706',
};

/** The page's daisyUI colours, which the frame gets with the page's CSS and theme. */
function themeColors(): Colors {
  const style = getComputedStyle(document.documentElement);
  const read = (name: string, fallback: string) => style.getPropertyValue(name).trim() || fallback;
  return {
    floor: read('--color-base-200', FALLBACK.floor),
    line: read('--color-base-300', FALLBACK.line),
    pillar: read('--color-base-300', FALLBACK.pillar),
    text: read('--color-base-content', FALLBACK.text),
    primary: read('--color-primary', FALLBACK.primary),
    it: read('--color-error', FALLBACK.it),
    frozen: read('--color-warning', FALLBACK.frozen),
  };
}

/** A colour of one's own when there is no picture, the same on every page. */
function ownHue(profileId: number): string {
  return `hsl(${(profileId * 137) % 360} 55% 55%)`;
}

export class Arena {
  readonly canvas: HTMLCanvasElement;
  private context: CanvasRenderingContext2D;
  private colors = themeColors();
  private pictures = new Map<string, HTMLImageElement>();
  /** CSS px per side. */
  private size = 0;

  constructor(canvas: HTMLCanvasElement) {
    this.canvas = canvas;
    this.context = canvas.getContext('2d')!;

    // The page tells the frame its theme on <html data-theme>: read the colours again.
    new MutationObserver(() => {
      this.colors = themeColors();
    }).observe(document.documentElement, { attributes: true, attributeFilter: ['data-theme', 'class', 'style'] });
  }

  /** The largest square that fits; sharp on screens with more pixels than CSS px. */
  fit(width: number, height: number) {
    const size = Math.max(120, Math.floor(Math.min(width, height)));
    if (size === this.size && this.canvas.width === Math.round(size * devicePixelRatio)) return;
    this.size = size;
    this.canvas.style.width = `${size}px`;
    this.canvas.style.height = `${size}px`;
    this.canvas.width = Math.round(size * devicePixelRatio);
    this.canvas.height = Math.round(size * devicePixelRatio);
  }

  private picture(url: string): HTMLImageElement | null {
    if (!url) return null;
    let image = this.pictures.get(url);
    if (!image) {
      image = new Image();
      image.decoding = 'async';
      image.referrerPolicy = 'no-referrer';
      image.src = url;
      this.pictures.set(url, image);
    }
    return image.complete && image.naturalWidth > 0 ? image : null;
  }

  draw(seen: readonly Seen[], game: Game, now: number, aim: Point | null) {
    const context = this.context;
    const colors = this.colors;
    const scale = this.canvas.width / ARENA;
    const px = devicePixelRatio;

    context.setTransform(1, 0, 0, 1, 0, 0);
    context.clearRect(0, 0, this.canvas.width, this.canvas.height);
    context.setTransform(scale, 0, 0, scale, 0, 0);

    // Floor with a faint grid.
    context.fillStyle = colors.floor;
    roundedRect(context, 0, 0, ARENA, ARENA, 24);
    context.fill();
    context.strokeStyle = colors.line;
    context.lineWidth = 2;
    context.beginPath();
    for (let at = 100; at < ARENA; at += 100) {
      context.moveTo(at, 0);
      context.lineTo(at, ARENA);
      context.moveTo(0, at);
      context.lineTo(ARENA, at);
    }
    context.stroke();

    for (const pillar of PILLARS) {
      context.fillStyle = colors.pillar;
      context.beginPath();
      context.arc(pillar.x, pillar.y, pillar.r, 0, Math.PI * 2);
      context.fill();
      context.strokeStyle = colors.text;
      context.globalAlpha = 0.25;
      context.lineWidth = 3;
      context.stroke();
      context.globalAlpha = 1;
    }

    // Whoever is it last, on top of the others.
    const order = [...seen].sort((a, b) => Number(a.profile.profile_id === game.it) - Number(b.profile.profile_id === game.it));
    for (const { profile, body, me } of order) {
      const isIt = game.phase === 'play' && profile.profile_id === game.it;

      if (isIt) {
        const pulse = 0.5 + 0.5 * Math.sin(now / 160);
        context.fillStyle = colors.it;
        context.globalAlpha = 0.18 + 0.12 * pulse;
        context.beginPath();
        context.arc(body.x, body.y, RADIUS + 14 + 6 * pulse, 0, Math.PI * 2);
        context.fill();
        context.globalAlpha = 1;
      }

      // The picture in a circle, or a coloured circle with the first letter.
      context.save();
      context.beginPath();
      context.arc(body.x, body.y, RADIUS, 0, Math.PI * 2);
      context.clip();
      const image = this.picture(profile.profile_picture_url);
      if (image) {
        context.fillStyle = colors.floor;
        context.fillRect(body.x - RADIUS, body.y - RADIUS, RADIUS * 2, RADIUS * 2);
        context.drawImage(image, body.x - RADIUS, body.y - RADIUS, RADIUS * 2, RADIUS * 2);
      } else {
        context.fillStyle = ownHue(profile.profile_id);
        context.fillRect(body.x - RADIUS, body.y - RADIUS, RADIUS * 2, RADIUS * 2);
        context.fillStyle = '#fff';
        context.font = `600 ${RADIUS}px system-ui, sans-serif`;
        context.textAlign = 'center';
        context.textBaseline = 'middle';
        context.fillText(profile.username.slice(0, 1).toUpperCase(), body.x, body.y + 1);
      }
      context.restore();

      context.beginPath();
      context.arc(body.x, body.y, RADIUS, 0, Math.PI * 2);
      context.lineWidth = isIt ? 7 : me ? 5 : 3;
      context.strokeStyle = isIt ? colors.it : me ? colors.primary : colors.text;
      context.globalAlpha = isIt || me ? 1 : 0.35;
      context.stroke();
      context.globalAlpha = 1;

      // Just tagged: a ring running out while it stands still.
      if (isIt && game.frozenMs > 0) {
        context.beginPath();
        context.arc(body.x, body.y, RADIUS + 9, -Math.PI / 2, -Math.PI / 2 + (Math.PI * 2 * game.frozenMs) / FREEZE_MS);
        context.lineWidth = 5;
        context.strokeStyle = colors.frozen;
        context.stroke();
      }

      // The name under the circle, about 12 CSS px whatever the arena's size.
      const fontSize = Math.max(12, (12 * px) / scale);
      context.font = `${me ? 700 : 500} ${fontSize}px system-ui, sans-serif`;
      context.textAlign = 'center';
      context.textBaseline = 'top';
      context.fillStyle = colors.text;
      context.globalAlpha = 0.85;
      context.fillText(profile.username, body.x, body.y + RADIUS + 6, 220);
      context.globalAlpha = 1;
    }

    // With a locked pointer, a cross where the player is headed.
    if (aim) {
      context.strokeStyle = colors.primary;
      context.lineWidth = 3;
      context.beginPath();
      context.moveTo(aim.x - 12, aim.y);
      context.lineTo(aim.x + 12, aim.y);
      context.moveTo(aim.x, aim.y - 12);
      context.lineTo(aim.x, aim.y + 12);
      context.stroke();
    }

  }
}

function roundedRect(context: CanvasRenderingContext2D, x: number, y: number, width: number, height: number, r: number) {
  context.beginPath();
  // Older WebViews have no roundRect: square corners will do.
  if (typeof context.roundRect === 'function') context.roundRect(x, y, width, height, r);
  else context.rect(x, y, width, height);
}
