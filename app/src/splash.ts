// Startup banner (splash) with a real loading bar: each startup step moves the bar
// when it really finishes. Shown at least MIN_MS so it does not just flash; a click skips it.
import { APOIO, AVISO } from "./apoio";

const MIN_MS = 1800;

export class Splash {
  private el = document.getElementById("splash")!;
  private fill = this.el.querySelector<HTMLElement>(".sp-fill")!;
  private status = this.el.querySelector<HTMLElement>(".sp-status")!;
  private start = performance.now();
  private done = 0;

  constructor(private total: number) {
    this.el.querySelector(".sp-version")!.textContent = `v${APOIO.versao}`;
    this.el.querySelector(".sp-aviso")!.textContent = AVISO;
    this.el.onclick = () => this.hide();
  }

  /** Run one startup step, showing its name, then advance the bar. */
  async step<T>(label: string, work: () => T | Promise<T>): Promise<T | undefined> {
    this.status.textContent = label;
    try { return await work(); }
    catch (e) { console.warn(label, e); return undefined; }
    finally { this.done++; this.fill.style.width = `${(this.done / this.total) * 100}%`; }
  }

  async finish() {
    this.status.textContent = "Pronto!";
    this.fill.style.width = "100%";
    const wait = MIN_MS - (performance.now() - this.start);
    if (wait > 0) await new Promise((r) => setTimeout(r, wait));
    this.hide();
  }

  hide() {
    if (this.el.classList.contains("gone")) return;
    this.el.classList.add("gone");
    setTimeout(() => this.el.remove(), 450);
  }
}

/** Waits until an image is decoded (used for the banner art and the logo). */
export function imageReady(src: string) {
  const img = new Image();
  img.src = src;
  return img.decode();
}
