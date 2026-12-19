# Listenkey — app (Tauri 2)

Um único projeto gera os dois apps:

- **Listenkey Editor** (Windows / Linux): abre `.lkey`, analisa arquivos e links chamando o motor Python, exporta MIDI.
- **Listenkey Player** (Android): mesmo código, sem os controles de análise; só abre `.lkey`.

## Estrutura

```
src/                 interface (TypeScript, sem framework)
  main.ts            tela principal, controles, laço de desenho
  lkey.ts            tipos do formato .lkey e abertura
  player.ts          relógio único (áudio) que move vídeo, acordes e vistas; foco/loop; velocidade
  theme.ts           cores por instrumento (padrões + salvas nas configurações)
  views/pianoRoll.ts 88 teclas com notas caindo
  views/fretboard.ts braço de guitarra (6 cordas) e baixo (4)
  views/drumGrid.ts  grade de bateria
src-tauri/src/
  lib.rs             comandos: open_lkey, export_midi, analyze (só desktop)
  lkey.rs            descompacta o .lkey no cache e valida o manifest
  engine.rs          roda o motor Python e repassa o progresso para a tela
```

## Rodar no BigLinux

```bash
sudo pacman -S --needed webkit2gtk-4.1 base-devel curl wget file openssl appmenu-gtk-module libappindicator-gtk3 librsvg nodejs npm rustup
rustup default stable
npm install
npm run tauri dev
```

Para analisar pelo app, o motor precisa estar instalado (veja `engine/README.md`).
Por enquanto a localização do motor é salva no navegador interno:
`localStorage.setItem("listenkey.engine", JSON.stringify({python: "/caminho/engine/.venv/bin/python", engine_dir: "/caminho/engine"}))`
(a tela de configurações da etapa 3 vai substituir isso).

## Android

```bash
npm run tauri android init
npm run tauri android dev
```
