"""Chord refinement: combine the audio chord model with the transcribed notes.

The audio model (lv-chordia) is very reliable on root and triad, but often
drops or invents sevenths. The transcribed notes tell us which extensions are
actually sustained, so we re-decide the chord quality inside each segment
while keeping the audio model's root and segment boundaries.
"""
from __future__ import annotations

NOTE_NAMES = ["C", "C#", "D", "Eb", "E", "F", "F#", "G", "Ab", "A", "Bb", "B"]
_PC = {"C": 0, "B#": 0, "C#": 1, "Db": 1, "D": 2, "D#": 3, "Eb": 3, "E": 4, "Fb": 4,
       "F": 5, "E#": 5, "F#": 6, "Gb": 6, "G": 7, "G#": 8, "Ab": 8, "A": 9, "A#": 10,
       "Bb": 10, "B": 11, "Cb": 11}

# quality -> intervals, grouped by triad family so refinement never flips major/minor
FAMILIES = {
    "maj": {"maj": [0, 4, 7], "maj7": [0, 4, 7, 11], "7": [0, 4, 7, 10], "maj6": [0, 4, 7, 9]},
    "min": {"min": [0, 3, 7], "min7": [0, 3, 7, 10], "minmaj7": [0, 3, 7, 11], "min6": [0, 3, 7, 9]},
    "dim": {"dim": [0, 3, 6], "hdim7": [0, 3, 6, 10], "dim7": [0, 3, 6, 9]},
}
FAMILY_OF = {q: fam for fam, qs in FAMILIES.items() for q in qs}

# share of the segment's weighted note energy a 4th tone needs to count as part of the chord
EXTENSION_THRESHOLD = 0.08


def parse_label(label: str):
    """'C:maj7' -> (0, 'maj7'); 'N' -> (None, None). Inversions ('/3') are dropped."""
    if label in ("N", "X") or ":" not in label and label not in _PC:
        return None, None
    root, _, qual = label.partition(":")
    qual = (qual or "maj").split("/")[0].split("(")[0]
    return _PC.get(root), qual


def pitch_class_profile(notes, start, end):
    """Weighted pitch-class energy of notes sounding in [start, end).

    Bass notes and notes held across the segment weigh more than short
    melody notes, which are more likely to be passing tones.
    """
    prof = [0.0] * 12
    seg = max(end - start, 1e-6)
    for n in notes:
        ov = min(n["end"], end) - max(n["start"], start)
        if ov <= 0:
            continue
        # transcribed piano notes are often cut short (pedal, band masking), so a note
        # struck inside the segment counts for at least a quarter of it
        if start <= n["start"] < end and n["pitch"] < 67:  # accompaniment register
            ov = max(ov, 0.25 * seg)
        w = ov / seg
        if n["pitch"] < 60:
            w *= 2.0
        if n["end"] - n["start"] >= 0.5 * seg:
            w *= 1.5
        prof[n["pitch"] % 12] += w * (0.5 + n["velocity"] / 254)
    return prof


def refine(audio_chords, notes, bass_notes=None):
    """Return chords with qualities re-decided from the notes.

    `notes` decide the chord quality; `bass_notes` (e.g. from a separated bass
    stem) only help find the bass for naming inversions.
    """
    out = []
    for c in audio_chords:
        root, qual = parse_label(c["chord"])
        fam = FAMILY_OF.get(qual)
        if root is None or fam is None:
            out.append(dict(c))
            continue
        prof = pitch_class_profile(notes, c["start_time"], c["end_time"])
        total = sum(prof) or 1.0
        rel = [prof[(root + i) % 12] / total for i in range(12)]
        # minor vs diminished differ only by the fifth: let the notes decide
        if fam in ("min", "dim") and max(rel[6], rel[7]) >= EXTENSION_THRESHOLD:
            fam = "dim" if rel[6] > 1.5 * rel[7] else "min"
        triad = FAMILIES[fam][fam]
        best, best_share = fam, 0.0
        for q, ivs in FAMILIES[fam].items():
            extra = [i for i in ivs if i not in triad]
            if not extra:
                continue
            share = rel[extra[0]]
            # the audio model already heard this extension: needs less note evidence
            need = EXTENSION_THRESHOLD / 3 if q == qual else EXTENSION_THRESHOLD
            if q in ("maj6", "min6"):
                # sixths are easily faked by melody passing tones: need clear evidence
                share /= 1.5
            if share >= need and share > best_share:
                best, best_share = q, share
        label = f"{c['chord'].split(':')[0]}:{best}"
        bass = bass_pitch_class((bass_notes or []) + notes, c["start_time"], c["end_time"])
        if bass is not None and bass != root:
            label = reroot_same_notes(root, FAMILIES[fam][best], bass) or label
        out.append({**c, "chord": label, "audio_chord": c["chord"]})
    return merge_repeats(out)


def bass_pitch_class(notes, start, end):
    """Pitch class of the lowest note held for a meaningful part of the segment."""
    seg = max(end - start, 1e-6)
    held = [n for n in notes
            if min(n["end"], end) - max(n["start"], start) >= 0.25 * seg]
    return min(held, key=lambda n: n["pitch"])["pitch"] % 12 if held else None


def reroot_same_notes(root, intervals, bass):
    """Same pitch set, different name (C6 == Am7): prefer the spelling rooted on the bass."""
    pcs = {(root + i) % 12 for i in intervals}
    for qs in FAMILIES.values():
        for q, ivs in qs.items():
            if q in ("maj6", "min6"):
                continue
            if {(bass + i) % 12 for i in ivs} == pcs:
                return f"{NOTE_NAMES[bass]}:{q}"
    return None


def merge_repeats(chords):
    merged = []
    for c in chords:
        if merged and merged[-1]["chord"] == c["chord"]:
            merged[-1]["end_time"] = c["end_time"]
        else:
            merged.append(dict(c))
    return merged


def display_name(label: str) -> str:
    """'A:min7' -> 'Am7' for the UI."""
    root, qual = parse_label(label)
    if root is None:
        return "N.C."
    name = label.split(":")[0]
    suffix = {"maj": "", "min": "m", "7": "7", "maj7": "maj7", "min7": "m7", "maj6": "6",
              "min6": "m6", "minmaj7": "m(maj7)", "dim": "dim", "hdim7": "m7(b5)",
              "dim7": "dim7", "sus4": "sus4", "sus2": "sus2", "aug": "aug"}.get(qual, qual)
    return name + suffix
