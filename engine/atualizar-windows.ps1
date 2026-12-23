# Listenkey - atualiza o motor já instalado, mantendo o .venv (não baixa tudo de novo).
# Uso: extraia o main.zip novo, abra o PowerShell na pasta "engine" extraída e rode:
#   powershell -ExecutionPolicy Bypass -File atualizar-windows.ps1 "C:\caminho\do\motor"
# (o caminho é a "Pasta do motor" que está na engrenagem do Listenkey; se omitir, ele pergunta)
param([string]$Destino)
$ErrorActionPreference = "Stop"
$origem = $PSScriptRoot

if (-not $Destino) { $Destino = Read-Host "Pasta do motor instalado (a que tem a pasta .venv)" }
$Destino = $Destino.Trim('"').TrimEnd('\')
$py = Join-Path $Destino ".venv\Scripts\python.exe"
if (-not (Test-Path $py)) {
    Write-Host "Não achei $py. Confira a pasta (é a 'Pasta do motor' da engrenagem)." -ForegroundColor Red
    exit 1
}
if ((Resolve-Path $origem).Path -eq (Resolve-Path $Destino).Path) {
    Write-Host "Rode este script a partir da pasta do zip NOVO, não da pasta instalada." -ForegroundColor Red
    exit 1
}

Write-Host "== 1/3 Copiando o código do motor (o .venv fica como está)" -ForegroundColor Cyan
# /MIR deixa a pasta listenkey_engine idêntica à nova (remove arquivos antigos que sobraram)
robocopy (Join-Path $origem "listenkey_engine") (Join-Path $Destino "listenkey_engine") /MIR /XD __pycache__ /NFL /NDL /NJH /NJS /NP | Out-Null
if ($LASTEXITCODE -ge 8) { Write-Host "Falha ao copiar (robocopy $LASTEXITCODE)" -ForegroundColor Red; exit 1 }
$reqAntes = if (Test-Path "$Destino\requirements.txt") { Get-Content "$Destino\requirements.txt" -Raw } else { "" }
foreach ($f in "requirements.txt", "install-windows.ps1", "atualizar-windows.ps1", "README.md") {
    if (Test-Path "$origem\$f") { Copy-Item "$origem\$f" "$Destino\$f" -Force }
}

Write-Host "== 2/3 Bibliotecas" -ForegroundColor Cyan
if ((Get-Content "$Destino\requirements.txt" -Raw) -ne $reqAntes) {
    Push-Location $Destino
    & $py -m pip install --no-deps --only-binary :all: -r requirements.txt
    Pop-Location
} else { Write-Host "nenhuma mudança, nada para baixar" }

Write-Host "== 3/3 Verificando" -ForegroundColor Cyan
Push-Location $Destino
& $py -c "import listenkey_engine as m, listenkey_engine.analyze, listenkey_engine.sections, listenkey_engine.cache; print('motor', m.__version__, 'OK')"
Pop-Location
Write-Host "Pronto! Pode analisar de novo no Listenkey." -ForegroundColor Green
