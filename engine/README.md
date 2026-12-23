# Listenkey — motor de análise

Transforma um arquivo de áudio/vídeo ou um link (YouTube, Instagram, etc.) em:

- `notes.mid` — mapa de notas do piano, alinhado ao tempo do áudio (base do piano roll)
- `tracks.mid` — uma trilha MIDI por instrumento: piano, guitarra, baixo e bateria (com `--separate`)
- `analysis.json` — notas, acordes (com nome para exibição, ex. `Am7`), tom, BPM, batidas, duração
- `audio.wav` — o áudio analisado

## Como funciona

1. **Áudio**: ffmpeg converte qualquer arquivo; links passam pelo yt-dlp.
2. **Separação (opcional, `--separate`, para músicas com banda)**: Demucs `htdemucs_6s` separa piano, baixo, guitarra, voz, bateria e outros. O piano roll usa o piano; os acordes usam tudo menos bateria e voz; o baixo ajuda a nomear inversões.
3. **Notas por instrumento**: piano e baixo com Transkun; guitarra com Basic Pitch (ONNX);
   bateria com detector próprio (bumbo, caixa, chimbal, prato) sobre a faixa de bateria separada.
   Metais e cordas não têm faixa separada no Demucs: o YourMT3+ (`multi.py`) ouve a música inteira
   duas vezes e escreve as notas já com o instrumento; um separador só de cordas de arco
   (`roformer.py`) confirma as cordas em até 12 trechos de 8 s; as cordas não confirmadas que
   soam no meio dos metais passam para os metais (`sections.py`).
4. **Acordes**: lv-chordia (vocabulário grande, inclui tétrades) + **correção pelas notas**
   (`listenkey_engine/chords.py`): mantém a fundamental do modelo de áudio e decide
   sétimas, sextas, meio-diminuto e inversões (ex. C6 vs Am7) olhando as notas sustentadas e o baixo.
5. **Tom** (Krumhansl) e **BPM** (librosa).

## Instalação no BigLinux

```bash
sudo pacman -S ffmpeg python
cd engine
python -m venv .venv && source .venv/bin/activate
# lista completa, com versões testadas; o PyTorch é só para processador, sem os GB de CUDA
pip install --no-deps --only-binary :all: -r requirements-linux.txt
```

Para trocar versões, edite `requirements.in` e rode `./atualizar-versoes.sh`, que gera o
`requirements.txt` só com pacotes prontos para Windows (nada é compilado no PC do usuário).
O workflow **Testar motor** instala tudo do zero no Windows e no Linux e faz uma análise.

## Uso

```bash
source .venv/bin/activate
python -m listenkey_engine.analyze musica.mp3 saida/
python -m listenkey_engine.analyze "https://www.youtube.com/watch?v=..." saida/
python -m listenkey_engine.analyze video.mp4 saida/ --separate   # música com banda
```

Na primeira vez com `--separate`, o modelo do Demucs (~100 MB) é baixado.
Tempo em CPU de 4 núcleos: ~1 min por 80 s de áudio (piano solo); uma música de 6 min com banda e `--separate` leva ~15-20 min.
