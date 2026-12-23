"""Notes with their instrument, straight from a mix: YourMT3+ running on onnxruntime.

YourMT3+ (Chang et al., MLSP 2024, Apache-2.0) hears a band and writes each note already
labelled with its instrument family. We use an ONNX export of it, which needs only packages
the engine already has: https://huggingface.co/ONLY4DarkKnight/YourMT3-plus-onnx (Apache-2.0).

The model reads 2.05 s segments. For each one it writes 13 short event sequences (one per
instrument group): first the notes that come sounding from the previous segment, then
note-on/note-off events with their times.
"""
from __future__ import annotations

import json
from pathlib import Path

import numpy as np

REPO = "ONLY4DarkKnight/YourMT3-plus-onnx"
REVISION = "7f0d7c26a90ce1bcff74d3938f84db570a74abab"
FILES = ("encoder.onnx", "decoder_step.onnx", "vocab.json")

SR, SEGMENT = 16000, 32767
N_FFT, HOP = 2048, 300
CHANNELS, LAYERS, HEADS, DIM = 13, 8, 6, 64
MAX_TOKENS, EOS = 256, 1


def model_files() -> list[Path]:
    from huggingface_hub import hf_hub_download
    return [Path(hf_hub_download(REPO, f, revision=REVISION)) for f in FILES]


def spectrogram(segments: np.ndarray) -> np.ndarray:
    """Log spectrogram, in double precision: tiny differences change the model's routing."""
    x = np.pad(segments.astype(np.float64), ((0, 0), (N_FFT // 2, N_FFT // 2)), mode="reflect")
    frames = 1 + (x.shape[1] - N_FFT) // HOP
    index = np.arange(frames)[:, None] * HOP + np.arange(N_FFT)
    window = 0.5 - 0.5 * np.cos(2 * np.pi * np.arange(N_FFT) / N_FFT)
    log = np.log(np.abs(np.fft.rfft(x[:, index] * window, axis=-1))[:, :, 1:] + 1e-5)
    top, low = log.max((1, 2), keepdims=True), log.min((1, 2), keepdims=True)
    return ((log - low) / (top - low + 0.008)).astype(np.float32)


def _decode(step, ck, cv) -> list[list[int]]:
    """Greedy decoding of every row (segment x instrument group) at once."""
    rows = np.arange(len(ck[0]))
    out = [[] for _ in rows]
    size = 64  # the cache grows when a sequence is longer
    pk = [np.zeros((len(rows), HEADS, DIM, size), np.float32) for _ in range(LAYERS)]
    pv = [np.zeros((len(rows), HEADS, size, DIM), np.float32) for _ in range(LAYERS)]
    ids = np.zeros(len(rows), np.int64)
    for pos in range(MAX_TOKENS):
        if pos == size:
            pk = [np.concatenate([p, np.zeros_like(p)], 3) for p in pk]
            pv = [np.concatenate([p, np.zeros_like(p)], 2) for p in pv]
            size *= 2
        feeds = {"ids": ids, "pos": np.array([pos], np.int64)}
        for i in range(LAYERS):
            feeds.update({f"pk_{i}": pk[i], f"pv_{i}": pv[i], f"ck_{i}": ck[i], f"cv_{i}": cv[i]})
        res = step.run(None, feeds)
        ids = res[0].astype(np.int64)
        for i in range(LAYERS):
            pk[i][:, :, :, pos] = res[2 + i]
            pv[i][:, :, pos, :] = res[2 + LAYERS + i]
        for row, token in zip(rows, ids):
            out[row].append(int(token))
        keep = (ids != EOS) if pos else np.ones(len(ids), bool)
        if not keep.any():
            break
        if not keep.all():  # finished rows leave the batch
            rows, ids = rows[keep], ids[keep]
            ck, cv, pk, pv = ([a[keep] for a in group] for group in (ck, cv, pk, pv))
    return out


def _notes(segments: list[list[list[int]]], events: list) -> list[dict]:
    """Event sequences -> notes with a General MIDI program. Drums are ignored."""
    notes = []
    length = SEGMENT / SR
    for channel in range(CHANNELS):
        sounding = {}  # (program, pitch) -> start

        def close(key, end):
            start = sounding.pop(key)
            if end - start >= 0.02:
                notes.append({"start": round(start, 4), "end": round(end, 4),
                              "program": key[0], "pitch": key[1]})

        for number, rows in enumerate(segments):
            base = number * length
            kinds = [events[t] for t in rows[channel]]
            split = next((i for i, (kind, _) in enumerate(kinds) if kind == "tie"), None)
            program, held = None, set()
            for kind, value in kinds[:split or 0]:
                if kind == "program":
                    program = value
                elif kind == "pitch" and program is not None:
                    held.add((program, value))
            for key in [k for k in sounding if k not in held]:
                close(key, base)
            program, velocity, now = None, 1, base
            for kind, value in kinds[0 if split is None else split + 1:]:
                if kind == "EOS":
                    break
                if kind == "shift":
                    now = base + value / 100
                elif kind == "program":
                    program = value
                elif kind == "velocity":
                    velocity = value
                elif kind == "pitch" and program is not None:
                    key = (program, value)
                    if key in sounding:
                        close(key, now)
                    if velocity:
                        sounding[key] = now
        for key in list(sounding):
            close(key, len(segments) * length)
    return sorted(notes, key=lambda n: (n["start"], n["pitch"]))


def _merge(passes: list[list[dict]], label) -> list[dict]:
    """Union of the passes: the same note (label, pitch, onset within 60 ms) counts once."""
    notes, last = [], {}
    for n in sorted((n for p in passes for n in p), key=lambda n: n["start"]):
        key = (label(n["program"]), n["pitch"])
        seen = last.get(key)
        if seen and n["start"] - seen["start"] <= 0.06:
            seen["end"] = max(seen["end"], n["end"])
        else:
            last[key] = dict(n)
            notes.append(last[key])
    return sorted(notes, key=lambda n: (n["start"], n["pitch"]))


def transcribe_multi(wav: Path, label=lambda program: program, progress=None,
                     batch: int = 4) -> list[dict]:
    """All pitched notes of a recording: start, end, pitch and program (General MIDI).

    The song is read twice, the second time with the segments moved by half their length:
    notes missed near the edge of a segment in one reading are caught in the other.
    `label` groups the programs when joining the two readings.
    """
    import librosa
    import onnxruntime as ort
    encoder, decoder, vocab = model_files()
    events = json.loads(vocab.read_text(encoding="utf-8"))["events"]
    cpu = ["CPUExecutionProvider"]
    enc = ort.InferenceSession(str(encoder), providers=cpu)
    step = ort.InferenceSession(str(decoder), providers=cpu)
    y, _ = librosa.load(str(wav), sr=SR, mono=True)
    passes = []
    for number, shift in enumerate((0, SEGMENT // 2)):
        moved = np.pad(y, (shift, 0))
        count = max(1, int(np.ceil(len(moved) / SEGMENT)))
        pieces = np.pad(moved, (0, count * SEGMENT - len(moved))).reshape(count, SEGMENT)
        segments = []
        for i in range(0, count, batch):
            kv = enc.run(None, {"spec": spectrogram(pieces[i:i + batch])})
            rows = _decode(step, kv[:LAYERS], kv[LAYERS:])
            segments += [rows[j:j + CHANNELS] for j in range(0, len(rows), CHANNELS)]
            if progress:
                progress((number + min(1.0, (i + batch) / count)) / 2)
        passes.append([{**n, "start": round(max(0.0, n["start"] - shift / SR), 4),
                        "end": round(n["end"] - shift / SR, 4)}
                       for n in _notes(segments, events) if n["end"] > shift / SR])
    return _merge(passes, label)
