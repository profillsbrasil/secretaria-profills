# Prova, no Windows PowerShell 5.1, de que o instalar.ps1 instala o Bun sem estragar o PATH da sessao.
# O instalador oficial do Bun troca o $env:Path da sessao so pelo do usuario, sem o System32. Sem ele, o
# "bun secretaria abrir" do fim nao acha o rundll32, e a instalacao para com "O navegador nao abriu".
# Roda a parte do instalar.ps1 que garante o Bun, com o download de verdade, numa pasta temporaria.
# O job bun-no-windows do CI roda este arquivo. Ele grava a pasta temporaria no PATH do usuario: nao rode na sua maquina.
# Este arquivo so tem ASCII: o PowerShell 5.1 le o .ps1 sem BOM como ANSI.
$ErrorActionPreference = "Stop"

$Repo = Split-Path -Parent (Split-Path -Parent $PSScriptRoot)
$Linhas = [System.IO.File]::ReadAllLines((Join-Path $Repo "instalar.ps1"))
$Fim = [Array]::IndexOf($Linhas, "`$Instalador = @'")
if ($Fim -lt 1) { throw "O instalar.ps1 nao tem a linha que abre o instalador embutido: ajuste esta prova." }

$env:BUN_INSTALL = Join-Path ([System.IO.Path]::GetTempPath()) ("bun-" + [System.Guid]::NewGuid().ToString("N"))
if (Get-Command bun -ErrorAction SilentlyContinue) { throw "Esta prova precisa de uma maquina sem o Bun no PATH." }
$Antes = $env:Path

. ([scriptblock]::Create(($Linhas[0..($Fim - 1)] -join "`n")))

$Falhas = @()
if (-not (Test-BunServe "bun")) { $Falhas += "o bun nao responde pelo PATH" }
if (-not (Get-Command rundll32 -ErrorAction SilentlyContinue)) { $Falhas += "o rundll32 saiu do PATH" }
$Agora = $env:Path -split ";"
$Sumiram = @($Antes -split ";" | Where-Object { $_ -and $Agora -notcontains $_ })
if ($Sumiram.Count -gt 0) { $Falhas += "sairam do PATH: $($Sumiram -join ', ')" }
if ($Falhas.Count -gt 0) { throw ($Falhas -join "; ") }
Write-Output "ok: o Bun entrou no PATH e nada saiu dele"
