"""Run Transkun's CLI with a compatibility shim.

Transkun decorates functions with @torch.jit.script at import time. Newer PyTorch
builds removed torch.jit.script; the functions also work as plain Python, so when
it is missing we replace it with a no-op decorator before importing Transkun.
"""
import sys

import torch

if not hasattr(torch.jit, "script"):
    def _identity(fn=None, *args, **kwargs):
        return fn if fn is not None else (lambda f: f)
    torch.jit.script = _identity

# import (not run as __main__) so Transkun finds its bundled weights by module name
from transkun import transcribe  # noqa: E402

sys.argv[0] = "transkun"
transcribe.main()
