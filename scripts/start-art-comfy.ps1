param(
    [Parameter(Mandatory=$true)][string]$ComfyRoot,
    [Parameter(Mandatory=$true)][string]$Python,
    [int]$Port = 8189
)
$ErrorActionPreference = 'Stop'
$root = Split-Path -Parent $PSScriptRoot
$raw = Join-Path $root 'art\raw'
$comfyPath = (Resolve-Path -LiteralPath $ComfyRoot).Path
$pythonPath = (Resolve-Path -LiteralPath $Python).Path
if (-not (Test-Path -LiteralPath (Join-Path $comfyPath 'main.py'))) { throw 'ComfyRoot must contain official ComfyUI main.py' }
foreach ($name in @('comfy-user','comfy-input','comfy-output','comfy-temp')) {
    New-Item -ItemType Directory -Path (Join-Path $raw $name) -Force | Out-Null
}
if (Get-NetTCPConnection -LocalPort $Port -State Listen -ErrorAction SilentlyContinue) { throw "Port $Port is already in use" }
$env:PYTHONUTF8 = '1'
$env:PYTHONUNBUFFERED = '1'
$arguments = @(
    ('"' + (Join-Path $comfyPath 'main.py') + '"'), '--listen', '127.0.0.1', '--port', $Port,
    '--disable-auto-launch', '--offline', '--disable-pinned-memory', '--reserve-vram', '0.6',
    '--preview-method', 'none', '--cache-none',
    '--user-directory', ('"' + (Join-Path $raw 'comfy-user') + '"'),
    '--input-directory', ('"' + (Join-Path $raw 'comfy-input') + '"'),
    '--output-directory', ('"' + (Join-Path $raw 'comfy-output') + '"'),
    '--temp-directory', ('"' + (Join-Path $raw 'comfy-temp') + '"')
)
$process = Start-Process -FilePath $pythonPath -ArgumentList $arguments -WorkingDirectory $comfyPath -WindowStyle Hidden -PassThru -RedirectStandardOutput (Join-Path $raw 'comfy-stdout.log') -RedirectStandardError (Join-Path $raw 'comfy-stderr.log')
$process.Id | Set-Content -LiteralPath (Join-Path $raw 'comfy-server.pid')
Write-Host "Started isolated FHES ComfyUI on http://127.0.0.1:$Port (pid=$($process.Id))"
