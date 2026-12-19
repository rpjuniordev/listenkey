// Progress window shown while the engine analyses a song (stages, %, elapsed time).
// Fed by the engine's "[listenkey] @..." lines, relayed by Rust as `engine-progress`.

interface Stage { name: string; weight: number }

export class ProgressWindow {
  private stages: Stage[] = [];
  private current = 0;      // 1-based; 0 = not started
  private intra = 0;        // 0..1 inside the current stage
  private start = 0;
  private timer = 0;
  private detail = "";

  constructor(private dlg: HTMLDialogElement) {}

  private defaultNote = "";

  open(title = "ANALISANDO A MÚSICA", note?: string) {
    const n = this.dlg.querySelector<HTMLElement>(".pw-note");
    if (n) { if (!this.defaultNote) this.defaultNote = n.innerHTML; n.innerHTML = note ?? this.defaultNote; }
    this.stages = []; this.current = 0; this.intra = 0; this.detail = ""; this.etaSec = null;
    this.start = Date.now();
    this.dlg.querySelector(".pw-title")!.textContent = title;
    this.dlg.classList.remove("done", "failed");
    this.render();
    this.dlg.showModal();
    this.timer = window.setInterval(() => this.renderTime(), 1000);
  }

  close() { clearInterval(this.timer); this.dlg.close(); }

  finish(ok: boolean, message = "") {
    clearInterval(this.timer);
    if (ok) { this.current = this.stages.length + 1; this.intra = 0; }
    this.dlg.classList.add(ok ? "done" : "failed");
    this.detail = message;
    this.render();
    if (ok) setTimeout(() => this.close(), 1200);
  }

  /** One message from the engine. */
  feed(msg: string) {
    if (msg.startsWith("@etapas ")) {
      this.stages = msg.slice(8).split("|").map((s) => {
        const i = s.lastIndexOf(":");
        return { name: s.slice(0, i), weight: Number(s.slice(i + 1)) || 1 };
      });
    } else if (msg.startsWith("@etapa-final")) {
      this.current = this.stages.length; this.intra = 0;
    } else if (msg.startsWith("@etapa ")) {
      this.current = Number(msg.slice(7)); this.intra = 0;
    } else if (msg.startsWith("@pct ")) {
      this.intra = Math.max(this.intra, Number(msg.slice(5)) / 100);
    } else if (msg.startsWith("@fim")) {
      this.current = this.stages.length + 1;
    } else {
      this.detail = msg;
    }
    this.render();
  }

  private percentExact() {
    const total = this.stages.reduce((a, s) => a + s.weight, 0) || 1;
    let done = 0;
    this.stages.forEach((s, i) => {
      if (i + 1 < this.current) done += s.weight;
      else if (i + 1 === this.current) done += s.weight * this.intra;
    });
    return Math.min(100, (done / total) * 100);
  }

  private percent() { return Math.floor(this.percentExact()); }

  private static fmt(sec: number) {
    sec = Math.max(0, Math.round(sec));
    const h = Math.floor(sec / 3600), m = Math.floor((sec % 3600) / 60), s = sec % 60;
    return h ? `${h}:${String(m).padStart(2, "0")}:${String(s).padStart(2, "0")}`
      : `${m}:${String(s).padStart(2, "0")}`;
  }

  /** Remaining-time estimate from elapsed time and weighted progress (smoothed). */
  private etaSec: number | null = null;
  private eta(elapsed: number): number | null {
    const p = this.percentExact();
    if (p < 2 || elapsed < 15 || p >= 100) return p >= 100 ? 0 : null;
    const raw = (elapsed * (100 - p)) / p;
    // between updates the estimate counts down; new data pulls it gently
    this.etaSec = this.etaSec == null ? raw : 0.85 * this.etaSec + 0.15 * raw;
    return this.etaSec;
  }

  private renderTime() {
    const el = (Date.now() - this.start) / 1000;
    const ended = this.dlg.classList.contains("done") || this.dlg.classList.contains("failed");
    this.dlg.querySelector(".pw-elapsed")!.textContent = ProgressWindow.fmt(el);
    let left = "calculando...", end = "—";
    if (ended) { left = "—"; }
    else {
      const r = this.eta(el);
      if (r != null) {
        left = r < 60 ? "menos de 1 min" : `~${ProgressWindow.fmt(Math.ceil(r / 60) * 60)}`;
        end = new Date(Date.now() + r * 1000).toLocaleTimeString("pt-BR", { hour: "2-digit", minute: "2-digit" });
      }
    }
    this.dlg.querySelector(".pw-left")!.textContent = left;
    this.dlg.querySelector(".pw-end")!.textContent = end;
  }

  private render() {
    const p = this.dlg.classList.contains("done") ? 100 : this.percent();
    this.dlg.querySelector(".pw-pct")!.textContent = `${p}%`;
    (this.dlg.querySelector(".pw-fill") as HTMLElement).style.width = `${p}%`;
    const cur = this.stages[this.current - 1];
    this.dlg.querySelector(".pw-step")!.textContent = this.dlg.classList.contains("failed")
      ? "A análise parou"
      : cur ? `Etapa ${this.current} de ${this.stages.length} · ${cur.name}`
      : this.current > this.stages.length && this.stages.length ? "Concluído!" : "Iniciando o motor...";
    this.dlg.querySelector(".pw-detail")!.textContent = this.detail;
    this.dlg.querySelector(".pw-list")!.innerHTML = this.stages.map((s, i) => {
      const n = i + 1;
      const cls = n < this.current ? "ok" : n === this.current ? "now" : "todo";
      const icon = n < this.current ? "✓" : n === this.current ? "●" : "○";
      return `<li class="${cls}"><span>${icon}</span>${s.name}</li>`;
    }).join("");
    this.renderTime();
  }
}
