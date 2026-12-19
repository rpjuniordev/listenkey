export interface ViewContext {
  ctx: CanvasRenderingContext2D;
  w: number; h: number;
  time: number;        // current playback time (s)
  focus: number;       // seconds visible ahead
  accent: string;      // instrument colour
}

export const isBlack = (p: number) => [1, 3, 6, 8, 10].includes(p % 12);

export function resizeCanvas(c: HTMLCanvasElement) {
  const dpr = window.devicePixelRatio || 1;
  const r = c.getBoundingClientRect();
  if (c.width !== Math.round(r.width * dpr) || c.height !== Math.round(r.height * dpr)) {
    c.width = Math.round(r.width * dpr);
    c.height = Math.round(r.height * dpr);
  }
  const ctx = c.getContext("2d")!;
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  return { ctx, w: r.width, h: r.height };
}
