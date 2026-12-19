// Types and loading for .lkey packages (format: engine/listenkey_engine/lkey.py).
import { invoke, convertFileSrc } from "@tauri-apps/api/core";

export interface Note { start: number; end: number; pitch: number; velocity: number }
export interface DrumHit { time: number; drum: string; note: number; velocity: number }
export interface Chord { start_time: number; end_time: number; chord: string; name: string }
export interface Track { kind: "notes" | "drums"; notes?: Note[]; hits?: DrumHit[]; experimental?: boolean }
export interface TrackInfo { id: string; view: "piano_roll" | "fretboard" | "drum_grid"; kind: string }

export interface Manifest {
  format: string; format_version: number; title: string; artist?: string;
  duration: number; media: { audio: string; video: string | null };
  stems: Record<string, string>; tracks: TrackInfo[]; default_track: string;
}
export interface Analysis {
  duration: number; bpm: number; beats: number[];
  key: { tonic: string; mode: string }; chords: Chord[]; tracks: Record<string, Track>;
}
export interface Song {
  dir: string; manifest: Manifest; analysis: Analysis;
  url(rel: string): string;
  /** URL to play a media file from memory (Blob) — starts and seeks instantly. */
  media(rel: string): Promise<string>;
}

export const inTauri = "__TAURI_INTERNALS__" in window;

export async function openLkey(path: string): Promise<Song> {
  if (!inTauri) return openUnpacked(path);
  const r = await invoke<{ dir: string; manifest: Manifest; analysis: Analysis }>("open_lkey", { path });
  const media = async (rel: string) => {
    const buf = await invoke<ArrayBuffer>("read_media", { dir: r.dir, rel });
    const type = rel.endsWith(".mp4") ? "video/mp4" : "audio/mp4";
    return URL.createObjectURL(new Blob([buf], { type }));
  };
  return { ...r, url: (rel) => convertFileSrc(`${r.dir}/${rel}`), media };
}

/** Browser development: an already unzipped .lkey served by Vite (e.g. public/demo/raabe). */
async function openUnpacked(dir: string): Promise<Song> {
  const get = async (f: string) => (await fetch(`${dir}/${f}`)).json();
  const [manifest, analysis] = await Promise.all([get("manifest.json"), get("analysis.json")]);
  return { dir, manifest, analysis, url: (rel) => `${dir}/${rel}`, media: async (rel) => `${dir}/${rel}` };
}

export function chordAt(chords: Chord[], t: number): number {
  let lo = 0, hi = chords.length - 1;
  while (lo <= hi) {
    const m = (lo + hi) >> 1;
    if (t < chords[m].start_time) hi = m - 1;
    else if (t >= chords[m].end_time) lo = m + 1;
    else return m;
  }
  return -1;
}
