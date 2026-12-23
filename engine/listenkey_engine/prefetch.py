"""Download the models the engine uses, so the first analysis does not stop to fetch them.

Run once by the app when it prepares the engine:  python -m listenkey_engine.prefetch
Transkun, Basic Pitch and lv-chordia ship their weights inside their pip packages.
"""
from __future__ import annotations

import sys


def log(msg):
    print(f"[listenkey] {msg}", file=sys.stderr, flush=True)


def main():
    log("baixando o modelo de separação (Demucs htdemucs_6s)...")
    from demucs.pretrained import get_model
    get_model("htdemucs_6s")
    log("@pct 50")
    log("baixando o transcritor de metais e cordas (YourMT3+)...")
    from .multi import model_files
    model_files()
    log("@pct 70")
    log("baixando o separador de cordas (BS-RoFormer)...")
    from huggingface_hub import hf_hub_download
    from . import roformer
    hf_hub_download(roformer.REPO, roformer.CKPT, revision=roformer.REVISION)
    log("@pct 100")
    log("modelos prontos")


if __name__ == "__main__":
    main()
