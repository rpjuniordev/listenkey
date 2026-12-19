"""The .lkey package: everything the Listenkey Player needs to play an analysed song.

A .lkey file is a ZIP archive (so any platform can read it) with this layout:

    manifest.json        format id/version, title, duration, what is inside
    analysis.json        key, BPM, beats, chords and one track per instrument
    tracks.mid           the same tracks as standard MIDI (for DAWs)
    media/audio.m4a      the full mix (AAC)
    media/video.mp4      the video, if the source had one (H.264, max 720p, no audio)
    stems/<name>.m4a     each separated instrument, if analysed with --separate
    user.json            the user's saved sections/loops (editable later)

Media files are stored without re-compression (they are already compressed),
JSON and MIDI are deflated. Readers must ignore files and JSON keys they do not
know, so new instruments (metais, cordas...) can be added without breaking old
Players.

Usage:
    python -m listenkey_engine.lkey pack <analysis-dir> <out.lkey> [--title T] [--artist A]
    python -m listenkey_engine.lkey info <file.lkey>
"""
from __future__ import annotations

import argparse
import datetime as dt
import json
import subprocess
import sys
import tempfile
import zipfile
from pathlib import Path

FORMAT = "listenkey"
FORMAT_VERSION = 1

# known instrument tracks and how the app shows them; unknown ones fall back to "notes"
TRACK_VIEWS = {
    "piano": "piano_roll",
    "guitarra": "fretboard",
    "baixo": "fretboard",
    "bateria": "drum_grid",
    "metais": "piano_roll",
    "cordas": "piano_roll",
}


def pack(analysis_dir: Path, out_path: Path, title: str | None = None,
         artist: str | None = None) -> dict:
    analysis_dir = Path(analysis_dir)
    analysis = json.loads((analysis_dir / "analysis.json").read_text())
    tracks = {name: t for name, t in analysis.get("tracks", {}).items()
              if t.get("notes") or t.get("hits")}
    if not tracks:  # analyses made without --separate only have the piano notes
        tracks = {"piano": {"kind": "notes", "notes": analysis["notes"]}}
    analysis["tracks"] = tracks
    for k in ("notes", "bass", "source"):  # duplicated / local-only fields
        analysis.pop(k, None)

    with tempfile.TemporaryDirectory() as tmp:
        audio = Path(tmp) / "audio.m4a"
        subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-i",
                        str(analysis_dir / "audio.wav"), "-c:a", "aac", "-b:a", "192k", "-movflags", "+faststart",
                        str(audio)], check=True)
        video = analysis_dir / "video.mp4"
        stems = sorted((analysis_dir / "stems").glob("*.m4a")) \
            if (analysis_dir / "stems").is_dir() else []

        manifest = {
            "format": FORMAT,
            "format_version": FORMAT_VERSION,
            "title": title or Path(analysis.get("source", "") or out_path.stem).stem,
            "artist": artist,
            "created_at": dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds"),
            "engine_version": analysis.get("engine_version"),
            "duration": analysis["duration"],
            "media": {
                "audio": "media/audio.m4a",
                "video": "media/video.mp4" if video.exists() else None,
            },
            "stems": {p.stem: f"stems/{p.name}" for p in stems},
            "tracks": [{"id": name, "view": TRACK_VIEWS.get(name, "piano_roll"),
                        "kind": t["kind"]} for name, t in tracks.items()],
            "default_track": "piano" if "piano" in tracks else next(iter(tracks)),
        }

        out_path.parent.mkdir(parents=True, exist_ok=True)
        with zipfile.ZipFile(out_path, "w") as z:
            # manifest first, so a reader can check the format cheaply
            z.writestr("manifest.json", json.dumps(manifest, indent=1, ensure_ascii=False),
                       zipfile.ZIP_DEFLATED)
            z.writestr("analysis.json", json.dumps(analysis, ensure_ascii=False,
                                                   separators=(",", ":")), zipfile.ZIP_DEFLATED)
            if (analysis_dir / "tracks.mid").exists():
                z.write(analysis_dir / "tracks.mid", "tracks.mid", zipfile.ZIP_DEFLATED)
            z.writestr("user.json", json.dumps({"sections": []}), zipfile.ZIP_DEFLATED)
            z.write(audio, "media/audio.m4a", zipfile.ZIP_STORED)
            if video.exists():
                z.write(video, "media/video.mp4", zipfile.ZIP_STORED)
            for p in stems:
                z.write(p, f"stems/{p.name}", zipfile.ZIP_STORED)
    return manifest


def read(path: Path) -> tuple[dict, dict]:
    """Open a .lkey and return (manifest, analysis). Raises ValueError if it is not one."""
    with zipfile.ZipFile(path) as z:
        try:
            manifest = json.loads(z.read("manifest.json"))
        except KeyError:
            raise ValueError("não é um arquivo .lkey (sem manifest.json)") from None
        if manifest.get("format") != FORMAT:
            raise ValueError("não é um arquivo .lkey")
        if manifest.get("format_version", 0) > FORMAT_VERSION:
            raise ValueError("arquivo .lkey de uma versão mais nova do Listenkey")
        analysis = json.loads(z.read("analysis.json"))
    return manifest, analysis


def main():
    ap = argparse.ArgumentParser(description=__doc__,
                                 formatter_class=argparse.RawDescriptionHelpFormatter)
    sub = ap.add_subparsers(dest="cmd", required=True)
    p = sub.add_parser("pack", help="criar um .lkey a partir de uma pasta de análise")
    p.add_argument("analysis_dir", type=Path)
    p.add_argument("out", type=Path)
    p.add_argument("--title")
    p.add_argument("--artist")
    i = sub.add_parser("info", help="mostrar o conteúdo de um .lkey")
    i.add_argument("file", type=Path)
    a = ap.parse_args()
    if a.cmd == "pack":
        m = pack(a.analysis_dir, a.out, a.title, a.artist)
        print(f"{a.out}: {a.out.stat().st_size / 1e6:.1f} MB, trilhas "
              f"{[t['id'] for t in m['tracks']]}", file=sys.stderr)
    else:
        m, an = read(a.file)
        print(json.dumps(m, indent=1, ensure_ascii=False))
        print(f"acordes: {len(an['chords'])}, tom {an['key']['tonic']} {an['key']['mode']}, "
              f"{an['bpm']} BPM")
        with zipfile.ZipFile(a.file) as z:
            for info in z.infolist():
                print(f"  {info.filename:28s} {info.file_size / 1e6:7.2f} MB")


if __name__ == "__main__":
    main()
