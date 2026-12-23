# Novidades

## 1.2.0

- **Metais e cordas refeitos:** o motor agora usa um modelo que reconhece o instrumento de cada nota (YourMT3+) e um separador só de cordas de arco para confirmar as cordas. Acerta bem mais notas e deixa de inventar cordas onde só há metais
- Análise só de metais ou só de cordas também usa o modelo novo
- Essa etapa ficou mais demorada, porque prioriza a precisão
- Na primeira análise depois de atualizar, o motor baixa os modelos novos (cerca de 500 MB)

## 1.1.1

- **Correção:** a preparação do motor falhava no Windows em computadores sem compilador C ("failed-wheel-build-for-install")
- As bibliotecas do motor agora têm versões fixas e testadas, e nada precisa ser compilado no computador
- Reinstalar o app em outra pasta não quebra mais o motor já preparado
- O arquivo `instalacao.log` agora registra a instalação completa no Windows

## 1.1.0 (21/12/2026)

- **Linux:** pacote para BigLinux, Manjaro e Arch, com o motor de análise embutido, atalho no menu e ícone dos arquivos `.lkey`
- Abrir um `.lkey` com dois cliques agora já carrega a música (antes o app abria vazio)
- Lista de instrumentos legível no Linux

## 1.0.0 (19/12/2026)

Primeira versão pública do **Listenkey Editor** para Windows.

- Análise de áudio, vídeo e links (YouTube, Instagram e outros) com separação de instrumentos
- Piano roll de 88 teclas, acordes com desenho no teclado, grau e campo harmônico
- Guitarra e baixo no braço (ou no piano roll), bateria em grade com as peças do kit
- Metais e cordas (experimentais)
- Escolha do que analisar: banda com os instrumentos marcados, ou um instrumento só (sem separação, bem mais rápido)
- Janela de progresso com etapas, tempo decorrido e previsão de término; uma análise interrompida continua de onde parou
- Foco/loop de 5/10/15 s, velocidade 0,5x a 1,25x, trechos salvos, tela cheia, voltar ao início
- Mixer com mudo/solo por instrumento
- Exportar MIDI completo ou por instrumento, no andamento da música
- Cores por instrumento personalizáveis
- Motor de análise embutido no instalador: preparado sozinho na primeira análise, atualizado junto com o app
- Arquivo `.lkey` com ícone próprio, aberto com dois cliques
