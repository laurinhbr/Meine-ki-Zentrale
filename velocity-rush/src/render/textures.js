/**
 * Prozedurale Texturen (auf einem Canvas gezeichnet, keine Bilddateien nötig).
 */
import { CanvasTexture, RepeatWrapping, SRGBColorSpace, LinearMipmapLinearFilter } from 'three';

function rng(seed) {
  let s = seed >>> 0;
  return () => {
    s = (s + 0x6d2b79f5) >>> 0;
    let t = s;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function canvas(w, h) {
  const c = document.createElement('canvas');
  c.width = w; c.height = h;
  return [c, c.getContext('2d')];
}

function finish(c, renderer, { repeat = true, color = true } = {}) {
  const t = new CanvasTexture(c);
  if (repeat) t.wrapS = t.wrapT = RepeatWrapping;
  if (color) t.colorSpace = SRGBColorSpace;
  t.minFilter = LinearMipmapLinearFilter;
  t.anisotropy = renderer ? Math.min(8, renderer.capabilities.getMaxAnisotropy()) : 4;
  t.needsUpdate = true;
  return t;
}

/** Körniges Rauschen über eine Grundfarbe legen. */
function speckle(ctx, w, h, count, colors, sizeMin, sizeMax, rand, alpha = 1) {
  ctx.globalAlpha = alpha;
  for (let i = 0; i < count; i++) {
    ctx.fillStyle = colors[(rand() * colors.length) | 0];
    const s = sizeMin + rand() * (sizeMax - sizeMin);
    ctx.fillRect(rand() * w, rand() * h, s, s);
  }
  ctx.globalAlpha = 1;
}

/** Fahrbahn: Asphalt mit weißen Randlinien (u = quer 0..1, v = 10 m längs). */
export function asphaltTexture(renderer, { lines = true } = {}) {
  const [c, ctx] = canvas(512, 512);
  const rand = rng(7);
  ctx.fillStyle = '#3d4046';
  ctx.fillRect(0, 0, 512, 512);
  speckle(ctx, 512, 512, 26000, ['#33363b', '#474a50', '#2c2e33', '#52555b'], 1, 2.4, rand, 0.55);
  // leichte Fahrspuren (dunkler, gummiert)
  const g = ctx.createLinearGradient(0, 0, 512, 0);
  g.addColorStop(0.0, 'rgba(0,0,0,0)');
  g.addColorStop(0.3, 'rgba(15,15,18,0.16)');
  g.addColorStop(0.42, 'rgba(0,0,0,0)');
  g.addColorStop(0.58, 'rgba(0,0,0,0)');
  g.addColorStop(0.7, 'rgba(15,15,18,0.16)');
  g.addColorStop(1.0, 'rgba(0,0,0,0)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, 512, 512);
  if (lines) {
    ctx.fillStyle = '#e9e9e4';
    ctx.fillRect(512 * 0.012, 0, 512 * 0.018, 512);
    ctx.fillRect(512 * 0.970, 0, 512 * 0.018, 512);
    speckle(ctx, 512, 512, 1600, ['#3d4046'], 1, 2, rand, 0.5);
  }
  return finish(c, renderer);
}

/** Gleichmäßiger Asphalt für Flächen (Weltkoordinaten-UV). */
export function padTexture(renderer) {
  const [c, ctx] = canvas(512, 512);
  const rand = rng(11);
  ctx.fillStyle = '#44474d';
  ctx.fillRect(0, 0, 512, 512);
  speckle(ctx, 512, 512, 24000, ['#3a3d42', '#4e5157', '#35383d', '#575a60'], 1, 2.2, rand, 0.5);
  // Fugen der Betonplatten
  ctx.strokeStyle = 'rgba(30,30,34,0.5)';
  ctx.lineWidth = 2;
  ctx.strokeRect(0, 0, 512, 512);
  return finish(c, renderer);
}

/** Randstein: rot/weiß, eine Periode = 4 m längs. */
export function kerbTexture(renderer) {
  const [c, ctx] = canvas(64, 256);
  ctx.fillStyle = '#d8382c';
  ctx.fillRect(0, 0, 64, 128);
  ctx.fillStyle = '#f2f0ea';
  ctx.fillRect(0, 128, 64, 128);
  const rand = rng(3);
  speckle(ctx, 64, 256, 900, ['rgba(0,0,0,0.25)', 'rgba(255,255,255,0.2)'], 1, 2, rand, 0.4);
  return finish(c, renderer);
}

export function gravelTexture(renderer) {
  const [c, ctx] = canvas(512, 512);
  const rand = rng(5);
  ctx.fillStyle = '#b5a483';
  ctx.fillRect(0, 0, 512, 512);
  speckle(ctx, 512, 512, 30000, ['#9c8b6c', '#c9b897', '#8a7a5e', '#d6c7a6', '#a59479'], 1.5, 4, rand, 0.8);
  speckle(ctx, 512, 512, 2500, ['#6e6150', '#e2d6bb'], 3, 6, rand, 0.6);
  return finish(c, renderer);
}

export function grassTexture(renderer) {
  const [c, ctx] = canvas(512, 512);
  const rand = rng(9);
  ctx.fillStyle = '#5a8a3e';
  ctx.fillRect(0, 0, 512, 512);
  // weiche Flecken
  for (let i = 0; i < 60; i++) {
    const x = rand() * 512, y = rand() * 512, r = 30 + rand() * 90;
    const g = ctx.createRadialGradient(x, y, 0, x, y, r);
    const col = rand() < 0.5 ? 'rgba(70,110,45,0.35)' : 'rgba(110,150,70,0.3)';
    g.addColorStop(0, col);
    g.addColorStop(1, 'rgba(0,0,0,0)');
    ctx.fillStyle = g;
    ctx.fillRect(x - r, y - r, 2 * r, 2 * r);
  }
  // Halme
  for (let i = 0; i < 26000; i++) {
    const x = rand() * 512, y = rand() * 512;
    ctx.strokeStyle = ['#4d7a33', '#6c9c48', '#3f6b2b', '#7aa955'][(rand() * 4) | 0];
    ctx.globalAlpha = 0.5;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + (rand() - 0.5) * 3, y - 2 - rand() * 4);
    ctx.stroke();
  }
  ctx.globalAlpha = 1;
  return finish(c, renderer);
}

/** Betonmauer mit rot-weißem Band oben. */
export function wallTexture(renderer) {
  const [c, ctx] = canvas(256, 128);
  const rand = rng(13);
  ctx.fillStyle = '#c9c7c1';
  ctx.fillRect(0, 0, 256, 128);
  speckle(ctx, 256, 128, 5000, ['#b5b3ad', '#d8d6d0', '#a9a7a1'], 1, 2, rand, 0.5);
  for (let i = 0; i < 8; i++) {
    ctx.fillStyle = i % 2 ? '#f3f1ea' : '#d33b2f';
    ctx.fillRect(i * 32, 0, 32, 22);
  }
  ctx.fillStyle = 'rgba(0,0,0,0.25)';
  ctx.fillRect(0, 124, 256, 4);
  return finish(c, renderer);
}

/** Schachbrett (Start/Ziel). */
export function checkerTexture(renderer, n = 8) {
  const [c, ctx] = canvas(256, 256);
  const s = 256 / n;
  for (let i = 0; i < n; i++) for (let j = 0; j < n; j++) {
    ctx.fillStyle = (i + j) % 2 ? '#111' : '#f4f4f0';
    ctx.fillRect(i * s, j * s, s, s);
  }
  return finish(c, renderer);
}

/** Banner mit Text (für Startbogen und Checkpoints). */
export function bannerTexture(renderer, text, { bg = '#14161b', fg = '#ffffff', accent = '#ff5a2a', w = 1024, h = 128 } = {}) {
  const [c, ctx] = canvas(w, h);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);
  ctx.fillStyle = accent;
  ctx.fillRect(0, h - 10, w, 10);
  ctx.fillRect(0, 0, w, 6);
  ctx.font = `italic 800 ${Math.round(h * 0.56)}px "Segoe UI", Arial, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillStyle = fg;
  ctx.fillText(text, w / 2, h / 2 + 2);
  return finish(c, renderer, { repeat: false });
}

/** Fahrbahnmarkierungen (Kreis, Linien) auf transparentem Grund. */
export function markingCanvas(size, draw) {
  const [c, ctx] = canvas(size, size);
  draw(ctx, size);
  return c;
}

export function textureFromCanvas(c, renderer, opts) { return finish(c, renderer, opts); }
