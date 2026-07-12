# ============================================================
#  AI Drama Platform - Foreground Launcher (Standard Mode)
#  - 前台运行：日志合并在当前窗口
#  - 关窗即停：关闭终端窗口，所有子进程随之消亡
#  - Ctrl+C：触发优雅清理
# ============================================================

param(
    [switch]$SkipWhisper,
    [switch]$Full
)

$ErrorActionPreference = "Continue"

# Ensure UTF-8 output so Chinese text displays correctly in the console
try {
    [Console]::OutputEncoding = [System.Text.Encoding]::UTF8
    $OutputEncoding = [System.Text.Encoding]::UTF8
} catch {}

$Host.UI.RawUI.WindowTitle = "AI Drama Platform - Starting (Standard)..."

$ROOT = Split-Path -Parent $MyInvocation.MyCommand.Path
$LOG_DIR = Join-Path $ROOT ".logs"
if (-not (Test-Path $LOG_DIR)) { New-Item -ItemType Directory -Path $LOG_DIR | Out-Null }

# 全局：所有子进程 PID，用于退出时清理
$script:ChildPids = @()

function Test-Cmd($cmd) { return [bool](Get-Command $cmd -ErrorAction SilentlyContinue) }
function Test-Port($port) { return [bool](Get-NetTCPConnection -LocalPort $port -ErrorAction SilentlyContinue | Where-Object State -eq "Listen") }

function Free-Port($port) {
    $conn = Get-NetTCPConnection -LocalPort $port -ErrorAction SilentlyContinue | Where-Object State -eq "Listen"
    if ($conn) {
        $pids = $conn | Select-Object -ExpandProperty OwningProcess -Unique
        foreach ($p in $pids) {
            Write-Host "        -> Killing process (pid=$p) on port $port..." -ForegroundColor Yellow
            & taskkill /PID $p /T /F 2>$null | Out-Null
        }
        Start-Sleep 1
    }
}

function Get-LanIP {
    # 1) Prefer the interface that owns the default route (real LAN NIC)
    try {
        $route = Get-NetRoute -AddressFamily IPv4 -DestinationPrefix "0.0.0.0/0" -ErrorAction SilentlyContinue |
            Sort-Object -Property RouteMetric,InterfaceMetric |
            Select-Object -First 1
        if ($route) {
            $ip = (Get-NetIPAddress -AddressFamily IPv4 -InterfaceIndex $route.InterfaceIndex -ErrorAction SilentlyContinue |
                Where-Object {
                    $_.IPAddress -ne "127.0.0.1" -and
                    $_.IPAddress -notmatch "^169\.254\." -and
                    $_.IPAddress -notmatch "^172\.(1[6-9]|2[0-9]|3[0-1])\." # usually virtual adapters
                } |
                Select-Object -First 1).IPAddress
            if ($ip) { return $ip }
        }
    } catch {}

    # 2) Fallback: any non-loopback, non-APIPA IPv4 on active physical adapters
    try {
        $activeIf = Get-NetAdapter -Physical -ErrorAction SilentlyContinue |
            Where-Object { $_.Status -eq "Up" } |
            Select-Object -ExpandProperty ifIndex
        $ip = (Get-NetIPAddress -AddressFamily IPv4 -ErrorAction SilentlyContinue |
            Where-Object {
                $_.IPAddress -ne "127.0.0.1" -and
                $_.IPAddress -notmatch "^169\.254\." -and
                ($activeIf -contains $_.InterfaceIndex)
            } |
            Select-Object -First 1).IPAddress
        if ($ip) { return $ip }
    } catch {}

    return $null
}

function Write-Banner($text, $color = "Cyan") {
    Write-Host ""
    Write-Host "  ============================================" -ForegroundColor $color
    Write-Host "     $text" -ForegroundColor $color
    Write-Host "  ============================================" -ForegroundColor $color
    Write-Host ""
}

# ---------- 优雅清理：杀掉所有子进程及其后代 ----------
function Stop-AllChildren {
    Write-Host ""
    Write-Host "  [STOP] Cleaning up child processes..." -ForegroundColor Yellow
    foreach ($procId in $script:ChildPids) {
        try {
            $p = Get-Process -Id $procId -ErrorAction SilentlyContinue
            if ($p) {
                # /T 杀子孙，/F 强制
                & taskkill /PID $procId /T /F 2>$null | Out-Null
                Write-Host "         killed pid=$procId" -ForegroundColor DarkGray
            }
        } catch {}
    }
    Write-Host "  [STOP] Done." -ForegroundColor Yellow
}

# 注册：PowerShell 退出时（包括 Ctrl+C、关窗）触发清理
$null = Register-EngineEvent -SourceIdentifier ([System.Management.Automation.PsEngineEvent]::Exiting) -Action {
    Stop-AllChildren
}

# ---------- 启动一个服务（前台子进程 + 输出带前缀的日志） ----------
function Quote-Arg($a) {
    if ($a -match '\s' -and $a -notmatch '^".*"$') { return '"' + $a + '"' }
    return $a
}

function Start-Service-Foreground {
    param(
        [string]$Tag,          # 日志前缀，如 BE / FE / WH
        [string]$Color,        # 前缀颜色
        [string]$WorkDir,      # 工作目录
        [string]$Exe,          # 可执行文件
        [string[]]$ExeArgs,    # 启动参数
        [string]$LogFile,      # 日志文件路径
        [bool]$VerboseMode = $false   # 是否显示全部日志
    )

    $argString = ($ExeArgs | ForEach-Object { Quote-Arg $_ }) -join ' '

    # Resolve exe to full path for reliability
    $resolvedExe = $Exe
    $cmdInfo = Get-Command $Exe -ErrorAction SilentlyContinue
    if ($cmdInfo) { $resolvedExe = $cmdInfo.Source }

    # Validate arguments are not empty (prevents node from entering REPL mode)
    if (-not $argString -or $argString.Trim() -eq '') {
        Write-Host "        [!] ERROR: Empty arguments for $Tag - ExeArgs was null/empty" -ForegroundColor Red
        return $null
    }

    # Log the exact command for debugging
    try { Add-Content -Path $LogFile -Value "[$Tag] === START: $resolvedExe $argString (cwd=$WorkDir) ===" -ErrorAction SilentlyContinue } catch {}

    $psi = New-Object System.Diagnostics.ProcessStartInfo
    $psi.FileName = $resolvedExe
    $psi.Arguments = $argString
    $psi.WorkingDirectory = $WorkDir
    $psi.UseShellExecute = $false
    $psi.RedirectStandardOutput = $true
    $psi.RedirectStandardError = $true
    $psi.CreateNoWindow = $true
    try { $psi.StandardOutputEncoding = [System.Text.Encoding]::UTF8 } catch {}
    try { $psi.StandardErrorEncoding  = [System.Text.Encoding]::UTF8 } catch {}

    $proc = New-Object System.Diagnostics.Process
    $proc.StartInfo = $psi
    $proc.EnableRaisingEvents = $true

    # stdout/stderr 转发到控制台 + 写完整日志到文件
    # 控制台默认开启智能过滤，只显示关键信息；文件里保留全部日志便于事后查
    $outAction = {
        if ($null -ne $EventArgs.Data) {
            $rawLine = $EventArgs.Data
            $tag = $Event.MessageData.Tag
            $col = $Event.MessageData.Color
            $log = $Event.MessageData.LogFile
            $verb = $Event.MessageData.Verbose

            # 完整原文落盘
            try { Add-Content -Path $log -Value "[$tag] $rawLine" -ErrorAction SilentlyContinue } catch {}

            # 去掉 ANSI 颜色码
            $cleanLine = $rawLine -replace "`e\[[\d;]*m", '' -replace '\x1b\[[\d;]*m', ''

            # Smart filtering: hide noisy logs by default.
            if (-not $verb) {
                $noisePatterns = @(
                    '^\s*query: ',
                    '\[InstanceLoader\]',
                    '\[RouterExplorer\] Mapped \{',
                    '\[RoutesResolver\]',
                    '\[WebSocketsController\] .* subscribed',
                    'DeprecationWarning: Calling client',
                    'Use `node --trace-deprecation',
                    '\[NestFactory\] Starting Nest',
                    'GET /health HTTP'
                )
                foreach ($p in $noisePatterns) {
                    if ($cleanLine -match $p) { return }
                }
            }

            # 关键行做高亮（按内容判断颜色）
            $lineColor = 'Gray'
            $isImportant = $false
            if ($cleanLine -match 'ERROR|Error:|Exception|failed|FATAL') {
                $lineColor = 'Red'; $isImportant = $true
            } elseif ($cleanLine -match 'WARN|Warning|deprecated') {
                $lineColor = 'Yellow'
            } elseif ($cleanLine -match 'successfully started|running on|Ready in|Compiled|Found 0 errors') {
                $lineColor = 'Green'; $isImportant = $true
            } elseif ($cleanLine -match '(GET|POST|PUT|DELETE|PATCH)\s+/') {
                $lineColor = 'Cyan'
            }

            Write-Host "[$tag] " -ForegroundColor $col -NoNewline
            Write-Host $cleanLine -ForegroundColor $lineColor
        }
    }
    $msgData = [PSCustomObject]@{
        Tag     = $Tag
        Color   = $Color
        LogFile = $LogFile
        Verbose = $VerboseMode
    }
    Register-ObjectEvent -InputObject $proc -EventName OutputDataReceived -Action $outAction -MessageData $msgData | Out-Null
    Register-ObjectEvent -InputObject $proc -EventName ErrorDataReceived  -Action $outAction -MessageData $msgData | Out-Null

    $null = $proc.Start()
    $proc.BeginOutputReadLine()
    $proc.BeginErrorReadLine()

    $script:ChildPids += $proc.Id

    # Quick sanity check: if the process exits within 2s, something is wrong
    Start-Sleep -Milliseconds 2000
    if ($proc.HasExited) {
        Write-Host "        [!] Process exited immediately (code=$($proc.ExitCode)). Command: $resolvedExe $argString" -ForegroundColor Red
    }

    return $proc
}

# ============================================================
#  Pre-flight checks
# ============================================================
Write-Banner "AI Drama - Standard Launcher"

if (-not (Test-Cmd "node"))   { Write-Host "  [X] Node.js not found!" -ForegroundColor Red; Read-Host "Enter to exit"; exit 1 }
if (-not (Test-Cmd "python")) { Write-Host "  [!] Python not found, Whisper will be skipped" -ForegroundColor Yellow; $SkipWhisper = $true }

# ---------- Step 1: PostgreSQL (native service) ----------
Write-Host "  [1/6] PostgreSQL..." -ForegroundColor White
if (Test-Port 5432) {
    Write-Host "        -> Already running" -ForegroundColor Green
} else {
    $svc = Get-Service "postgresql-x64-16" -ErrorAction SilentlyContinue
    if ($svc -and $svc.Status -ne "Running") {
        Start-Service "postgresql-x64-16" -ErrorAction SilentlyContinue
        Start-Sleep 3
    }
    if (Test-Port 5432) {
        Write-Host "        -> Started" -ForegroundColor Green
    } else {
        Write-Host "        -> PostgreSQL not available! Backend will not start." -ForegroundColor Red
    }
}

# ---------- Step 2: Whisper (optional, runs in background like before) ----------
$whisperProc = $null
if (-not $SkipWhisper) {
    Write-Host "  [2/6] Whisper STT..." -ForegroundColor White
    if (Test-Port 8500) {
        Write-Host "        -> Already running (skip)" -ForegroundColor Green
    } else {
        $whisperScript = Join-Path $ROOT "whisper-server.py"
        $modelDir = Join-Path $ROOT ".models\Systran\faster-whisper-large-v3"
        if (-not (Test-Path $whisperScript)) {
            Write-Host "        -> whisper-server.py not found, skipping" -ForegroundColor Yellow
        } elseif (-not (Test-Path $modelDir)) {
            Write-Host "        -> Model not found, skipping" -ForegroundColor Yellow
        } else {
            $env:WHISPER_MODEL_DIR = $modelDir
            $env:WHISPER_DEVICE = "auto"
            $env:WHISPER_PORT = "8500"
            $whisperProc = Start-Service-Foreground -Tag "WH" -Color "Magenta" `
                -WorkDir $ROOT -Exe "python" -ExeArgs @($whisperScript) `
                -LogFile (Join-Path $LOG_DIR "whisper.log") `
                -VerboseMode $Full
            Write-Host "        -> Starting (pid=$($whisperProc.Id))" -ForegroundColor Green
        }
    }
} else {
    Write-Host "  [2/6] Whisper - SKIP" -ForegroundColor DarkGray
}

# ---------- Step 3: IndexTTS-2 (voice cloning, optional) ----------
$indexttsProc = $null
Write-Host "  [3/6] IndexTTS-2 (Voice Clone)..." -ForegroundColor White
if (Test-Port 8501) {
    Write-Host "        -> Already running (skip)" -ForegroundColor Green
} else {
    $indexttsDir = Join-Path $ROOT "index-tts"
    $indexttsServer = Join-Path $indexttsDir "server.py"
    if (-not (Test-Path $indexttsServer)) {
        Write-Host "        -> index-tts/server.py not found, skipping" -ForegroundColor Yellow
    } else {
        $env:HF_ENDPOINT = "https://hf-mirror.com"
        $env:INDEXTTS_FP16 = "1"
        $env:INDEXTTS_PORT = "8501"
        $env:INDEXTTS_MODEL_DIR = Join-Path $ROOT ".models\IndexTeam\IndexTTS-2"
        # Clear the machine-wide PYTHONPATH (D:\PythonPackages) so the venv's own
        # torch is used, not the global one — otherwise torchaudio mismatches and
        # fails with WinError 127. (Whisper above already launched, unaffected.)
        $env:PYTHONPATH = ""
        $uvExe = Join-Path $indexttsDir ".venv\Scripts\python.exe"
        if (-not (Test-Path $uvExe)) {
            $uvExe = "python"
        }
        $indexttsProc = Start-Service-Foreground -Tag "TTS" -Color "Yellow" `
            -WorkDir $indexttsDir -Exe $uvExe -ExeArgs @($indexttsServer) `
            -LogFile (Join-Path $LOG_DIR "indextts.log") `
            -VerboseMode $Full
        Write-Host "        -> Starting (pid=$($indexttsProc.Id))" -ForegroundColor Green
    }
}

# ---------- Step 4: IOPaint sidecar (Docker GPU container) ----------
# LaMa erase + RealESRGAN super-res. Detached + restart:unless-stopped, so it is
# NOT a tracked child process and survives closing this window (managed by Docker).
Write-Host "  [4/6] IOPaint (Docker GPU)..." -ForegroundColor White
if (Test-Port 8080) {
    Write-Host "        -> Already running (skip)" -ForegroundColor Green
} elseif (-not (Test-Cmd "docker")) {
    Write-Host "        -> docker not found, skipping (erase/super-res disabled)" -ForegroundColor Yellow
} else {
    & docker info 2>$null | Out-Null
    if ($LASTEXITCODE -ne 0) {
        Write-Host "        -> Docker engine not running, skipping (start Docker Desktop)" -ForegroundColor Yellow
    } else {
        $composeFile = Join-Path $ROOT "docker-compose.iopaint.yml"
        Write-Host "        -> docker compose up -d" -ForegroundColor DarkGray
        & docker compose -f $composeFile up -d 2>&1 | Out-Null
        if ($LASTEXITCODE -eq 0) {
            Write-Host "        -> Container starting (loads models on GPU)" -ForegroundColor Green
        } else {
            Write-Host "        -> docker compose failed (see: docker compose -f docker-compose.iopaint.yml logs)" -ForegroundColor Red
        }
    }
}

# ---------- Step 5: Backend (NestJS, standard mode) ----------
Write-Host "  [5/6] Backend (NestJS, standard)..." -ForegroundColor White
$backendProc = $null
if (Test-Port 4000) {
    Write-Host "        -> Port 4000 in use, freeing..." -ForegroundColor Yellow
    Free-Port 4000
}
if (Test-Port 4000) {
    Write-Host "        -> Port 4000 still in use, cannot start!" -ForegroundColor Red
} elseif (-not (Test-Port 5432)) {
    Write-Host "        -> SKIP: PostgreSQL not available" -ForegroundColor Red
} else {
    $backendDir = Join-Path $ROOT "backend"
    $backendDistMain = Join-Path $backendDir "dist\main.js"
    if (-not (Test-Path (Join-Path $backendDir "node_modules"))) {
        Write-Host "        -> Running pnpm install (first time)..." -ForegroundColor Yellow
        Push-Location $ROOT
        corepack enable 2>$null
        pnpm install
        Pop-Location
    }
    Write-Host "        -> Building backend (standard mode)..." -ForegroundColor DarkGray
    Push-Location $ROOT
    pnpm --filter backend build
    Pop-Location
    if (-not (Test-Path $backendDistMain)) {
        Write-Host "        -> Build failed: dist/main.js not found" -ForegroundColor Red
    } else {
    $backendProc = Start-Service-Foreground -Tag "BE" -Color "Cyan" `
        -WorkDir $backendDir -Exe "node" -ExeArgs @("dist/main.js") `
        -LogFile (Join-Path $LOG_DIR "backend.log") `
        -VerboseMode $Full
    Write-Host "        -> Starting (pid=$($backendProc.Id))" -ForegroundColor Green
    }
}

# ---------- Step 6: Frontend (Next.js, standard mode) ----------
Write-Host "  [6/6] Frontend (Next.js, standard)..." -ForegroundColor White
$frontendProc = $null
if (Test-Port 3000) {
    Write-Host "        -> Port 3000 in use, freeing..." -ForegroundColor Yellow
    Free-Port 3000
}
if (Test-Port 3000) {
    Write-Host "        -> Port 3000 still in use, cannot start!" -ForegroundColor Red
} else {
    $frontendDir = Join-Path $ROOT "frontend"
    $nextCli = Join-Path $frontendDir "node_modules\next\dist\bin\next"
    $frontendBuildId = Join-Path $frontendDir ".next\BUILD_ID"
    if (-not (Test-Path $nextCli)) {
        Write-Host "        -> Running pnpm install (first time)..." -ForegroundColor Yellow
        Push-Location $ROOT
        corepack enable 2>$null
        pnpm install
        Pop-Location
    }
    Write-Host "        -> Building frontend (standard mode)..." -ForegroundColor DarkGray
    Push-Location $ROOT
    pnpm --filter frontend build
    Pop-Location
    if (-not (Test-Path $frontendBuildId)) {
        Write-Host "        -> Build failed: .next/BUILD_ID not found" -ForegroundColor Red
    } else {
    $frontendProc = Start-Service-Foreground -Tag "FE" -Color "Green" `
        -WorkDir $frontendDir -Exe "node" -ExeArgs @($nextCli, "start", "-p", "3000") `
        -LogFile (Join-Path $LOG_DIR "frontend.log") `
        -VerboseMode $Full
    Write-Host "        -> Starting (pid=$($frontendProc.Id))" -ForegroundColor Green
    }
}

# ---------- 等待就绪并显示访问地址 ----------
Write-Host ""
Write-Host "  Waiting for services to be ready..." -ForegroundColor DarkGray
for ($i = 0; $i -lt 45; $i++) {
    Start-Sleep 2
    if ((Test-Port 3000) -and ((Test-Port 4000) -or (-not (Test-Port 5432)))) { break }
}

$lanIP = Get-LanIP
$feOk = Test-Port 3000
$beOk = Test-Port 4000
$whOk = Test-Port 8500
$ttsOk = Test-Port 8501
$ioOk = Test-Port 8080
$pgOk = Test-Port 5432

# 服务进程仍在运行但端口未开 = 加载中（如 TTS 模型加载需时较长）
function Get-ServiceStatus($portOk, $proc) {
    if ($portOk) { return @{ Tag = '[OK]'; Color = 'Green' } }
    if ($proc -and -not $proc.HasExited) { return @{ Tag = '[..]'; Color = 'Yellow' } }
    return @{ Tag = '[XX]'; Color = 'Red' }
}

$feStat  = Get-ServiceStatus $feOk  $frontendProc
$beStat  = Get-ServiceStatus $beOk  $backendProc
$whStat  = Get-ServiceStatus $whOk  $whisperProc
$ttsStat = Get-ServiceStatus $ttsOk $indexttsProc
# IOPaint is a detached Docker container (not a tracked child process).
$ioStat  = if ($ioOk) { @{ Tag='[OK]'; Color='Green' } } else { @{ Tag='[..]'; Color='Yellow' } }
$pgStat  = if ($pgOk) { @{ Tag='[OK]'; Color='Green' } } else { @{ Tag='[XX]'; Color='Red' } }

Write-Banner "Status"
Write-Host "  Frontend   : $($feStat.Tag)  http://localhost:3000"  -ForegroundColor $feStat.Color
Write-Host "  Backend    : $($beStat.Tag)  http://localhost:4000"  -ForegroundColor $beStat.Color
Write-Host "  Whisper    : $($whStat.Tag)  http://localhost:8500"  -ForegroundColor $whStat.Color
Write-Host "  IndexTTS   : $($ttsStat.Tag)  http://localhost:8501" -ForegroundColor $ttsStat.Color
Write-Host "  IOPaint    : $($ioStat.Tag)  http://localhost:8080"  -ForegroundColor $ioStat.Color
Write-Host "  PostgreSQL : $($pgStat.Tag)  localhost:5432"          -ForegroundColor $pgStat.Color
if ($lanIP) {
    Write-Host ""
    $lanUrl = "http://${lanIP}:3000"
    Write-Host "  LAN URL    :  $lanUrl" -ForegroundColor Yellow
    Write-Host "  同事访问地址:  $lanUrl" -ForegroundColor Magenta
    try {
        Set-Clipboard -Value $lanUrl
        Write-Host "  (已复制到剪贴板，可直接粘贴给同事)" -ForegroundColor DarkGray
    } catch {}
}
Write-Host ""
Write-Host "  Full logs are saved to: $LOG_DIR" -ForegroundColor DarkGray
if (-not $Full) {
    Write-Host "  (Console shows only key info. Use -Full to see all logs.)" -ForegroundColor DarkGray
}
Write-Host ""
Write-Host "  >>> Keep this window OPEN <<<" -ForegroundColor Yellow
Write-Host "  Close window or press Ctrl+C to stop all services." -ForegroundColor Yellow
Write-Host ""

if ($feOk) {
    $Host.UI.RawUI.WindowTitle = "AI Drama Platform - Running (close to stop)"
    Start-Process "http://localhost:3000"
} else {
    $Host.UI.RawUI.WindowTitle = "AI Drama Platform - Failed"
}

# ============================================================
#  主等待循环：持续转发日志，监控子进程
#  - 关闭窗口 → PowerShell 进程死亡 → 触发 Exiting 事件 → Stop-AllChildren
#  - Ctrl+C → 同上
#  - 子进程意外退出 → 跳出循环 → 触发清理
# ============================================================
try {
    while ($true) {
        Start-Sleep -Milliseconds 500
        # Check if we have any managed child processes
        $hasChildren = $false
        $alive = $false
        foreach ($p in @($backendProc, $frontendProc, $whisperProc, $indexttsProc)) {
            if ($p) {
                $hasChildren = $true
                if (-not $p.HasExited) { $alive = $true }
            }
        }
        # If we started child processes and all have exited, stop
        if ($hasChildren -and -not $alive) {
            Write-Host ""
            Write-Host "  [!] All child processes have exited." -ForegroundColor Red
            break
        }
        # If no child processes were started (ports already in use), keep window open
        if (-not $hasChildren) {
            # Services are running externally, just keep monitoring ports
            $stillRunning = (Test-Port 4000) -or (Test-Port 3000)
            if (-not $stillRunning) {
                Write-Host ""
                Write-Host "  [!] Services are no longer available." -ForegroundColor Red
                break
            }
        }
    }
} finally {
    Stop-AllChildren
    Write-Host ""
    Write-Host "  Bye." -ForegroundColor Cyan
    Start-Sleep 2
}
