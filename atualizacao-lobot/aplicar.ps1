# Copia os arquivos do Lobot desta pasta para C:\apps\lobot e recompila o Lobot.
# Uso no servidor (PowerShell como administrador), depois do git pull do chat:
#   powershell -ExecutionPolicy Bypass -File C:\apps\lobot-chat\atualizacao-lobot\aplicar.ps1
$ErrorActionPreference = 'Stop'
$origem = Join-Path $PSScriptRoot 'src'
$destino = 'C:\apps\lobot'
if (-not (Test-Path (Join-Path $destino 'package.json'))) { throw "Nao achei o Lobot em $destino" }
$backup = Join-Path $destino ("backup-src-" + (Get-Date -Format 'yyyyMMdd-HHmmss'))
$arquivos = Get-ChildItem $origem -Recurse -File
foreach ($a in $arquivos) {
  $rel = $a.FullName.Substring($PSScriptRoot.Length + 1)
  $alvo = Join-Path $destino $rel
  if (Test-Path $alvo) {
    $b = Join-Path $backup $rel
    New-Item -ItemType Directory -Force (Split-Path $b) | Out-Null
    Copy-Item $alvo $b
  }
  New-Item -ItemType Directory -Force (Split-Path $alvo) | Out-Null
  Copy-Item $a.FullName $alvo -Force
  Write-Host "copiado: $rel"
}
Write-Host "Versao anterior guardada em $backup"
Set-Location $destino
npm run build
if ($LASTEXITCODE -ne 0) { throw 'O build do Lobot falhou: veja o erro acima (a versao anterior esta no backup).' }
Write-Host 'Lobot atualizado. Agora rode: pm2 restart lobot-chat'
