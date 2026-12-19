// Small music-theory helpers for the UI: chord parts, keyboard voicing, scale degrees.

const PC: Record<string, number> = {
  C: 0, "C#": 1, Db: 1, D: 2, "D#": 3, Eb: 3, E: 4, F: 5, "F#": 6, Gb: 6,
  G: 7, "G#": 8, Ab: 8, A: 9, "A#": 10, Bb: 10, B: 11, Cb: 11,
};
const NAMES = ["C", "C#", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B"];

const QUALITY: Record<string, { label: string; ivs: number[]; minor: boolean }> = {
  maj: { label: "maior", ivs: [0, 4, 7], minor: false },
  min: { label: "menor", ivs: [0, 3, 7], minor: true },
  "7": { label: "7", ivs: [0, 4, 7, 10], minor: false },
  maj7: { label: "maj7", ivs: [0, 4, 7, 11], minor: false },
  min7: { label: "m7", ivs: [0, 3, 7, 10], minor: true },
  maj6: { label: "6", ivs: [0, 4, 7, 9], minor: false },
  min6: { label: "m6", ivs: [0, 3, 7, 9], minor: true },
  minmaj7: { label: "m(maj7)", ivs: [0, 3, 7, 11], minor: true },
  dim: { label: "dim", ivs: [0, 3, 6], minor: true },
  hdim7: { label: "m7(b5)", ivs: [0, 3, 6, 10], minor: true },
  dim7: { label: "dim7", ivs: [0, 3, 6, 9], minor: true },
  sus4: { label: "sus4", ivs: [0, 5, 7], minor: false },
  sus2: { label: "sus2", ivs: [0, 2, 7], minor: false },
  aug: { label: "aum", ivs: [0, 4, 8], minor: false },
  maj9: { label: "maj9", ivs: [0, 4, 7, 11, 14], minor: false },
  "9": { label: "9", ivs: [0, 4, 7, 10, 14], minor: false },
  min9: { label: "m9", ivs: [0, 3, 7, 10, 14], minor: true },
};

export interface ChordParts { root: string; rootPc: number; quality: string; bass: string; pcs: number[]; minor: boolean }

/** "A:min7" or "C:maj/3" -> parts; null for "N" (no chord). */
export function parseChord(label: string): ChordParts | null {
  if (!label || label === "N" || label === "X") return null;
  const [root, rest = "maj"] = label.split(":");
  const [qual, inv] = rest.split("/");
  const rootPc = PC[root];
  if (rootPc === undefined) return null;
  const q = QUALITY[qual.replace(/\(.*\)/, "")] ?? QUALITY.maj;
  let bassPc = rootPc;
  if (inv) {
    const step: Record<string, number> = { "3": q.minor ? 3 : 4, b3: 3, "5": 7, b7: 10, "7": 11 };
    bassPc = (rootPc + (step[inv] ?? 0)) % 12;
  }
  return {
    root, rootPc, quality: q.label, bass: NAMES[bassPc], minor: q.minor,
    pcs: q.ivs.map((i) => (rootPc + i) % 12),
  };
}

/** Close voicing around middle C for the keyboard diagram (MIDI notes). */
export function voicing(c: ChordParts): number[] {
  const base = 60 + ((c.rootPc + 12 - 0) % 12 > 6 ? c.rootPc - 12 : c.rootPc);
  return c.pcs.map((pc, i) => {
    let n = base + ((pc - c.rootPc + 12) % 12);
    if (i > 0 && n <= base) n += 12;
    return n;
  });
}

const ROMAN = ["I", "bII", "II", "bIII", "III", "IV", "#IV", "V", "bVI", "VI", "bVII", "VII"];

/** Scale degree of a chord in a key, e.g. Am in C major -> "vi". */
export function degree(c: ChordParts, tonic: string, mode: string): string {
  const tonicPc = PC[tonic] ?? 0;
  let r = ROMAN[(c.rootPc - tonicPc + 12) % 12];
  if (mode === "minor") {
    // read minor keys from their own tonic: bIII, bVI, bVII are diatonic there
    r = r.replace("bIII", "III").replace("bVI", "VI").replace("bVII", "VII");
  }
  return c.minor ? r.toLowerCase() : r;
}
