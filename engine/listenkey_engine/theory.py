"""Key estimation from transcribed notes (Krumhansl-Schmuckler)."""
from .chords import NOTE_NAMES

_MAJOR = [6.35, 2.23, 3.48, 2.33, 4.38, 4.09, 2.52, 5.19, 2.39, 3.66, 2.29, 2.88]
_MINOR = [6.33, 2.68, 3.52, 5.38, 2.60, 3.53, 2.54, 4.75, 3.98, 2.69, 3.34, 3.17]


def _corr(a, b):
    ma, mb = sum(a) / 12, sum(b) / 12
    num = sum((x - ma) * (y - mb) for x, y in zip(a, b))
    da = sum((x - ma) ** 2 for x in a) ** 0.5
    db = sum((y - mb) ** 2 for y in b) ** 0.5
    return num / (da * db) if da and db else 0.0


def estimate_key(notes):
    prof = [0.0] * 12
    for n in notes:
        prof[n["pitch"] % 12] += n["end"] - n["start"]
    best = max(((_corr(prof, _MAJOR[-t:] + _MAJOR[:-t]), t, "major") for t in range(12)),
               key=lambda x: x[0])
    best_min = max(((_corr(prof, _MINOR[-t:] + _MINOR[:-t]), t, "minor") for t in range(12)),
                   key=lambda x: x[0])
    score, tonic, mode = max(best, best_min, key=lambda x: x[0])
    return {"tonic": NOTE_NAMES[tonic], "mode": mode, "confidence": round(score, 3)}
