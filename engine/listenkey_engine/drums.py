"""Drum transcription from a separated drum stem.

Works on the clean drum stem from Demucs: each drum family lives mostly in its
own frequency band, so we detect onsets per band and keep the ones that stand
out. Output hits use General MIDI drum notes so they also play back as MIDI.
"""
from __future__ import annotations

import numpy as np
import librosa

# name, GM note, band (Hz)
DRUMS = [
    ("bumbo", 36, (30, 120)),        # kick
    ("caixa", 38, (180, 1200)),      # snare
    ("chimbal", 42, (7000, 16000)),  # hi-hat
]
CRASH = ("prato", 49)

SR = 44100
HOP = 256


def _band_onsets(S, freqs, lo, hi, delta):
    band = S[(freqs >= lo) & (freqs < hi)]
    flux = np.maximum(0, np.diff(np.log1p(band * 50), axis=1, prepend=band[:, :1])).sum(axis=0)
    flux = flux / (flux.max() or 1)
    peaks = librosa.util.peak_pick(flux, pre_max=3, post_max=3, pre_avg=10, post_avg=10,
                                   delta=delta, wait=int(0.05 * SR / HOP))
    return peaks, flux


def _two_means(x, iters=20):
    """1-D 2-means: split values into low/high groups, return the threshold."""
    lo, hi = np.percentile(x, 20), np.percentile(x, 80)
    for _ in range(iters):
        t = (lo + hi) / 2
        a, b = x[x < t], x[x >= t]
        if len(a) == 0 or len(b) == 0:
            break
        lo, hi = a.mean(), b.mean()
    return (lo + hi) / 2


def transcribe_drums(path, delta=0.15, min_strength=0.35):
    y, _ = librosa.load(str(path), sr=SR, mono=True)
    S = np.abs(librosa.stft(y, n_fft=2048, hop_length=HOP))
    freqs = librosa.fft_frequencies(sr=SR, n_fft=2048)
    hits = []

    def band(lo, hi):
        return S[(freqs >= lo) & (freqs < hi)].sum(axis=0) + 1e-9

    # kick vs snare: both leak into each other's band, so find all low/mid onsets
    # and split them by spectral balance (kick = mostly lows, snare = bright noise)
    k_peaks, k_flux = _band_onsets(S, freqs, 30, 120, delta)
    s_peaks, s_flux = _band_onsets(S, freqs, 180, 1200, delta)
    cands = sorted(set(int(p) for p in k_peaks if k_flux[p] >= min_strength) |
                   set(int(p) for p in s_peaks if s_flux[p] >= min_strength))
    merged = []
    for p in cands:  # merge onsets closer than 30 ms
        if merged and p - merged[-1] < int(0.03 * SR / HOP):
            continue
        merged.append(p)
    if merged:
        low, bright = band(30, 120), band(1500, 6000)
        ratio = np.array([np.log(low[p:p + 4].max() / bright[p:p + 4].max()) for p in merged])
        thr = _two_means(ratio) if len(merged) > 4 else 0.0
        for p, r in zip(merged, ratio):
            drum, gm, fl = ("bumbo", 36, k_flux[p]) if r >= thr else ("caixa", 38, s_flux[p])
            hits.append({"time": round(float(p * HOP / SR), 3), "drum": drum, "note": gm,
                         "velocity": int(40 + 87 * min(1.0, fl))})

    h_peaks, h_flux = _band_onsets(S, freqs, 7000, 16000, delta)
    high = band(7000, 16000)
    for p in h_peaks:
        if h_flux[p] < min_strength / 2:
            continue
        drum, gm = "chimbal", 42
        after = high[p:p + int(0.35 * SR / HOP)]
        if len(after) > 5 and after[-1] > 0.45 * after.max():
            drum, gm = CRASH  # long decay: crash/ride rather than closed hi-hat
        hits.append({"time": round(float(p * HOP / SR), 3), "drum": drum, "note": gm,
                     "velocity": int(40 + 87 * min(1.0, h_flux[p]))})
    hits.sort(key=lambda h: (h["time"], h["note"]))
    return hits
