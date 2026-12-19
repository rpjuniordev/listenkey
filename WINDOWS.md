# Testar o Listenkey no Windows

## 1. Baixar o app

1. Abra <https://github.com/rpjuniordev/listenkey/actions/workflows/build-windows.yml>
2. Clique na execução mais recente com ✅ e, em **Artifacts**, baixe **Listenkey-Windows**.
3. Descompacte. Dentro tem:
   - `Listenkey_..._x64-setup.exe` — instalador (recomendado)
   - `Listenkey_..._x64_en-US.msi` — instalador MSI
   - `listenkey.exe` — roda direto, sem instalar
4. Se o Windows mostrar "O Windows protegeu o computador", clique em **Mais informações → Executar assim mesmo** (o app ainda não tem assinatura digital).

## 2. Abrir uma música já analisada (não precisa do motor)

No app, clique em **Abrir** e escolha um `.lkey`, por exemplo o `Raabe.lkey`
ou o `Cavaleiros_Musica_Triste.lkey` da pasta de testes do projeto.

## 3. Analisar músicas novas

1. Cole um link ou deixe vazio para escolher um arquivo e clique em **Analisar**.
2. **Na primeira vez**, o app pergunta se pode preparar o motor de análise: ele já vem dentro
   do instalador (Python, ffmpeg e o código do motor) e só falta baixar as bibliotecas e os
   modelos de IA (1,5 a 2 GB, de 10 a 30 min). É uma vez só, sem PowerShell.
   Dá para fazer isso antes também: **engrenagem ⚙ → Preparar o motor**.
3. Escolha o que analisar (banda com os instrumentos marcados, ou um instrumento só) e onde
   salvar o `.lkey`.

Quem instalou o motor pelo PowerShell (versões antigas): abra a engrenagem, em **Avançado**,
apague os dois caminhos para passar a usar o motor que vem com o app.

Se a análise parar no meio, rode de novo a mesma música: o motor guarda as etapas
prontas (inclusive a separação dos instrumentos) e continua de onde parou.

## 4. Atualizar o motor

O motor agora vem dentro do app e se atualiza junto com ele: basta instalar a versão nova.
Se a versão nova precisar de bibliotecas novas, o app avisa e atualiza sozinho.
(O script `engine/atualizar-windows.ps1` continua servindo só para quem usa um motor manual.)

Atalhos: **Espaço** toca/pausa, **← →** volta/avança 5 s, **F11** amplia o monitor.
