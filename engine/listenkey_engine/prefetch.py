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
    log("baixando o classificador de metais e cordas (AST)...")
    from transformers import ASTFeatureExtractor, ASTForAudioClassification
    from .sections import AST_MODEL
    ASTFeatureExtractor.from_pretrained(AST_MODEL)
    ASTForAudioClassification.from_pretrained(AST_MODEL)
    log("@pct 100")
    log("modelos prontos")


if __name__ == "__main__":
    main()
