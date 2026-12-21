<p align="center"><img src="app/public/splash.jpg" alt="Listenkey" width="720" /></p>

# Listenkey

**Transcrição musical de áudio e vídeo para estudo.** Abra uma música (arquivo de áudio ou vídeo,
ou um link do YouTube, Instagram e outras redes) e o Listenkey separa os instrumentos, transcreve
as notas e os acordes e mostra tudo sincronizado com a música, num visual de teclado workstation:

- **Piano roll de 88 teclas** com as notas caindo no tempo da música
- **Acordes** da progressão, com o desenho no teclado, o grau no tom e o campo harmônico
- **Guitarra e baixo** no braço do instrumento (ou no piano roll), **bateria** em grade com as peças do kit
- **Metais e cordas** (experimentais)
- **Foco/loop** de 5, 10 ou 15 s, velocidade de 0,5x a 1,25x sem mudar o tom, trechos salvos
- **Mixer**: silencie ou deixe solo cada instrumento para tocar junto
- **Exportar MIDI** completo ou de um instrumento só, no andamento da música
- Tudo fica num arquivo **`.lkey`**, que abre na hora em qualquer computador com o Listenkey

> **Aviso de autoria:** Listenkey © 2026 Ronaldo Jr (rpjuniordev). A versão oficial e gratuita
> está só em **[github.com/rpjuniordev/listenkey](https://github.com/rpjuniordev/listenkey)**. Se te cobraram pelo Listenkey, você pagou por algo gratuito.

## Baixar

### Windows

Windows 10/11 (64 bits): baixe o instalador **`Listenkey_x.y.z_x64-setup.exe`** na página de
**[Releases](https://github.com/rpjuniordev/listenkey/releases/latest)**.

- O app ainda não tem assinatura digital. Se o Windows mostrar "O Windows protegeu o computador",
  clique em **Mais informações → Executar assim mesmo**.
- Na **primeira análise**, o app prepara o motor de análise: baixa as bibliotecas e os modelos de
  IA (1,5 a 2 GB, de 10 a 30 minutos, uma vez só). Abrir arquivos `.lkey` não precisa disso.
- Espaço livre recomendado: uns 6 GB. A análise usa só o processador (não precisa de placa de vídeo).

### Linux (BigLinux, Manjaro, Arch)

Baixe o pacote **`listenkey-x.y.z-1-x86_64.pkg.tar.zst`** (página de Releases, ou o arquivo
`Listenkey-Linux` gerado pelo "Build Linux" em Actions), abra com dois cliques e confirme a instalação. Ou, no terminal:

```bash
sudo pacman -U listenkey-*.pkg.tar.zst
```

O motor também vem no pacote e se prepara na primeira análise, com o mesmo download de 1,5 a 2 GB.
Ele fica em `~/.local/share/com.rpjunior.listenkey/motor`. Há também um `.deb` experimental, ainda não testado.

## Como usar

1. Cole um link ou clique em **Analisar** para escolher um arquivo de áudio ou vídeo.
2. Escolha o que analisar: **banda** (separa os instrumentos e transcreve os marcados) ou
   **um instrumento só** (pula a separação, muito mais rápido).
3. Escolha onde salvar o `.lkey`. A análise prioriza a qualidade e pode levar vários minutos;
   a janela mostra as etapas, o tempo decorrido e a previsão de término.

Atalhos: **Espaço** toca/pausa, **← →** volta/avança 5 s, **Home** volta ao início, **F11** amplia o monitor.

## Como funciona

O motor (Python) usa: **Demucs** (separação em 6 faixas), **Transkun** (piano e baixo),
**Basic Pitch** (guitarra, metais e cordas), um detector próprio de bateria, **lv-chordia** +
correção pelas notas (acordes), um classificador **AST** (metais × cordas), **librosa** (BPM),
**yt-dlp** (links) e **ffmpeg**. O app é feito com **Tauri 2** (Rust + TypeScript).
Detalhes em [`engine/README.md`](engine/README.md) e [`app/README.md`](app/README.md).

Estrutura do repositório:

- `engine/` — motor de análise em Python e o formato `.lkey`
- `app/` — app Tauri 2: **Listenkey Editor** (Windows/Linux) e, no futuro, **Listenkey Player** (Android)
- `docs/design/` — referências visuais

## Compilar

O instalador do Windows é gerado pelo GitHub Actions (`.github/workflows/build-windows.yml`):
ele junta o app, um Python 3.12 independente, o ffmpeg e o código do motor. O pacote Linux sai do
`.github/workflows/build-linux.yml`, com os arquivos da pasta `linux/`. Para desenvolver no
Linux, veja `engine/README.md` (motor) e rode `npm install && npm run tauri dev` em `app/`.

## Apoie o Listenkey

O Listenkey é gratuito e sempre vai ser. Se ele te ajudou, você pode apoiar o desenvolvimento
com qualquer valor pelo Pix, no botão **Apoie o Listenkey** (no topo, ao lado de "by Rpjunior") ou na tela
**Sobre**. É voluntário e não libera nenhuma função extra: é só um obrigado.

## Licença

Software livre sob a licença [GNU GPL v3.0](LICENSE): pode ser usado, estudado e modificado. Quem
distribuir o Listenkey, mesmo modificado, tem que manter os créditos e entregar o código-fonte
sob a mesma licença.

Componentes de terceiros: qrcode-generator (Kazuhiko Arase, licença MIT) no app; Python, ffmpeg e
as bibliotecas e modelos do motor listados acima, cada um sob a sua própria licença.
