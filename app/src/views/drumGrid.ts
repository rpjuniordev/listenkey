// Drum grid: one row per drum, hits scroll from right to left past the playhead.
import type { DrumHit } from "../lkey";
import type { ViewContext } from "./common";

const ROWS = [
  { drum: "prato", label: "PRATO" },
  { drum: "chimbal", label: "CHIMBAL" },
  { drum: "caixa", label: "CAIXA" },
  { drum: "bumbo", label: "BUMBO" },
];

// kit pieces (photos with transparent background); vector drawings are the fallback
const SPRITES: Record<string, HTMLImageElement> = {};
for (const r of ROWS) {
  const img = new Image();
  img.src = `/kit/${r.drum}.png`;
  SPRITES[r.drum] = img;
}
const spritesReady = () => ROWS.every((r) => SPRITES[r.drum].complete && SPRITES[r.drum].naturalWidth > 0);

export function drawDrumGrid(v: ViewContext, hits: DrumHit[]) {
  const { ctx, w, h, time, focus, accent } = v;
  const padsH = Math.min(110, h * 0.42);
  const gridH = h - padsH;
  const labelW = 80, rowH = gridH / ROWS.length;
  const playX = labelW + (w - labelW) * 0.2;
  const pxPerSec = (w - playX) / focus;
  ctx.fillStyle = "#0b0f14";
  ctx.fillRect(0, 0, w, h);
  ROWS.forEach((r, i) => {
    ctx.fillStyle = "rgba(255,255,255,0.7)";
    ctx.font = "12px sans-serif";
    ctx.fillText(r.label, 10, i * rowH + rowH / 2 + 4);
    ctx.strokeStyle = "rgba(255,255,255,0.08)";
    ctx.beginPath(); ctx.moveTo(labelW, (i + 1) * rowH); ctx.lineTo(w, (i + 1) * rowH); ctx.stroke();
  });
  for (const hit of hits) {
    const xx = playX + (hit.time - time) * pxPerSec;
    if (xx < labelW || xx > w) continue;
    const row = ROWS.findIndex((r) => r.drum === hit.drum);
    if (row < 0) continue;
    const near = Math.abs(hit.time - time) < 0.08;
    ctx.fillStyle = accent;
    ctx.globalAlpha = near ? 1 : 0.4 + 0.5 * (hit.velocity / 127);
    ctx.fillRect(xx - 6, row * rowH + 6, 12, rowH - 12);
  }
  ctx.globalAlpha = 1;
  ctx.fillStyle = "#fff";
  ctx.fillRect(playX, 0, 2, gridH);

  // drum kit: each piece drawn, lighting up when it is hit
  ctx.fillStyle = "#07090c";
  ctx.fillRect(0, gridH, w, padsH);
  const padW = w / ROWS.length;
  const labelH = 14;
  const useSprites = spritesReady();
  // each piece as big as its pad allows (cymbals are wide and flat, drums tall)
  const fit = (img: HTMLImageElement) => Math.min(padW * 0.55 / img.naturalWidth, (padsH - labelH - 6) / img.naturalHeight);
  ROWS.forEach((r, i) => {
    const last = hits.filter((hh) => hh.drum === r.drum && hh.time <= time && time - hh.time < 0.2);
    const glow = last.length ? 1 - (time - last[last.length - 1].time) / 0.2 : 0;
    const cx = padW * (i + 0.5);
    ctx.save();
    ctx.shadowColor = accent; ctx.shadowBlur = 24 * glow;
    if (useSprites) {
      const img = SPRITES[r.drum];
      const k = fit(img) * (1 + 0.05 * glow);
      const iw = img.naturalWidth * k, ih = img.naturalHeight * k;
      const bottom = gridH + padsH - labelH - 2;
      ctx.drawImage(img, cx - iw / 2, bottom - ih, iw, ih);
      if (glow > 0) { // light up the piece when it is hit
        ctx.shadowBlur = 0;
        ctx.globalCompositeOperation = "lighter";
        ctx.globalAlpha = 0.35 * glow;
        ctx.drawImage(img, cx - iw / 2, bottom - ih, iw, ih);
      }
    } else {
      const cy = gridH + padsH * 0.36, size = Math.min(padW * 0.28, padsH * 0.3);
      PIECES[r.drum](ctx, cx, cy, size, accent, glow);
    }
    ctx.restore();
    ctx.fillStyle = glow > 0 ? accent : "rgba(255,255,255,0.75)";
    ctx.font = "bold 10px sans-serif";
    ctx.textAlign = "center";
    ctx.fillText(r.label, cx, gridH + padsH - 3);
    ctx.textAlign = "left";
  });
}

type Draw = (c: CanvasRenderingContext2D, x: number, y: number, s: number, accent: string, glow: number) => void;

function cymbal(c: CanvasRenderingContext2D, x: number, y: number, rx: number, ry: number, accent: string, glow: number) {
  const g = c.createRadialGradient(x, y - ry * 0.3, rx * 0.05, x, y, rx);
  g.addColorStop(0, "#f6dc8a"); g.addColorStop(0.15, "#b8862f"); g.addColorStop(0.6, "#d9ad55"); g.addColorStop(1, "#8a6420");
  c.fillStyle = g;
  c.beginPath(); c.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2); c.fill();
  c.strokeStyle = "rgba(90,60,10,0.5)"; c.lineWidth = 0.7;
  for (const k of [0.35, 0.6, 0.85]) { c.beginPath(); c.ellipse(x, y, rx * k, ry * k, 0, 0, Math.PI * 2); c.stroke(); }
  if (glow > 0) { c.strokeStyle = accent; c.lineWidth = 3; c.globalAlpha = glow; c.beginPath(); c.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2); c.stroke(); c.globalAlpha = 1; }
}

function stand(c: CanvasRenderingContext2D, x: number, top: number, bottom: number) {
  c.strokeStyle = "#9aa0a6"; c.lineWidth = 2;
  c.beginPath(); c.moveTo(x, top); c.lineTo(x, bottom); c.stroke();
  c.beginPath(); c.moveTo(x, bottom); c.lineTo(x - 9, bottom + 6); c.moveTo(x, bottom); c.lineTo(x + 9, bottom + 6); c.stroke();
}

function drumShell(c: CanvasRenderingContext2D, x: number, y: number, rx: number, h: number, accent: string, glow: number, shell: string) {
  const ry = rx * 0.28;
  // shell
  const g = c.createLinearGradient(x - rx, 0, x + rx, 0);
  g.addColorStop(0, shell); g.addColorStop(0.5, "#fff3"); g.addColorStop(0.51, shell); g.addColorStop(1, "#000");
  c.fillStyle = shell; c.fillRect(x - rx, y, rx * 2, h);
  c.fillStyle = g; c.globalAlpha = 0.5; c.fillRect(x - rx, y, rx * 2, h); c.globalAlpha = 1;
  c.fillStyle = shell; c.beginPath(); c.ellipse(x, y + h, rx, ry, 0, 0, Math.PI); c.fill();
  // chrome rims and lugs
  c.fillStyle = "#c9ced3";
  c.fillRect(x - rx, y - 2, rx * 2, 4); c.fillRect(x - rx, y + h - 2, rx * 2, 4);
  for (let k = -2; k <= 2; k++) c.fillRect(x + k * rx * 0.42 - 1.5, y + h * 0.3, 3, h * 0.4);
  // head
  c.fillStyle = glow > 0 ? accent : "#e9e6df";
  c.globalAlpha = glow > 0 ? 0.5 + 0.5 * glow : 1;
  c.beginPath(); c.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2); c.fill();
  c.globalAlpha = 1;
  c.strokeStyle = "#c9ced3"; c.lineWidth = 2;
  c.beginPath(); c.ellipse(x, y, rx, ry, 0, 0, Math.PI * 2); c.stroke();
}

const PIECES: Record<string, Draw> = {
  prato: (c, x, y, s, a, g) => { stand(c, x, y, y + s * 0.9); cymbal(c, x, y - s * 0.1, s * 1.5, s * 0.32, a, g); },
  chimbal: (c, x, y, s, a, g) => {
    stand(c, x, y - s * 0.2, y + s * 0.9);
    const open = g * s * 0.12;
    cymbal(c, x, y + s * 0.05, s * 1.1, s * 0.22, a, 0);
    cymbal(c, x, y - s * 0.2 - open, s * 1.1, s * 0.22, a, g);
  },
  caixa: (c, x, y, s, a, g) => drumShell(c, x, y - s * 0.3, s * 1.15, s * 0.7, a, g, "#b02a2a"),
  bumbo: (c, x, y, s, a, g) => {
    // front view: big head with a port, two feet
    const r = s * 0.95;
    c.fillStyle = "#c9ced3"; c.beginPath(); c.arc(x, y + s * 0.1, r + 4, 0, Math.PI * 2); c.fill();
    c.fillStyle = "#7a1d1d"; c.beginPath(); c.arc(x, y + s * 0.1, r + 1, 0, Math.PI * 2); c.fill();
    c.fillStyle = g > 0 ? a : "#1d1f22";
    c.globalAlpha = g > 0 ? 0.55 + 0.45 * g : 1;
    c.beginPath(); c.arc(x, y + s * 0.1, r * 0.86, 0, Math.PI * 2); c.fill();
    c.globalAlpha = 1;
    c.fillStyle = "#000"; c.beginPath(); c.arc(x + r * 0.4, y + s * 0.35, r * 0.16, 0, Math.PI * 2); c.fill();
    c.fillStyle = "rgba(255,255,255,0.7)"; c.font = `bold ${Math.round(r * 0.28)}px sans-serif`;
    c.textAlign = "center"; c.fillText("LK", x - r * 0.15, y + s * 0.05); c.textAlign = "left";
  },
};
