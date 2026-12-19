// Keyboard chord diagram (two octaves) — the piano view never shows guitar charts.
import { isBlack } from "./common";

export function drawChordDiagram(ctx: CanvasRenderingContext2D, w: number, h: number, notes: number[], accent: string) {
  const low = 48, high = 83; // C3..B5
  const whites: number[] = [];
  for (let p = low; p <= high; p++) if (!isBlack(p)) whites.push(p);
  const ww = w / whites.length;
  const xOf = new Map<number, number>();
  whites.forEach((p, i) => xOf.set(p, i * ww));
  ctx.clearRect(0, 0, w, h);
  const on = new Set(notes);
  for (const p of whites) {
    ctx.fillStyle = on.has(p) ? accent : "#e8e8e8";
    ctx.fillRect(xOf.get(p)! + 0.5, 0, ww - 1, h);
  }
  for (let p = low; p <= high; p++) {
    if (!isBlack(p)) continue;
    const x = xOf.get(p - 1)! + ww * 0.68;
    ctx.fillStyle = on.has(p) ? accent : "#111";
    ctx.fillRect(x, 0, ww * 0.64, h * 0.6);
  }
}
