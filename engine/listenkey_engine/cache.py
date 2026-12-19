"""Resume cache: a re-run of the same song skips the stages that already finished.

Stored per song (hash of the decoded audio) in the user's cache folder:
    stems/*.wav          the Demucs separation (the slowest stage), reused by any engine version
    <version>/<step>.json  results of each later stage, reused only by the same engine version
Only the most recent songs are kept, so the folder does not grow forever.
"""
from __future__ import annotations

import hashlib
import json
import os
import shutil
import time
from pathlib import Path

from . import __version__

KEEP = 3  # songs kept in the cache


def root() -> Path:
    if os.environ.get("LISTENKEY_CACHE"):
        return Path(os.environ["LISTENKEY_CACHE"])
    base = os.environ.get("LOCALAPPDATA") or os.path.join(Path.home(), ".cache")
    return Path(base) / "Listenkey" / "motor-cache"


def audio_hash(wav: Path) -> str:
    h = hashlib.sha1()
    with open(wav, "rb") as f:
        for block in iter(lambda: f.read(1 << 20), b""):
            h.update(block)
    return h.hexdigest()[:16]


class SongCache:
    def __init__(self, wav: Path):
        self.dir = root() / audio_hash(wav)
        self.dir.mkdir(parents=True, exist_ok=True)
        os.utime(self.dir)  # mark as recently used
        self._prune()

    def _prune(self):
        songs = sorted((d for d in self.dir.parent.iterdir() if d.is_dir()),
                       key=lambda d: d.stat().st_mtime, reverse=True)
        for old in songs[KEEP:]:
            shutil.rmtree(old, ignore_errors=True)

    # --- separation ---------------------------------------------------------
    def stems(self) -> dict[str, Path] | None:
        d = self.dir / "stems"
        if not (d / "ok").exists():
            return None
        return {p.stem: p for p in d.glob("*.wav")}

    def save_stems(self, stems: dict[str, Path]) -> dict[str, Path]:
        d = self.dir / "stems"
        shutil.rmtree(d, ignore_errors=True)
        d.mkdir()
        for name, p in stems.items():
            shutil.copy2(p, d / f"{name}.wav")
        (d / "ok").write_text(time.strftime("%Y-%m-%d %H:%M"))
        return {name: d / f"{name}.wav" for name in stems}

    # --- later stages -------------------------------------------------------
    def step(self, name: str, compute):
        """Return the cached result of `name`, or compute and store it."""
        f = self.dir / __version__ / f"{name}.json"
        if f.exists():
            try:
                return json.loads(f.read_text(encoding="utf-8"))
            except ValueError:
                pass
        value = compute()
        f.parent.mkdir(exist_ok=True)
        tmp = f.with_suffix(".tmp")
        tmp.write_text(json.dumps(value), encoding="utf-8")
        tmp.replace(f)
        return value

    def has(self, name: str) -> bool:
        return (self.dir / __version__ / f"{name}.json").exists()
