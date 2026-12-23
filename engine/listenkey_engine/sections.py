"""Metais (brass and woodwinds) and cordas (bowed strings) tracks.

Demucs has no brass or strings stem, so these two do not come from a separated track:
1. YourMT3+ (multi.py) listens to the whole song and writes notes labelled by instrument;
2. a separator made only for bowed strings (roformer.py) confirms the string notes. In a
   real band the first model often takes a horn section for strings, and the second one
   rarely does. It is slow, so it only hears excerpts where string notes were found;
3. string notes that were not confirmed go to metais when horns are playing around them.
"""
from __future__ import annotations

import numpy as np
import librosa

FAMILIES = {
    "metais": range(56, 80),  # brass, reeds (sax, clarinet) and pipes (flute)
    "cordas": [*range(40, 45), *range(48, 52)],
}
MAX_CHECKS = 12       # 8 s excerpts given to the strings separator, spread over the song
CLEAR = 5             # when the first excerpts all agree, the others are not needed
MIN_SHARE = 0.2       # amplitude the separated strings must keep at the note's pitch
NEAR = 1.0            # seconds around an unconfirmed note where horns are looked for
MIN_NEAR = 3          # horn notes needed there

SR, HOP, LOW, BINS = 22050, 512, 24, 84  # note energy: one bin per semitone from C1


def family(program: int) -> str | None:
    return next((f for f, programs in FAMILIES.items() if program in programs), None)


def _energy(y):
    return np.abs(librosa.cqt(y, sr=SR, hop_length=HOP, n_bins=BINS,
                              fmin=librosa.midi_to_hz(LOW)))


def _level(energy, note, offset=0.0) -> float:
    """RMS level of a note's pitch while it sounds."""
    k = note["pitch"] - LOW
    if not 0 <= k < BINS:
        return 0.0
    a = max(0, int((note["start"] - offset) * SR / HOP))
    b = max(a + 2, int((note["end"] - offset) * SR / HOP))
    piece = energy[k, a:b]
    return float(np.sqrt((piece ** 2).mean())) if piece.size else 0.0


def _spread(items: list, count: int) -> list:
    return [items[i] for i in np.linspace(0, len(items) - 1, count).round().astype(int)]


def confirm_strings(wav, strings: list[dict], progress=None) -> list[bool]:
    """For each candidate note, whether bowed strings are really sounding at its pitch."""
    import soundfile as sf
    from .roformer import CHUNK, SR as FULL_SR, load_model, strings_in
    seconds = CHUNK / FULL_SR
    excerpt = [int(n["start"] // seconds) for n in strings]
    places = sorted(set(excerpt))
    if len(places) > MAX_CHECKS:
        places = _spread(places, MAX_CHECKS)
    first = _spread(places, CLEAR) if len(places) > CLEAR else places
    places = first + [p for p in places if p not in first]
    verdict, rate = [None] * len(strings), {}
    model = load_model()
    for done, place in enumerate(places):
        audio, _ = sf.read(str(wav), start=place * CHUNK, frames=CHUNK, dtype="float32",
                           always_2d=True)
        audio = np.repeat(audio, 2, 1) if audio.shape[1] == 1 else audio[:, :2]
        heard, mix = (_energy(librosa.resample(a.mean(1), orig_sr=FULL_SR, target_sr=SR))
                      for a in (strings_in(audio, model), audio))
        here = [i for i, e in enumerate(excerpt) if e == place]
        for i in here:
            total = _level(mix, strings[i], place * seconds)
            verdict[i] = _level(heard, strings[i], place * seconds) > MIN_SHARE * total > 0
        rate[place] = sum(verdict[i] for i in here) / len(here)
        if progress:
            progress((done + 1) / len(places))
        if done + 1 == CLEAR and (min(rate.values()) >= 0.8 or max(rate.values()) <= 0.2):
            break
    # excerpts that were not heard follow the nearest one that was
    for i, v in enumerate(verdict):
        if v is None:
            verdict[i] = rate[min(rate, key=lambda p: abs(p - excerpt[i]))] >= 0.5
    return verdict


def give_to_horns(rejected: list[dict], horns: list[dict]) -> list[dict]:
    """Horns plus the rejected string notes that sound among them and are not repeated."""
    starts = np.array([n["start"] for n in horns])
    extra = []
    for n in rejected:
        near = [horns[i] for i in np.flatnonzero(np.abs(starts - n["start"]) <= NEAR)]
        repeated = any(h["pitch"] == n["pitch"] and abs(h["start"] - n["start"]) <= 0.1
                       for h in near)
        if len(near) >= MIN_NEAR and not repeated:
            extra.append(n)
    return sorted(horns + extra, key=lambda n: (n["start"], n["pitch"]))


def _no_overlap(notes: list[dict]) -> list[dict]:
    """A note ends when the same key is played again (the two readings can disagree)."""
    last = {}
    out = []
    for n in sorted(notes, key=lambda n: (n["start"], n["pitch"])):
        n = dict(n)
        before = last.get(n["pitch"])
        if before and before["end"] > n["start"]:
            before["end"] = n["start"]
        last[n["pitch"]] = n
        out.append(n)
    return [n for n in out if n["end"] - n["start"] >= 0.02]


def finish(notes: list[dict], energy) -> list[dict]:
    """Final notes. The model gives no dynamics: use each note's level, compared with the others."""
    notes = _no_overlap(notes)
    levels = np.array([_level(energy, n) for n in notes])
    if not len(levels):
        return []
    db = 20 * np.log10(levels + 1e-6)
    low, high = np.percentile(db, [5, 95])
    scaled = np.clip((db - low) / max(high - low, 1e-6), 0, 1)
    return [dict(start=n["start"], end=n["end"], pitch=n["pitch"], velocity=int(50 + 60 * s))
            for n, s in zip(notes, scaled)]


def brass_and_strings(wav, progress=None) -> dict[str, list[dict]]:
    """Notes of both families in a band recording."""
    from .multi import transcribe_multi
    progress = progress or (lambda f: None)
    notes = transcribe_multi(wav, label=family, progress=lambda f: progress(0.6 * f))
    horns, strings = ([n for n in notes if family(n["program"]) == f]
                      for f in ("metais", "cordas"))
    if strings:
        ok = confirm_strings(wav, strings, progress=lambda f: progress(0.6 + 0.4 * f))
        rejected = [n for n, v in zip(strings, ok) if not v]
        strings = [n for n, v in zip(strings, ok) if v]
        horns = give_to_horns(rejected, horns)
    energy = _energy(librosa.load(str(wav), sr=SR, mono=True)[0])
    return {"metais": finish(horns, energy), "cordas": finish(strings, energy)}


def solo_section(wav, progress=None) -> list[dict]:
    """Every pitched note of a recording that has only brass or only strings."""
    from .multi import transcribe_multi
    notes = transcribe_multi(wav, label=lambda program: 0, progress=progress)
    return finish(notes, _energy(librosa.load(str(wav), sr=SR, mono=True)[0]))
