// 88-key piano roll: notes fall towards a full-width keyboard; keys light up when played.
import type { Note } from "../lkey";
import { isBlack, type ViewContext } from "./common";

const LOW = 21, HIGH = 108; // A0..C8
const WHITE_COUNT = 52;

function keyGeometry(w: number) {
  const ww = w / WHITE_COUNT;
  const x: number[] = [], width: number[] = [];
  let white = 0;
  for (let p = LOW; p <= HIGH; p++) {
    if (isBlack(p)) { x[p] = white * ww - ww * 0.3; width[p] = ww * 0.6; }
    else { x[p] = white * ww; width[p] = ww; white++; }
  }
  return { x, width };
}

export function drawPianoRoll(v: ViewContext, notes: Note[]) {
  const { ctx, w, h, time, focus, accent } = v;
  const kbH = Math.min(110, h * 0.38);
  const rollH = h - kbH;
  const { x, width } = keyGeometry(w);
  // notes fall over a few seconds so short notes stay readable; the focus window is the loop length
  const lookahead = Math.min(focus, 4);
  const pxPerSec = rollH / lookahead;

  ctx.fillStyle = "#0b0f14";
  ctx.fillRect(0, 0, w, rollH);
  // octave guides
  ctx.strokeStyle = "rgba(255,255,255,0.06)";
  for (let p = 24; p <= HIGH; p += 12) { ctx.beginPath(); ctx.moveTo(x[p], 0); ctx.lineTo(x[p], rollH); ctx.stroke(); }

  const active = new Set<number>();
  ctx.fillStyle = accent;
  for (const n of notes) {
    if (n.end < time || n.start > time + lookahead || n.pitch < LOW || n.pitch > HIGH) continue;
    if (n.start <= time) active.add(n.pitch);
    const y1 = rollH - (n.start - time) * pxPerSec;
    const y0 = rollH - (n.end - time) * pxPerSec;
    ctx.globalAlpha = 0.45 + 0.55 * (n.velocity / 127);
    const top = Math.max(0, y0), bottom = Math.min(rollH, Math.max(y1, y0 + 5));
    ctx.beginPath();
    ctx.roundRect(x[n.pitch] + 1, top, width[n.pitch] - 2, bottom - top, 3);
    ctx.fill();
  }
  ctx.globalAlpha = 1;

  // keyboard: whites first, then blacks on top — shaded so every key reads as a 3D key
  const blackH = kbH * 0.62;
  for (let p = LOW; p <= HIGH; p++) {
    if (isBlack(p)) continue;
    const x0 = x[p], kw = width[p], on = active.has(p);
    const g = ctx.createLinearGradient(0, rollH, 0, rollH + kbH);
    if (on) { g.addColorStop(0, accent); g.addColorStop(1, shade(accent, -0.35)); }
    else { g.addColorStop(0, "#f2f2f2"); g.addColorStop(0.85, "#ffffff"); g.addColorStop(1, "#cfcfcf"); }
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.roundRect(x0 + 0.5, rollH, kw - 1, kbH - 1, [0, 0, 4, 4]); ctx.fill();
    // key separator and front lip
    ctx.fillStyle = "rgba(0,0,0,0.45)";
    ctx.fillRect(x0 + kw - 1, rollH, 1, kbH - 2);
    ctx.fillStyle = on ? "rgba(0,0,0,0.25)" : "rgba(0,0,0,0.12)";
    ctx.fillRect(x0 + 1, rollH + kbH - 7, kw - 2, 6);
  }
  // shadow cast by the panel above the keys
  const sh = ctx.createLinearGradient(0, rollH, 0, rollH + 10);
  sh.addColorStop(0, "rgba(0,0,0,0.55)"); sh.addColorStop(1, "rgba(0,0,0,0)");
  ctx.fillStyle = sh; ctx.fillRect(0, rollH, w, 10);
  for (let p = LOW; p <= HIGH; p++) {
    if (!isBlack(p)) continue;
    const x0 = x[p], kw = width[p], on = active.has(p);
    ctx.fillStyle = "rgba(0,0,0,0.35)"; // shadow on the white keys
    ctx.fillRect(x0 + 2, rollH, kw, blackH + 3);
    const g = ctx.createLinearGradient(x0, 0, x0 + kw, 0);
    if (on) { g.addColorStop(0, shade(accent, -0.3)); g.addColorStop(0.5, accent); g.addColorStop(1, shade(accent, -0.4)); }
    else { g.addColorStop(0, "#050505"); g.addColorStop(0.45, "#2c2c2c"); g.addColorStop(1, "#000"); }
    ctx.fillStyle = g;
    ctx.beginPath(); ctx.roundRect(x0, rollH, kw, blackH, [0, 0, 3, 3]); ctx.fill();
    ctx.fillStyle = on ? "rgba(255,255,255,0.35)" : "rgba(255,255,255,0.18)"; // top bevel
    ctx.fillRect(x0 + kw * 0.2, rollH + blackH - 8, kw * 0.6, 5);
  }
}

/** Lighten (+) or darken (-) a #rrggbb colour. */
function shade(hex: string, amt: number) {
  const n = parseInt(hex.slice(1), 16);
  const f = (c: number) => Math.round(Math.min(255, Math.max(0, amt < 0 ? c * (1 + amt) : c + (255 - c) * amt)));
  return `rgb(${f(n >> 16)},${f((n >> 8) & 255)},${f(n & 255)})`;
}
