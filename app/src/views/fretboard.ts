// Guitar (6 strings) / bass (4): a tab-style timeline on top (notes scroll past the
// playhead on the string where they are played) and the neck below with what sounds now.
import type { Note } from "../lkey";
import type { ViewContext } from "./common";

const TUNINGS = { guitarra: [64, 59, 55, 50, 45, 40], baixo: [43, 38, 33, 28] };
const FRETS = 22;

interface Placed { n: Note; s: number; fret: number }

// Assign strings once per note list: lowest fret on a string that is free at that moment.
const cache = new WeakMap<Note[], Placed[]>();
function place(notes: Note[], strings: number[]): Placed[] {
  const hit = cache.get(notes);
  if (hit) return hit;
  const busyUntil = strings.map(() => -1);
  const out: Placed[] = [];
  for (const n of [...notes].sort((a, b) => a.start - b.start)) {
    let best: [number, number] | null = null;
    strings.forEach((open, s) => {
      const fret = n.pitch - open;
      if (fret < 0 || fret > FRETS || busyUntil[s] > n.start + 0.02) return;
      if (!best || fret < best[1]) best = [s, fret];
    });
    if (!best) continue;
    const [s, fret] = best as [number, number];
    busyUntil[s] = n.end;
    out.push({ n, s, fret });
  }
  cache.set(notes, out);
  return out;
}

export function drawFretboard(v: ViewContext, notes: Note[], instrument: "guitarra" | "baixo") {
  const { ctx, w, h, time, accent } = v;
  const strings = TUNINGS[instrument];
  const placed = place(notes, strings);
  const tabH = h * 0.45, neckY = tabH + 6, neckH = h - neckY;

  // ---- tab timeline
  ctx.fillStyle = "#0b0f14";
  ctx.fillRect(0, 0, w, tabH);
  const lookahead = Math.min(v.focus, 6), playX = 70;
  const pxPerSec = (w - playX) / lookahead;
  const rowH = tabH / strings.length;
  ctx.strokeStyle = "rgba(255,255,255,0.12)";
  strings.forEach((_, i) => { ctx.beginPath(); ctx.moveTo(0, (i + 0.5) * rowH); ctx.lineTo(w, (i + 0.5) * rowH); ctx.stroke(); });
  const barH = Math.max(12, rowH * 0.86);
  ctx.font = `bold ${Math.round(Math.min(14, barH * 0.8))}px sans-serif`;
  ctx.textBaseline = "middle";
  ctx.textAlign = "center";
  for (const p of placed) {
    const x0 = playX + (p.n.start - time) * pxPerSec, x1 = playX + (p.n.end - time) * pxPerSec;
    if (x1 < 0 || x0 > w) continue;
    const y = (p.s + 0.5) * rowH;
    const now = p.n.start <= time && p.n.end >= time;
    ctx.fillStyle = accent;
    ctx.globalAlpha = now ? 1 : 0.6;
    ctx.beginPath(); ctx.roundRect(x0, y - barH / 2, Math.max(barH, x1 - x0), barH, 4); ctx.fill();
    ctx.globalAlpha = 1;
    // fret number in a dark badge at the start of the bar: readable on any colour
    const bx = Math.min(Math.max(x0, 2), Math.max(x0, x1 - barH)); // keep the number on screen
    ctx.fillStyle = now ? "#fff" : "#0b0f14";
    ctx.beginPath(); ctx.roundRect(bx + 1, y - barH / 2 + 1, barH - 2, barH - 2, 3); ctx.fill();
    ctx.fillStyle = now ? "#000" : "#fff";
    ctx.fillText(String(p.fret), bx + barH / 2, y + 1);
  }
  ctx.textAlign = "left";
  ctx.fillStyle = "#fff";
  ctx.fillRect(playX, 0, 2, tabH);

  // ---- neck
  const nutX = 34, fretW = (w - nutX - 10) / FRETS, strGap = neckH / (strings.length + 1);
  const fy = (s: number) => neckY + (s + 1) * strGap;
  ctx.fillStyle = "#2a1d14";
  ctx.fillRect(0, neckY, w, neckH);
  ctx.fillStyle = "rgba(255,255,255,0.35)";
  for (const f of [3, 5, 7, 9, 15, 17, 19, 21]) {
    ctx.beginPath(); ctx.arc(nutX + (f - 0.5) * fretW, neckY + neckH / 2, 4, 0, Math.PI * 2); ctx.fill();
  }
  for (const dy of [-1, 1]) {
    ctx.beginPath(); ctx.arc(nutX + 11.5 * fretW, neckY + neckH / 2 + dy * strGap, 4, 0, Math.PI * 2); ctx.fill();
  }
  ctx.strokeStyle = "#c9c9c9";
  for (let f = 0; f <= FRETS; f++) {
    ctx.lineWidth = f === 0 ? 5 : 1.5;
    ctx.beginPath(); ctx.moveTo(nutX + f * fretW, fy(0) - strGap * 0.4); ctx.lineTo(nutX + f * fretW, fy(strings.length - 1) + strGap * 0.4); ctx.stroke();
  }
  strings.forEach((_, i) => {
    ctx.strokeStyle = "#e2e2e2"; ctx.lineWidth = 1 + i * 0.45;
    ctx.beginPath(); ctx.moveTo(nutX, fy(i)); ctx.lineTo(w - 10, fy(i)); ctx.stroke();
  });
  const r = Math.min(12, strGap * 0.48);
  for (const p of placed) {
    const now = p.n.start <= time && p.n.end >= time;
    const soon = !now && p.n.start > time && p.n.start - time < 0.6;
    if (!now && !soon) continue;
    const cx = p.fret === 0 ? nutX - 14 : nutX + (p.fret - 0.5) * fretW;
    ctx.globalAlpha = now ? 1 : 0.35;
    ctx.fillStyle = accent;
    ctx.shadowColor = accent; ctx.shadowBlur = now ? 12 : 0;
    ctx.beginPath(); ctx.arc(cx, fy(p.s), r, 0, Math.PI * 2); ctx.fill();
    ctx.shadowBlur = 0;
    if (now) { // fret number on the pressed note
      ctx.fillStyle = "#000";
      ctx.font = `bold ${Math.round(r * 1.1)}px sans-serif`;
      ctx.textAlign = "center"; ctx.textBaseline = "middle";
      ctx.fillText(String(p.fret), cx, fy(p.s) + 1);
      ctx.textAlign = "left";
    }
  }
  ctx.globalAlpha = 1;
}
