// Standard MIDI file (type 1) writer for the export menu: the whole song or one instrument.
import type { Analysis } from "./lkey";

const PPQ = 480;
const PROGRAMS: Record<string, number> = { piano: 0, guitarra: 26, baixo: 33, metais: 61, cordas: 48 };

interface Ev { tick: number; bytes: number[] }

function vlq(n: number) {
  const out = [n & 0x7f];
  while ((n >>= 7)) out.unshift((n & 0x7f) | 0x80);
  return out;
}

function chunk(type: string, data: number[]) {
  const len = data.length;
  return [...type].map((c) => c.charCodeAt(0))
    .concat([(len >>> 24) & 255, (len >>> 16) & 255, (len >>> 8) & 255, len & 255], data);
}

function trackChunk(events: Ev[]) {
  // note-offs before note-ons at the same tick, so repeated notes are not cut
  events.sort((a, b) => a.tick - b.tick || (a.bytes[0] & 0xf0) - (b.bytes[0] & 0xf0));
  const data: number[] = [];
  let last = 0;
  for (const e of events) { data.push(...vlq(e.tick - last), ...e.bytes); last = e.tick; }
  data.push(0, 0xff, 0x2f, 0);
  return chunk("MTrk", data);
}

const text = (type: number, s: string) => {
  const b = [...new TextEncoder().encode(s)];
  return [0xff, type, ...vlq(b.length), ...b];
};

/** Instruments that have something to export, in the app's order. */
export function exportableTracks(a: Analysis): string[] {
  return Object.entries(a.tracks ?? {}).filter(([, t]) =>
    (t.kind === "drums" ? t.hits?.length : t.notes?.length)).map(([id]) => id);
}

/** MIDI bytes for the given instruments, with the song's tempo so the DAW grid follows it. */
export function buildMidi(a: Analysis, ids: string[], title: string): Uint8Array {
  const bpm = a.bpm > 0 ? a.bpm : 120;
  const tick = (sec: number) => Math.max(0, Math.round((sec * bpm / 60) * PPQ));
  const usPerQn = Math.round(60_000_000 / bpm);
  const conductor = trackChunk([
    { tick: 0, bytes: text(0x03, title) },
    { tick: 0, bytes: [0xff, 0x51, 3, (usPerQn >> 16) & 255, (usPerQn >> 8) & 255, usPerQn & 255] },
    { tick: 0, bytes: [0xff, 0x58, 4, 4, 2, 24, 8] },
  ]);
  const tracks: number[][] = [];
  let ch = 0;
  for (const id of ids) {
    const t = a.tracks[id];
    if (!t) continue;
    const drums = t.kind === "drums";
    const c = drums ? 9 : ch;
    if (!drums && ++ch === 9) ch++; // channel 10 is reserved for GM drums
    const ev: Ev[] = [{ tick: 0, bytes: text(0x03, id) }];
    if (!drums) ev.push({ tick: 0, bytes: [0xc0 | c, PROGRAMS[id] ?? 0] });
    const notes = drums
      ? (t.hits ?? []).map((h) => ({ start: h.time, end: h.time + 0.1, pitch: h.note, velocity: h.velocity }))
      : t.notes ?? [];
    for (const n of notes) {
      const on = tick(n.start), off = Math.max(on + 1, tick(n.end));
      const v = Math.min(127, Math.max(1, n.velocity | 0));
      ev.push({ tick: on, bytes: [0x90 | c, n.pitch & 127, v] }, { tick: off, bytes: [0x80 | c, n.pitch & 127, 0] });
    }
    tracks.push(trackChunk(ev));
  }
  const n = tracks.length + 1;
  const header = chunk("MThd", [0, 1, n >> 8, n & 255, PPQ >> 8, PPQ & 255]);
  return new Uint8Array(header.concat(conductor, ...tracks));
}
