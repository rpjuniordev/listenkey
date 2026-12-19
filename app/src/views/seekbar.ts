// Progress bar: whole song, chord colour bands, the highlighted focus window, the playhead.
import type { Chord } from "../lkey";

export function drawSeekbar(c: HTMLCanvasElement, ctx: CanvasRenderingContext2D, w: number, h: number,
  time: number, duration: number, focus: number, chords: Chord[], accent: string) {
  ctx.clearRect(0, 0, w, h);
  if (!duration) return;
  const x = (t: number) => (t / duration) * w;
  // chord changes as faint ticks: shows the song's structure at a glance
  ctx.fillStyle = "rgba(255,255,255,0.10)";
  for (const ch of chords) ctx.fillRect(x(ch.start_time), h * 0.3, 1, h * 0.4);
  // played part
  ctx.fillStyle = accent;
  ctx.globalAlpha = 0.35;
  ctx.fillRect(0, h * 0.42, x(time), h * 0.16);
  // focus window (also the loop range)
  ctx.globalAlpha = 0.28;
  ctx.fillRect(x(time), 2, Math.max(4, x(time + focus) - x(time)), h - 4);
  ctx.globalAlpha = 1;
  ctx.strokeStyle = accent;
  ctx.lineWidth = 1.5;
  ctx.strokeRect(x(time), 2, Math.max(4, x(time + focus) - x(time)), h - 4);
  // playhead knob
  ctx.fillStyle = "#e9eef3";
  ctx.beginPath(); ctx.arc(x(time), h / 2, h * 0.32, 0, Math.PI * 2); ctx.fill();
  void c;
}
