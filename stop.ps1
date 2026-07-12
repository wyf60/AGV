# ============================================================
#  AI Drama Platform - Force Stop (Cleanup)
#  - 兜底脚本：当 start.ps1 的窗口被强杀/蓝屏时，用这个清理残留
#  - 默认只清前端/后端
#  - -IncludeWhisper : 连 Whisper(8500) + IndexTTS(8501) 一起停
#  - -IncludeIOPaint : 连 IOPaint Docker 容器一起停（docker compose down）
# ============================================================

param(
    [switch]$IncludeWhisper,
    [switch]$IncludeIOPaint
)

$ErrorActionPreference = "Continue"

Write-Host ""
Write-Host "  ============================================" -ForegroundColor Yellow
Write-Host "     AI Drama - Force Stop" -ForegroundColor Yellow
Write-Host "  ============================================" -ForegroundColor Yellow
Write-Host ""

$killed = 0

# 1) 端口监听者（最精确）
$ports = @(3000, 4000)
if ($IncludeWhisper) { $ports += 8500; $ports += 8501 }
foreach ($port in $ports) {
    $portPids = Get-NetTCPConnection -LocalPort $port -ErrorAction SilentlyContinue |
                Where-Object State -eq "Listen" |
                Select-Object -ExpandProperty OwningProcess -Unique
    if ($portPids) {
        foreach ($procId in $portPids) {
            & taskkill /PID $procId /T /F 2>$null | Out-Null
            Write-Host "  [x] killed port $port -> pid=$procId" -ForegroundColor Red
            $killed++
        }
    }
}

# 2) 命令行匹配兜底（杀掉残留的父进程和孤儿进程）
$patterns = @(
    'nest.*start',         # @nestjs/cli watch 主进程
    'next.*dev',           # next.js dev server
    'next-server',         # next.js worker
    'start:dev',           # 通过包管理器启动的兜底匹配
    'npm.*run.*dev',
    'pnpm.*dev',
    'pnpm.*start:dev'
)
if ($IncludeWhisper) { $patterns += 'whisper-server\.py'; $patterns += 'index-tts.*server\.py' }

$procs = @()
$procs += Get-CimInstance Win32_Process -Filter "Name='node.exe'"     -ErrorAction SilentlyContinue
$procs += Get-CimInstance Win32_Process -Filter "Name='cmd.exe'"      -ErrorAction SilentlyContinue
$procs += Get-CimInstance Win32_Process -Filter "Name='python.exe'"   -ErrorAction SilentlyContinue
$procs += Get-CimInstance Win32_Process -Filter "Name='pythonw.exe'"  -ErrorAction SilentlyContinue
$procs += Get-CimInstance Win32_Process -Filter "Name='npm.cmd'"      -ErrorAction SilentlyContinue
$procs += Get-CimInstance Win32_Process -Filter "Name='pnpm.cmd'"     -ErrorAction SilentlyContinue

foreach ($p in $procs) {
    if (-not $p.CommandLine) { continue }
    foreach ($pat in $patterns) {
        if ($p.CommandLine -match $pat) {
            try {
                & taskkill /PID $p.ProcessId /T /F 2>$null | Out-Null
                Write-Host ("  [x] killed {0} pid={1} (pattern: {2})" -f $p.Name, $p.ProcessId, $pat) -ForegroundColor Red
                $killed++
            } catch {}
            break
        }
    }
}

Start-Sleep 1

# 2.5) IOPaint Docker container (optional)
if ($IncludeIOPaint) {
    $composeFile = Join-Path $PSScriptRoot "docker-compose.iopaint.yml"
    if ((Get-Command docker -ErrorAction SilentlyContinue) -and (Test-Path $composeFile)) {
        & docker compose -f $composeFile down 2>$null | Out-Null
        Write-Host "  [x] IOPaint container stopped (docker compose down)" -ForegroundColor Red
        $killed++
    }
}

# 3) 报告
Write-Host ""
Write-Host "  Stopped $killed process(es)." -ForegroundColor Green
Write-Host ""
Write-Host "  Port status:" -ForegroundColor DarkGray
foreach ($port in @(3000, 4000, 8500, 8501, 8080, 5432)) {
    $running = [bool](Get-NetTCPConnection -LocalPort $port -ErrorAction SilentlyContinue | Where-Object State -eq "Listen")
    $tag = if ($running) { "[RUNNING]" } else { "[stopped]" }
    $col = if ($running) { "Green" } else { "DarkGray" }
    Write-Host ("    Port {0,-5} : {1}" -f $port, $tag) -ForegroundColor $col
}
Write-Host ""
Write-Host "  PostgreSQL (5432) is a Windows service, left running." -ForegroundColor DarkGray
Write-Host ""
