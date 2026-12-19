// Stem mixer: mute / solo / volume per separated instrument (stems inside the .lkey).
// The full-mix <audio> stays the clock. While every stem is at its default the mix
// is heard; as soon as one is changed the stems play instead, kept in step with it.

export interface StemState { volume: number; muted: boolean; solo: boolean }

export class Mixer {
  private els = new Map<string, HTMLAudioElement>();
  state = new Map<string, StemState>();
  constructor(private master: HTMLAudioElement) {
    master.addEventListener("play", () => this.active && this.each((e) => e.play().catch(() => {})));
    master.addEventListener("pause", () => this.each((e) => e.pause()));
    master.addEventListener("ratechange", () => this.each((e) => (e.playbackRate = master.playbackRate)));
  }

  load(stems: Record<string, string>) {
    this.each((e) => { e.pause(); e.src = ""; });
    this.els.clear(); this.state.clear();
    for (const [name, url] of Object.entries(stems)) {
      const el = new Audio(url);
      el.preservesPitch = true;
      this.els.set(name, el);
      this.state.set(name, { volume: 1, muted: false, solo: false });
    }
    this.apply();
  }

  get names() { return [...this.els.keys()]; }

  /** true when the user changed something, so stems replace the mix. */
  get active() {
    return [...this.state.values()].some((s) => s.muted || s.solo || s.volume !== 1);
  }

  set(name: string, patch: Partial<StemState>) {
    Object.assign(this.state.get(name)!, patch);
    this.apply();
  }

  reset() { for (const s of this.state.values()) Object.assign(s, { volume: 1, muted: false, solo: false }); this.apply(); }

  private apply() {
    const anySolo = [...this.state.values()].some((s) => s.solo);
    for (const [name, el] of this.els) {
      const s = this.state.get(name)!;
      el.volume = s.muted || (anySolo && !s.solo) ? 0 : s.volume;
    }
    this.master.muted = this.active;
    if (this.active && !this.master.paused) this.sync(true);
    if (!this.active) this.each((e) => e.pause());
  }

  /** Call every frame: re-aligns stems that drifted from the clock. */
  sync(force = false) {
    if (!this.active) return;
    const t = this.master.currentTime;
    this.each((e) => {
      if (force || Math.abs(e.currentTime - t) > 0.06) e.currentTime = t;
      if (!this.master.paused && e.paused) e.play().catch(() => {});
    });
  }

  private each(fn: (e: HTMLAudioElement) => void) { this.els.forEach(fn); }
}
