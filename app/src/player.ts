// Playback: one clock (the audio element) drives video, views and chord display.
// The focus window (5/10/15 s) is the highlighted part of the timeline and the loop range.

export class Player {
  focus = 10;
  loop = false;
  private loopStart = 0;
  private pendingSeek: number | null = null;
  private hasVideo = false;
  constructor(public audio: HTMLAudioElement, public video: HTMLVideoElement) {
    audio.addEventListener("play", () => this.syncVideo(true));
    audio.addEventListener("pause", () => this.video.pause());
    audio.addEventListener("seeked", () => this.syncVideo(!audio.paused));
    audio.addEventListener("loadedmetadata", () => {
      if (this.pendingSeek !== null) { const t = this.pendingSeek; this.pendingSeek = null; this.seek(t); }
    });
  }

  get time() { return this.audio.currentTime; }
  get duration() { return this.audio.duration || 0; }

  load(audioUrl: string, videoUrl: string | null) {
    this.audio.src = audioUrl;
    this.hasVideo = !!videoUrl;
    if (videoUrl) this.video.src = videoUrl;
    else { this.video.removeAttribute("src"); this.video.load(); }
    this.video.muted = true;
    this.video.style.display = videoUrl ? "block" : "none";
  }

  toggle() { this.audio.paused ? this.audio.play() : this.audio.pause(); }

  seek(t: number) {
    if (!this.audio.duration) { this.pendingSeek = t; return; } // not loaded yet
    this.audio.currentTime = Math.max(0, Math.min(t, this.duration));
    this.loopStart = this.audio.currentTime;
  }

  setSpeed(rate: number) {
    this.audio.playbackRate = rate;
    this.audio.preservesPitch = true; // slower without changing the key
    this.video.playbackRate = rate;
  }

  setLoop(on: boolean) { this.loop = on; this.loopStart = this.time; }

  /** Call every frame: keeps the loop and the video in step with the audio. */
  tick() {
    if (this.loop && this.time >= this.loopStart + this.focus) this.seek(this.loopStart);
    // re-align the video only when it really drifted and is not already seeking
    if (this.hasVideo && !this.video.seeking && Math.abs(this.video.currentTime - this.time) > 0.25) {
      this.video.currentTime = this.time;
    }
  }

  private syncVideo(play: boolean) {
    if (!this.hasVideo) return;
    this.video.currentTime = this.audio.currentTime;
    if (play) this.video.play().catch(() => {});
  }
}
