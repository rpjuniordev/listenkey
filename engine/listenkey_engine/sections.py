"""Metais (brass/horns) and cordas (bowed strings) tracks — experimental.

Demucs has no brass or strings stem: both end up in "other". So we:
1. transcribe the "other" stem with Basic Pitch (general polyphonic model);
2. run an AudioSet instrument classifier (AST) on short windows of that stem
   to know *when* brass or strings are playing;
3. give each note to metais or cordas by the classifier's verdict at its onset.
Notes from moments where neither family is clearly present stay out.
"""
from __future__ import annotations

import numpy as np
import librosa

AST_MODEL = "MIT/ast-finetuned-audioset-10-10-0.4593"
# AudioSet labels per family. Sax/clarinet/flute go with "metais" (the horn section
# in popular music); bowed strings go with "cordas".
FAMILIES = {
    "metais": ["Brass instrument", "French horn", "Trumpet", "Trombone",
               "Wind instrument, woodwind instrument", "Saxophone", "Clarinet", "Flute"],
    "cordas": ["Bowed string instrument", "String section", "Violin, fiddle", "Cello"],
}
WINDOW = 2.0   # seconds analysed per verdict
HOP = 1.0
MIN_PROB = 0.12  # sigmoid probability for a family to count as present


def family_timeline(path, progress=None):
    """Per-window probabilities for each family: (times, {family: probs})."""
    import torch
    from transformers import ASTFeatureExtractor, ASTForAudioClassification

    fe = ASTFeatureExtractor.from_pretrained(AST_MODEL)
    model = ASTForAudioClassification.from_pretrained(AST_MODEL).eval()
    idx = {fam: [model.config.label2id[l] for l in labels]
           for fam, labels in FAMILIES.items()}
    y, sr = librosa.load(str(path), sr=16000, mono=True)
    starts = np.arange(0, max(len(y) / sr - WINDOW, 0) + 1e-6, HOP)
    probs = {fam: [] for fam in FAMILIES}
    batch = 8
    for b in range(0, len(starts), batch):
        clips = [y[int(s * sr):int((s + WINDOW) * sr)] for s in starts[b:b + batch]]
        feats = fe(clips, sampling_rate=sr, return_tensors="pt")
        with torch.no_grad():
            p = torch.sigmoid(model(**feats).logits).numpy()
        for fam, ids in idx.items():
            probs[fam].extend(p[:, ids].max(axis=1).tolist())
        if progress:
            progress(min(1.0, (b + batch) / max(1, len(starts))))
    return starts + WINDOW / 2, {f: np.array(v) for f, v in probs.items()}


def split_sections(other_notes, times, probs):
    """Assign notes from the 'other' stem to metais / cordas."""
    out = {fam: [] for fam in FAMILIES}
    if len(times) == 0:
        return out
    for n in other_notes:
        i = int(np.argmin(np.abs(times - n["start"])))
        fam, p = max(((f, probs[f][i]) for f in FAMILIES), key=lambda x: x[1])
        if p >= MIN_PROB:
            out[fam].append(n)
    return out
