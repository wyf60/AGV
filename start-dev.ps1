# ============================================================
#  AI Drama Platform - Development Mode Launcher
#  - 后端: nest start --watch (代码改动自动热更新)
#  - 前端: next dev (开发模式, 热更新)
#  - 关窗即停, Ctrl+C 优雅退出
# ============================================================

$ErrorActionPreference = "Continue"

try {
    [Console]::OutputEncoding = [System.Text.Encoding]::UTF8
    $OutputEncoding = [System.Text.Encoding]::UTF8
} catch {}

$Host.UI.RawUI.WindowTitle = "AI Drama - Dev Mode Starting..."

$ROOT = Split-Path -Parent $MyInvocation.MyCommand.Path
$script:ChildPids = @()

function Test-Cmd($cmd) { return [bool](Get-Command $cmd -ErrorAction SilentlyContinue) }
function Test-Port($port) { return [bool](Get-NetTCPConnection -LocalPort $port -ErrorAction SilentlyContinue | Where-Object State -eq "Listen") }

function Free-Port($port) {
    $conn = Get-NetTCPConnection -LocalPort $port -ErrorAction SilentlyContinue | Where-Object State -eq "Listen"
    if ($conn) {
        $pids = $conn | Select-Object -ExpandProperty OwningProcess -Unique
        foreach ($p in $pids) {
            Write-Host "    -> Killing process (pid=$p) on port $port..." -ForegroundColor Yellow
            & taskkill /PID $p /T /F 2>$null | Out-Null
        }
        Start-Sleep 1
    }
}

function Stop-AllChildren {
    Write-Host ""
    Write-Host "  [STOP] Cleaning up..." -ForegroundColor Yellow
    foreach ($procId in $script:ChildPids) {
        try {
            $p = Get-Process -Id $procId -ErrorAction SilentlyContinue
            if ($p) {
                & taskkill /PID $procId /T /F 2>$null | Out-Null
                Write-Host "    killed pid=$procId" -ForegroundColor DarkGray
            }
        } catch {}
    }
    Write-Host "  [STOP] Done." -ForegroundColor Yellow
}

$null = Register-EngineEvent -SourceIdentifier ([System.Management.Automation.PsEngineEvent]::Exiting) -Action {
    Stop-AllChildren
}

function Get-LanIP {
    try {
        $route = Get-NetRoute -AddressFamily IPv4 -DestinationPrefix "0.0.0.0/0" -ErrorAction SilentlyContinue |
            Sort-Object -Property RouteMetric,InterfaceMetric | Select-Object -First 1
        if ($route) {
            $ip = (Get-NetIPAddress -AddressFamily IPv4 -InterfaceIndex $route.InterfaceIndex -ErrorAction SilentlyContinue |
                Where-Object { $_.IPAddress -ne "127.0.0.1" -and $_.IPAddress -notmatch "^169\.254\." } |
                Select-Object -First 1).IPAddress
            if ($ip) { return $ip }
        }
    } catch {}
    return $null
}

# ============================================================
Write-Host ""
Write-Host "  ============================================" -ForegroundColor Magenta
Write-Host "     AI Drama - Development Mode" -ForegroundColor Magenta
Write-Host "  ============================================" -ForegroundColor Magenta
Write-Host ""

if (-not (Test-Cmd "node")) {
    Write-Host "  [X] Node.js not found!" -ForegroundColor Red
    Read-Host "Enter to exit"; exit 1
}

# ---------- PostgreSQL ----------
Write-Host "  [1/6] PostgreSQL..." -ForegroundColor White
if (Test-Port 5432) {
    Write-Host "    -> Already running" -ForegroundColor Green
} else {
    $svc = Get-Service "postgresql-x64-16" -ErrorAction SilentlyContinue
    if ($svc -and $svc.Status -ne "Running") {
        Start-Service "postgresql-x64-16" -ErrorAction SilentlyContinue
        Start-Sleep 3
    }
    if (Test-Port 5432) {
        Write-Host "    -> Started" -ForegroundColor Green
    } else {
        Write-Host "    -> PostgreSQL not available!" -ForegroundColor Red
    }
}

# Sidecars (Whisper / IndexTTS / IOPaint) run independently of this window so they
# persist across backend/frontend restarts (no reloading heavy models every time).
# Only backend+frontend below are tracked children that stop when this window closes.

# ---------- Whisper STT (own window) ----------
Write-Host "  [2/6] Whisper STT..." -ForegroundColor White
if (Test-Port 8500) {
    Write-Host "    -> Already running (skip)" -ForegroundColor Green
} elseif (-not (Test-Cmd "python")) {
    Write-Host "    -> python not found, skip" -ForegroundColor Yellow
} else {
    $whScript = Join-Path $ROOT "whisper-server.py"
    $whModel  = Join-Path $ROOT ".models\Systran\faster-whisper-large-v3"
    if ((Test-Path $whScript) -and (Test-Path $whModel)) {
        $whCmd = "`$env:WHISPER_MODEL_DIR='$whModel'; `$env:WHISPER_DEVICE='auto'; `$env:WHISPER_PORT='8500'; cd '$ROOT'; python whisper-server.py"
        Start-Process -FilePath "powershell" -ArgumentList @("-NoExit", "-Command", $whCmd)
        Write-Host "    -> Starting in its own window (model load ~30s)" -ForegroundColor Green
    } else {
        Write-Host "    -> script/model missing, skip" -ForegroundColor Yellow
    }
}

# ---------- IndexTTS-2 voice clone (own window) ----------
Write-Host "  [3/6] IndexTTS-2 (Voice Clone)..." -ForegroundColor White
if (Test-Port 8501) {
    Write-Host "    -> Already running (skip)" -ForegroundColor Green
} else {
    $ttsDir = Join-Path $ROOT "index-tts"
    $ttsServer = Join-Path $ttsDir "server.py"
    if (Test-Path $ttsServer) {
        $ttsModel = Join-Path $ROOT ".models\IndexTeam\IndexTTS-2"
        $ttsPy = Join-Path $ttsDir ".venv\Scripts\python.exe"
        if (-not (Test-Path $ttsPy)) { $ttsPy = "python" }
        # Clear machine-wide PYTHONPATH (D:\PythonPackages) so the venv's own torch
        # is used; otherwise torchaudio mismatches the global torch (WinError 127).
        $ttsCmd = "`$env:PYTHONPATH=''; `$env:HF_ENDPOINT='https://hf-mirror.com'; `$env:INDEXTTS_FP16='1'; `$env:INDEXTTS_PORT='8501'; `$env:INDEXTTS_MODEL_DIR='$ttsModel'; cd '$ttsDir'; & '$ttsPy' server.py"
        Start-Process -FilePath "powershell" -ArgumentList @("-NoExit", "-Command", $ttsCmd)
        Write-Host "    -> Starting in its own window" -ForegroundColor Green
    } else {
        Write-Host "    -> server.py missing, skip" -ForegroundColor Yellow
    }
}

# ---------- IOPaint sidecar (Docker GPU container) ----------
Write-Host "  [4/6] IOPaint (Docker GPU)..." -ForegroundColor White
if (Test-Port 8080) {
    Write-Host "    -> Already running (skip)" -ForegroundColor Green
} elseif (-not (Test-Cmd "docker")) {
    Write-Host "    -> docker not found, skip (erase/super-res disabled)" -ForegroundColor Yellow
} else {
    & docker info 2>$null | Out-Null
    if ($LASTEXITCODE -ne 0) {
        Write-Host "    -> Docker engine not running, skip (start Docker Desktop)" -ForegroundColor Yellow
    } else {
        & docker compose -f (Join-Path $ROOT "docker-compose.iopaint.yml") up -d 2>&1 | Out-Null
        if ($LASTEXITCODE -eq 0) {
            Write-Host "    -> Container starting on GPU" -ForegroundColor Green
        } else {
            Write-Host "    -> docker compose failed (docker compose -f docker-compose.iopaint.yml logs)" -ForegroundColor Red
        }
    }
}

# ---------- Backend (dev mode with --watch) ----------
Write-Host "  [5/6] Backend (NestJS dev mode)..." -ForegroundColor White
$backendProc = $null
if (Test-Port 4000) {
    Write-Host "    -> Port 4000 in use, freeing..." -ForegroundColor Yellow
    Free-Port 4000
}
$backendDir = Join-Path $ROOT "backend"
if (-not (Test-Path (Join-Path $backendDir "node_modules"))) {
    Write-Host "    -> Running pnpm install..." -ForegroundColor Yellow
    Push-Location $ROOT; corepack enable 2>$null; pnpm install; Pop-Location
}
$nestCli = Join-Path $backendDir "node_modules\.bin\nest.cmd"
$nodePath = (Get-Command node -ErrorAction SilentlyContinue).Source
if ((Test-Path $nestCli) -and $nodePath) {
    $psi = New-Object System.Diagnostics.ProcessStartInfo
    $psi.FileName = "cmd.exe"
    $psi.Arguments = "/c `"$nestCli`" start --watch"
    $psi.WorkingDirectory = $backendDir
    $psi.UseShellExecute = $false
    $psi.RedirectStandardOutput = $true
    $psi.RedirectStandardError = $true
    $psi.CreateNoWindow = $true
    try { $psi.StandardOutputEncoding = [System.Text.Encoding]::UTF8 } catch {}
    try { $psi.StandardErrorEncoding  = [System.Text.Encoding]::UTF8 } catch {}

    $backendProc = New-Object System.Diagnostics.Process
    $backendProc.StartInfo = $psi
    $backendProc.EnableRaisingEvents = $true

    $outAction = {
        if ($null -ne $EventArgs.Data) {
            $line = $EventArgs.Data -replace "`e\[[\d;]*m", '' -replace '\x1b\[[\d;]*m', ''
            $col = 'Gray'
            if ($line -match 'ERROR|Error:|Exception|failed') { $col = 'Red' }
            elseif ($line -match 'WARN|Warning') { $col = 'Yellow' }
            elseif ($line -match 'successfully started|running on|Found 0 errors') { $col = 'Green' }
            Write-Host "[BE] " -ForegroundColor Cyan -NoNewline
            Write-Host $line -ForegroundColor $col
        }
    }
    Register-ObjectEvent -InputObject $backendProc -EventName OutputDataReceived -Action $outAction | Out-Null
    Register-ObjectEvent -InputObject $backendProc -EventName ErrorDataReceived  -Action $outAction | Out-Null
    $null = $backendProc.Start()
    $backendProc.BeginOutputReadLine()
    $backendProc.BeginErrorReadLine()
    $script:ChildPids += $backendProc.Id
    Write-Host "    -> Starting (pid=$($backendProc.Id), watch mode)" -ForegroundColor Green
} else {
    Write-Host "    -> nest CLI not found, run pnpm install in project root" -ForegroundColor Red
}

# ---------- Frontend (dev mode) ----------
Write-Host "  [6/6] Frontend (Next.js dev mode)..." -ForegroundColor White
$frontendProc = $null
if (Test-Port 3000) {
    Write-Host "    -> Port 3000 in use, freeing..." -ForegroundColor Yellow
    Free-Port 3000
}
$frontendDir = Join-Path $ROOT "frontend"
if (-not (Test-Path (Join-Path $frontendDir "node_modules"))) {
    Write-Host "    -> Running pnpm install..." -ForegroundColor Yellow
    Push-Location $ROOT; corepack enable 2>$null; pnpm install; Pop-Location
}
$nextCli = Join-Path $frontendDir "node_modules\next\dist\bin\next"
if (Test-Path $nextCli) {
    $nodePath = (Get-Command node -ErrorAction SilentlyContinue).Source
    $psi2 = New-Object System.Diagnostics.ProcessStartInfo
    $psi2.FileName = $nodePath
    $psi2.Arguments = "`"$nextCli`" dev -p 3000"
    $psi2.WorkingDirectory = $frontendDir
    $psi2.UseShellExecute = $false
    $psi2.RedirectStandardOutput = $true
    $psi2.RedirectStandardError = $true
    $psi2.CreateNoWindow = $true
    try { $psi2.StandardOutputEncoding = [System.Text.Encoding]::UTF8 } catch {}
    try { $psi2.StandardErrorEncoding  = [System.Text.Encoding]::UTF8 } catch {}

    $frontendProc = New-Object System.Diagnostics.Process
    $frontendProc.StartInfo = $psi2
    $frontendProc.EnableRaisingEvents = $true

    $outAction2 = {
        if ($null -ne $EventArgs.Data) {
            $line = $EventArgs.Data -replace "`e\[[\d;]*m", '' -replace '\x1b\[[\d;]*m', ''
            $col = 'Gray'
            if ($line -match 'ERROR|Error:|failed') { $col = 'Red' }
            elseif ($line -match 'WARN|Warning') { $col = 'Yellow' }
            elseif ($line -match 'Ready in|compiled|started') { $col = 'Green' }
            Write-Host "[FE] " -ForegroundColor Green -NoNewline
            Write-Host $line -ForegroundColor $col
        }
    }
    Register-ObjectEvent -InputObject $frontendProc -EventName OutputDataReceived -Action $outAction2 | Out-Null
    Register-ObjectEvent -InputObject $frontendProc -EventName ErrorDataReceived  -Action $outAction2 | Out-Null
    $null = $frontendProc.Start()
    $frontendProc.BeginOutputReadLine()
    $frontendProc.BeginErrorReadLine()
    $script:ChildPids += $frontendProc.Id
    Write-Host "    -> Starting (pid=$($frontendProc.Id), dev mode)" -ForegroundColor Green
} else {
    Write-Host "    -> next CLI not found, run pnpm install in project root" -ForegroundColor Red
}

# ---------- Wait & show status ----------
Write-Host ""
Write-Host "  Waiting for services..." -ForegroundColor DarkGray
for ($i = 0; $i -lt 30; $i++) {
    Start-Sleep 2
    if ((Test-Port 3000) -and (Test-Port 4000)) { break }
}

$lanIP = Get-LanIP
$feOk = Test-Port 3000
$beOk = Test-Port 4000

Write-Host ""
Write-Host "  ============================================" -ForegroundColor Magenta
Write-Host "     Dev Mode Status" -ForegroundColor Magenta
Write-Host "  ============================================" -ForegroundColor Magenta
Write-Host ""
function Tag($ok) { if ($ok) { return "[OK]" } else { return "[..]" } }
function Col($ok) { if ($ok) { return "Green" } else { return "Yellow" } }
$whOk = Test-Port 8500; $ttsOk = Test-Port 8501; $ioOk = Test-Port 8080; $pgOk = Test-Port 5432
Write-Host "  Frontend   : $(Tag $feOk)  http://localhost:3000  (dev, hot reload)" -ForegroundColor (Col $feOk)
Write-Host "  Backend    : $(Tag $beOk)  http://localhost:4000  (watch mode)" -ForegroundColor (Col $beOk)
Write-Host "  Whisper    : $(Tag $whOk)  http://localhost:8500" -ForegroundColor (Col $whOk)
Write-Host "  IndexTTS   : $(Tag $ttsOk)  http://localhost:8501" -ForegroundColor (Col $ttsOk)
Write-Host "  IOPaint    : $(Tag $ioOk)  http://localhost:8080  (Docker GPU)" -ForegroundColor (Col $ioOk)
Write-Host "  PostgreSQL : $(Tag $pgOk)  localhost:5432" -ForegroundColor (Col $pgOk)
if ($lanIP) {
    Write-Host "  LAN URL  :       http://${lanIP}:3000" -ForegroundColor Yellow
}
Write-Host ""
Write-Host "  Code changes auto-reload. Keep this window open." -ForegroundColor DarkGray
Write-Host "  Close window/Ctrl+C stops backend+frontend. Sidecars (Whisper/TTS/IOPaint) keep running." -ForegroundColor Yellow
Write-Host ""

if ($feOk) {
    $Host.UI.RawUI.WindowTitle = "AI Drama - Dev Mode Running"
    Start-Process "http://localhost:3000"
} else {
    $Host.UI.RawUI.WindowTitle = "AI Drama - Dev Mode (loading...)"
}

try {
    while ($true) {
        Start-Sleep -Milliseconds 500
        $alive = $false
        foreach ($p in @($backendProc, $frontendProc)) {
            if ($p -and -not $p.HasExited) { $alive = $true }
        }
        if (-not $alive) {
            Write-Host "  [!] All processes exited." -ForegroundColor Red
            break
        }
    }
} finally {
    Stop-AllChildren
    Write-Host "  Bye." -ForegroundColor Cyan
    Start-Sleep 2
}
