# Listenkey - instala o motor de análise no Windows.
# Uso (PowerShell, dentro da pasta engine):
#   powershell -ExecutionPolicy Bypass -File install-windows.ps1
$ErrorActionPreference = "Stop"
Set-Location $PSScriptRoot

function Have($cmd) { [bool](Get-Command $cmd -ErrorAction SilentlyContinue) }
# after winget installs something, this window does not see it until PATH is reloaded
function Reload-Path {
    $env:Path = [Environment]::GetEnvironmentVariable("Path", "Machine") + ";" +
                [Environment]::GetEnvironmentVariable("Path", "User")
}

Write-Host "== 1/4 Python 3.12 e ffmpeg" -ForegroundColor Cyan
if (-not (Have "py") -or -not (py -3.12 --version 2>$null)) {
    winget install -e --id Python.Python.3.12 --accept-package-agreements --accept-source-agreements
    Reload-Path
}
if (-not (Have "ffmpeg")) {
    winget install -e --id Gyan.FFmpeg --accept-package-agreements --accept-source-agreements
    Reload-Path
    Write-Host "ffmpeg instalado. Se o teste final reclamar de ffmpeg, feche e abra o PowerShell de novo." -ForegroundColor Yellow
}

Write-Host "== 2/4 Ambiente Python (.venv)" -ForegroundColor Cyan
if (-not (Test-Path ".venv")) { py -3.12 -m venv .venv }
$py = Join-Path $PSScriptRoot ".venv\Scripts\python.exe"
& $py -m pip install --upgrade pip

Write-Host "== 3/4 Bibliotecas (baixa uns 2-3 GB, demora um pouco)" -ForegroundColor Cyan
& $py -m pip install -r requirements.txt
& $py -m pip install --no-deps basic-pitch

Write-Host "== 4/4 Verificando" -ForegroundColor Cyan
& $py -c "import transkun, lv_chordia, demucs, basic_pitch, yt_dlp; print('motor OK')"

Write-Host ""
Write-Host "Pronto! No Listenkey, abra a engrenagem e preencha:" -ForegroundColor Green
Write-Host "  Python do motor : $py"
Write-Host "  Pasta do motor  : $PSScriptRoot"
