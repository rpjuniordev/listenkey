"""Full analysis pipeline.

Usage:
    python -m listenkey_engine.analyze <file-or-url> <output-dir> [--separate]

Writes to <output-dir>:
    audio.wav        the audio that was analysed (44.1 kHz)
    video.mp4        the video (720p max, no audio), when the source has one
    stems/*.m4a      each separated instrument (with --separate)
    tracks.mid       one MIDI track per instrument (piano, guitarra, baixo, bateria)
    analysis.json    notes, chords, key, tempo and duration
"""
from __future__ import annotations

import argparse
import json
import shutil
import subprocess
import sys
import tempfile
from pathlib import Path

import librosa
import pretty_midi

from . import __version__
from .chords import display_name, refine
from .theory import estimate_key


def log(msg):
    print(f"[listenkey] {msg}", file=sys.stderr, flush=True)


# Stages shown in the app's progress window. Weights = rough share of the total time.
STAGES = [
    ("Preparando o áudio (baixar/converter)", 3),
    ("Separando os instrumentos", 15),
    ("Transcrevendo o piano", 15),
    ("Transcrevendo o baixo", 12),
    ("Transcrevendo a guitarra", 4),
    ("Identificando metais e cordas", 20),
    ("Transcrevendo a bateria", 2),
    ("Detectando acordes, tom e BPM", 25),
    ("Montando o arquivo .lkey", 4),
]


def announce_stages(stages):
    """Machine-readable lines for the app: '@etapas name:weight|...', '@etapa N', '@pct P'."""
    log("@etapas " + "|".join(f"{n}:{w}" for n, w in stages))


def stage(n: int):
    log(f"@etapa {n}")


def pct(p: float):
    log(f"@pct {max(0, min(100, int(p)))}")


def fetch_media(source: str, out_dir: Path) -> Path:
    """Get the source into out_dir: audio.wav always, video.mp4 too when there is video.

    Returns the path of the WAV used for analysis.
    """
    out_wav = out_dir / "audio.wav"
    with tempfile.TemporaryDirectory() as tmp:
        if source.startswith(("http://", "https://")):
            log("baixando o link...")
            # video up to 720p (enough for study, light on Android) + best audio
            subprocess.run([sys.executable, "-m", "yt_dlp", "-f", "bv*[height<=720]+ba/b[height<=720]/b",
                            "--merge-output-format", "mp4", "-o", f"{tmp}/dl.%(ext)s", source],
                           check=True)
            src = next(Path(tmp).glob("dl.*"))
        else:
            src = Path(source)
        _to_wav(src, out_wav)
        if _has_video(src):
            log("preparando o vídeo...")
            r = subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-i", str(src), "-an",
                                "-map", "0:v:0", "-vf", "scale=-2:min(720\\,ih)",
                                "-c:v", "libx264", "-preset", "medium", "-crf", "23",
                                "-pix_fmt", "yuv420p", "-movflags", "+faststart",
                                str(out_dir / "video.mp4")], capture_output=True, text=True)
            if r.returncode != 0:  # the song is still useful without its video
                log("não consegui preparar o vídeo; seguindo só com o áudio")
                print(r.stderr, file=sys.stderr)
                (out_dir / "video.mp4").unlink(missing_ok=True)
    return out_wav


def _to_wav(src: Path, out_wav: Path):
    subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-i", str(src), "-vn",
                    "-ac", "2", "-ar", "44100", str(out_wav)], check=True)


AUDIO_EXT = {".mp3", ".wav", ".flac", ".m4a", ".aac", ".ogg", ".opus", ".wma", ".aif", ".aiff"}
COVER_CODECS = {"mjpeg", "png", "bmp", "gif", "webp"}


def _has_video(src: Path) -> bool:
    """True only for real video: audio files with cover art do not count."""
    if src.suffix.lower() in AUDIO_EXT:
        return False
    r = subprocess.run(["ffprobe", "-v", "error", "-select_streams", "v", "-show_entries",
                        "stream=codec_name:stream_disposition=attached_pic", "-of", "json",
                        str(src)], capture_output=True, text=True)
    try:
        streams = json.loads(r.stdout).get("streams", [])
    except json.JSONDecodeError:
        return False
    return any(not st.get("disposition", {}).get("attached_pic")
               and st.get("codec_name") not in COVER_CODECS for st in streams)


def separate_stems(wav: Path, workdir: Path) -> dict[str, Path]:
    """Split the mix into 6 stems with Demucs (htdemucs_6s). Slow but needed for bands."""
    log("separando os instrumentos (Demucs)...")
    subprocess.run([sys.executable, "-m", "demucs", "-n", "htdemucs_6s", "-o", str(workdir),
                    str(wav)], check=True)
    stems = {p.stem: p for p in workdir.glob("htdemucs_6s/*/*.wav")}
    # harmony track: everything except drums and vocals
    harmony = workdir / "harmony.wav"
    names = [n for n in ("piano", "bass", "guitar", "other") if n in stems]
    inputs = sum((["-i", str(stems[n])] for n in names), [])
    subprocess.run(["ffmpeg", "-y", "-loglevel", "error", *inputs, "-filter_complex",
                    f"amix=inputs={len(names)}:normalize=0", str(harmony)], check=True)
    stems["harmony"] = harmony
    return stems


STEM_NAMES = {"piano": "piano", "guitar": "guitarra", "bass": "baixo", "drums": "bateria",
              "vocals": "voz", "other": "outros"}


def save_stems(stems: dict, out: Path):
    """Keep each separated instrument (compressed) so the app can mute/solo it."""
    out.mkdir(exist_ok=True)
    for src_name, name in STEM_NAMES.items():
        if src_name in stems:
            subprocess.run(["ffmpeg", "-y", "-loglevel", "error", "-i", str(stems[src_name]),
                            "-c:a", "aac", "-b:a", "128k", "-movflags", "+faststart", str(out / f"{name}.m4a")], check=True)


def bass_line(notes):
    """Keep a monophonic line (lowest sounding note) from a bass-stem transcription."""
    notes = sorted(notes, key=lambda n: (n["start"], n["pitch"]))
    line = []
    for n in notes:
        if n["pitch"] >= 60:
            continue
        if line and n["start"] < line[-1]["end"] - 0.03:
            if n["pitch"] < line[-1]["pitch"]:
                line[-1] = n
            continue
        line.append(n)
    return line


def transcribe(wav: Path, out_mid: Path, label: str = "piano"):
    log(f"transcrevendo as notas: {label} (Transkun)...")
    subprocess.run([sys.executable, "-m", "listenkey_engine._transkun_run", str(wav), str(out_mid)],
                   check=True)
    pm = pretty_midi.PrettyMIDI(str(out_mid))
    notes = [dict(start=round(n.start, 4), end=round(n.end, 4), pitch=n.pitch,
                  velocity=n.velocity) for i in pm.instruments for n in i.notes]
    notes.sort(key=lambda n: (n["start"], n["pitch"]))
    return notes


def transcribe_general(wav: Path, label: str, fmin: float = 30, fmax: float = 4200):
    """Any pitched stem -> notes with Basic Pitch (general polyphonic model)."""
    log(f"transcrevendo as notas: {label} (Basic Pitch)...")
    from basic_pitch.inference import predict
    _, _, events = predict(str(wav), minimum_frequency=fmin, maximum_frequency=fmax)
    notes = [dict(start=round(float(s), 4), end=round(float(e), 4), pitch=int(p),
                  velocity=int(min(127, max(1, a * 127)))) for s, e, p, a, _ in events]
    notes.sort(key=lambda n: (n["start"], n["pitch"]))
    return notes


def write_multitrack_midi(tracks: dict, path: Path):
    """One MIDI file, one track per instrument (drums on the GM drum channel)."""
    pm = pretty_midi.PrettyMIDI()
    programs = {"piano": 0, "guitarra": 26, "baixo": 33, "metais": 61, "cordas": 48}
    for name, notes in tracks.items():
        if name == "bateria":
            inst = pretty_midi.Instrument(0, is_drum=True, name=name)
            for h in notes:
                inst.notes.append(pretty_midi.Note(h["velocity"], h["note"], h["time"],
                                                   h["time"] + 0.1))
        else:
            inst = pretty_midi.Instrument(programs.get(name, 0), name=name)
            for n in notes:
                inst.notes.append(pretty_midi.Note(n["velocity"], n["pitch"], n["start"], n["end"]))
        if inst.notes:
            pm.instruments.append(inst)
    pm.write(str(path))


def recognize_chords(wav: Path):
    log("reconhecendo os acordes (lv-chordia)...")
    from lv_chordia import chord_recognition
    return chord_recognition(str(wav.resolve()), "full")


def estimate_tempo(wav: Path):
    y, sr = librosa.load(str(wav), sr=22050, mono=True)
    tempo, beats = librosa.beat.beat_track(y=y, sr=sr)
    return float(tempo if not hasattr(tempo, "__len__") else tempo[0]), \
        [round(float(t), 3) for t in librosa.frames_to_time(beats, sr=sr)]


ALL_TRACKS = ("piano", "guitarra", "baixo", "bateria", "metais", "cordas")
TRACK_STAGE = {"piano": ("Transcrevendo o piano", 15), "baixo": ("Transcrevendo o baixo", 12),
               "guitarra": ("Transcrevendo a guitarra", 4),
               "metais-cordas": ("Identificando metais e cordas", 20),
               "bateria": ("Transcrevendo a bateria", 2)}
SOLO_WEIGHT = {"piano": 50, "baixo": 50, "guitarra": 15, "metais": 15, "cordas": 15, "bateria": 5}


def analyze(source: str, out_dir: Path, separate: bool = False,
            tracks: set[str] | None = None, solo: str | None = None) -> dict:
    """tracks: instruments to transcribe (default: all). solo: the recording has only this
    instrument, so the separation (the slowest stage) is skipped."""
    from .cache import SongCache
    out_dir.mkdir(parents=True, exist_ok=True)
    wanted = set(tracks or ALL_TRACKS) & set(ALL_TRACKS)
    if solo:
        separate, wanted = False, {solo}
    elif not separate:
        wanted = {"piano"}
    # the stage list the app shows: only what will really run
    steps = [] if not separate else [("sep", ("Separando os instrumentos", 15))]
    if separate:
        for key in ("piano", "baixo", "guitarra", "metais-cordas", "bateria"):
            if key in wanted or (key == "metais-cordas" and wanted & {"metais", "cordas"}):
                steps.append((key, TRACK_STAGE[key]))
    else:
        inst = solo or "piano"
        label = {"piano": "o piano", "baixo": "o baixo", "guitarra": "a guitarra",
                 "bateria": "a bateria", "metais": "os metais", "cordas": "as cordas"}[inst]
        steps.append((inst, (f"Transcrevendo {label} (sem separar)", SOLO_WEIGHT[inst])))
    steps.append(("acordes", ("Detectando acordes, tom e BPM", 25 if separate else 40)))
    announce_stages([STAGES[0]] + [st for _, st in steps] + [STAGES[-1]])
    number = {key: i + 2 for i, (key, _) in enumerate(steps)}

    stage(1)
    wav = fetch_media(source, out_dir)
    cache = SongCache(wav)
    out = {name: [] for name in ALL_TRACKS}

    def step(key, name, compute):
        stage(number[key])
        if cache.has(name):
            log(f"etapa reaproveitada da análise anterior: {name}")
        return cache.step(name, compute)

    with tempfile.TemporaryDirectory() as tmp:
        if separate:
            from .drums import transcribe_drums
            stage(number["sep"])
            stems = cache.stems()
            if stems:
                log("separação reaproveitada de uma análise anterior desta música")
            else:
                stems = cache.save_stems(separate_stems(wav, Path(tmp)))
            save_stems(stems, out_dir / "stems")
            if "piano" in wanted:
                out["piano"] = step("piano", "piano", lambda: transcribe(stems["piano"], Path(tmp) / "piano.mid"))
            if "baixo" in wanted:
                out["baixo"] = step("baixo", "baixo", lambda: bass_line(
                    transcribe(stems["bass"], Path(tmp) / "bass.mid", "baixo")))
            if "guitarra" in wanted:
                out["guitarra"] = step("guitarra", "guitarra",
                                       lambda: transcribe_general(stems["guitar"], "guitarra", 75, 1400))
            if wanted & {"metais", "cordas"}:
                def brass_strings():
                    from .sections import family_timeline, split_sections
                    other_notes = transcribe_general(stems["other"], "metais e cordas")
                    pct(30)
                    log("identificando metais e cordas (AST)...")
                    return split_sections(other_notes, *family_timeline(
                        stems["other"], progress=lambda f: pct(30 + 70 * f)))
                sections = step("metais-cordas", "metais-cordas", brass_strings)
                for fam in ("metais", "cordas"):
                    if fam in wanted:
                        out[fam] = sections[fam]
            if "bateria" in wanted:
                def drums_step():
                    log("transcrevendo a bateria...")
                    return transcribe_drums(stems["drums"])
                out["bateria"] = step("bateria", "bateria", drums_step)

            def chords_step():
                audio_chords = recognize_chords(stems["harmony"])
                pct(15)
                # chord evidence comes from every harmonic instrument, not just the piano stem
                # (separation often drops inner chord tones from the piano)
                harmony_notes = transcribe(stems["harmony"], Path(tmp) / "harmony.mid", "harmonia")
                return {"audio_chords": audio_chords, "harmony_notes": harmony_notes}
            ch = step("acordes", "acordes", chords_step)
            audio_chords, harmony_notes = ch["audio_chords"], ch["harmony_notes"]
        else:
            inst = solo or "piano"
            def solo_step():
                if inst == "piano":
                    return transcribe(wav, Path(tmp) / "solo.mid")
                if inst == "baixo":
                    return bass_line(transcribe(wav, Path(tmp) / "solo.mid", "baixo"))
                if inst == "bateria":
                    from .drums import transcribe_drums
                    return transcribe_drums(wav)
                if inst == "guitarra":
                    return transcribe_general(wav, "guitarra", 75, 1400)
                return transcribe_general(wav, inst)
            out[inst] = step(inst, f"solo-{inst}", solo_step)

            def chords_step():
                return {"audio_chords": recognize_chords(wav)}
            audio_chords = step("acordes", "solo-acordes", chords_step)["audio_chords"]
            # in a solo recording the instrument itself is the harmony
            harmony_notes = out[inst] if inst != "bateria" else []
    notes, bass = out["piano"], out["baixo"]
    guitar, drums = out["guitarra"], out["bateria"]
    sections = {"metais": out["metais"], "cordas": out["cordas"]}
    # the bass stem helps name chords (root / inversion); the piano roll shows piano only
    chords = refine(audio_chords, harmony_notes, bass)
    tracks = {"piano": notes, "guitarra": guitar, "baixo": bass, "bateria": drums,
              "metais": sections["metais"], "cordas": sections["cordas"]}
    write_multitrack_midi(tracks, out_dir / "tracks.mid")
    for c in chords:
        c["name"] = display_name(c["chord"])
    bpm, beats = estimate_tempo(wav)
    result = {
        "engine_version": __version__,
        "source": source,
        "duration": round(librosa.get_duration(path=str(wav)), 3),
        "key": estimate_key(notes or harmony_notes or [n for t in out.values() for n in t if "pitch" in n]),
        "bpm": round(bpm, 1),
        "beats": beats,
        "chords": chords,
        "notes": notes,  # piano (flagship track), kept at top level for the piano roll
        "analysed_tracks": sorted(wanted),
        "bass": bass,
        "tracks": {
            "piano": {"kind": "notes", "notes": notes},
            "guitarra": {"kind": "notes", "notes": guitar},
            "baixo": {"kind": "notes", "notes": bass},
            "bateria": {"kind": "drums", "hits": drums},
            "metais": {"kind": "notes", "notes": sections["metais"], "experimental": True},
            "cordas": {"kind": "notes", "notes": sections["cordas"], "experimental": True},
        },
        "piano_separated": separate,
    }
    (out_dir / "analysis.json").write_text(json.dumps(result, indent=1, ensure_ascii=False))
    log(f"pronto: {len(notes)} notas, {len(chords)} acordes, tom {result['key']['tonic']} "
        f"{result['key']['mode']}, {result['bpm']} BPM")
    return result


def main():
    ap = argparse.ArgumentParser(description=__doc__,
                                 formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("source", help="arquivo de áudio/vídeo ou link (YouTube etc.)")
    ap.add_argument("out_dir", type=Path)
    ap.add_argument("--separate", action="store_true",
                    help="separar os instrumentos antes de analisar (para músicas com banda)")
    ap.add_argument("--tracks", default=",".join(ALL_TRACKS),
                    help="instrumentos a transcrever, separados por vírgula (padrão: todos)")
    ap.add_argument("--solo", choices=ALL_TRACKS,
                    help="a gravação tem só este instrumento: pula a separação (bem mais rápido)")
    a = ap.parse_args()
    if not shutil.which("ffmpeg"):
        sys.exit("ffmpeg não encontrado no sistema")
    analyze(a.source, a.out_dir, a.separate, set(a.tracks.split(",")), a.solo)


if __name__ == "__main__":
    main()
