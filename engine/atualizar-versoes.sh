#!/bin/bash
# Regenerates requirements.txt from requirements.in (needs uv).
# Only packages with ready-made Windows wheels are accepted, so nothing is ever compiled on
# the user's PC. requirements-linux.txt reuses the same list with the CPU build of torch.
# After running it, check the "Testar motor" workflow before merging.
set -euo pipefail
cd "$(dirname "$0")"
tmp=$(mktemp)
uv pip compile requirements.in --override overrides.txt --only-binary :all: \
  --python-version 3.12 --python-platform x86_64-pc-windows-msvc \
  --no-header --no-annotate --quiet "$@" -o "$tmp"
{
  echo "# Generated from requirements.in by atualizar-versoes.sh; do not edit."
  echo "# The list is complete: install with  pip install --no-deps --only-binary :all: -r requirements.txt"
  # yt-dlp is not pinned: video sites change often and need the newest version
  sed 's/^yt-dlp==.*/yt-dlp/' "$tmp"
} > requirements.txt
rm "$tmp"
