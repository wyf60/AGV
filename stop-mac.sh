#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "$0")" && pwd)"
PID_DIR="$ROOT/.pids"
INCLUDE_WHISPER=0
INCLUDE_IOPAINT=0
INCLUDE_POSTGRES=0

for arg in "$@"; do
  case "$arg" in
    --include-whisper)
      INCLUDE_WHISPER=1
      ;;
    --include-iopaint)
      INCLUDE_IOPAINT=1
      ;;
    --include-postgres)
      INCLUDE_POSTGRES=1
      ;;
    --all)
      INCLUDE_WHISPER=1
      INCLUDE_IOPAINT=1
      INCLUDE_POSTGRES=1
      ;;
    -h|--help)
      echo "Usage: ./stop-mac.sh [--include-whisper] [--include-iopaint] [--include-postgres] [--all]"
      exit 0
      ;;
    *)
      echo "Unknown option: $arg"
      echo "Usage: ./stop-mac.sh [--include-whisper] [--include-iopaint] [--include-postgres] [--all]"
      exit 1
      ;;
  esac
done

stop_screen() {
  local name="$1"
  if command -v screen >/dev/null 2>&1; then
    screen -S "$name" -X quit >/dev/null 2>&1 || true
  fi
}

stop_pid_file() {
  local file="$1"
  local name="$2"

  if [ ! -f "$file" ]; then
    return
  fi

  local pid
  pid="$(cat "$file" 2>/dev/null || true)"
  if [ -n "$pid" ] && kill -0 "$pid" >/dev/null 2>&1; then
    echo "Stopping $name pid=$pid..."
    kill "$pid" >/dev/null 2>&1 || true
  fi
  rm -f "$file"
}

stop_port() {
  local port="$1"
  local name="$2"
  local pids

  pids="$(lsof -tiTCP:"$port" -sTCP:LISTEN 2>/dev/null || true)"
  if [ -z "$pids" ]; then
    return
  fi

  echo "Stopping $name on port $port..."
  kill $pids >/dev/null 2>&1 || true
  sleep 1

  pids="$(lsof -tiTCP:"$port" -sTCP:LISTEN 2>/dev/null || true)"
  if [ -n "$pids" ]; then
    echo "Force stopping $name on port $port..."
    kill -9 $pids >/dev/null 2>&1 || true
  fi
}

stop_pid_file "$PID_DIR/frontend.pid" "frontend"
stop_pid_file "$PID_DIR/backend.pid" "backend"
stop_screen "agv-frontend"
stop_screen "agv-backend"
if [ "$INCLUDE_WHISPER" -eq 1 ]; then
  stop_screen "agv-whisper"
fi

sleep 1

stop_port 3000 "frontend"
stop_port 4000 "backend"
if [ "$INCLUDE_WHISPER" -eq 1 ]; then
  stop_port 8500 "whisper"
fi

if [ "$INCLUDE_WHISPER" -eq 1 ] || [ "$INCLUDE_IOPAINT" -eq 1 ]; then
  if command -v docker >/dev/null 2>&1 && [ -f "$ROOT/docker-compose.sidecars.yml" ]; then
    services=()
    if [ "$INCLUDE_WHISPER" -eq 1 ]; then
      services+=("whisper")
    fi
    if [ "$INCLUDE_IOPAINT" -eq 1 ]; then
      services+=("iopaint")
    fi
    echo "Stopping Docker sidecars: ${services[*]}..."
    docker compose -f "$ROOT/docker-compose.sidecars.yml" stop "${services[@]}" >/dev/null 2>&1 || true
  fi
fi

if [ "$INCLUDE_POSTGRES" -eq 1 ]; then
  if command -v docker >/dev/null 2>&1 && [ -f "$ROOT/docker-compose.sidecars.yml" ]; then
    echo "Stopping PostgreSQL container..."
    docker compose -f "$ROOT/docker-compose.sidecars.yml" stop postgres >/dev/null 2>&1 || true
  fi
fi

echo "AGV stopped."
if [ "$INCLUDE_WHISPER" -eq 0 ] || [ "$INCLUDE_IOPAINT" -eq 0 ] || [ "$INCLUDE_POSTGRES" -eq 0 ]; then
  echo "Docker services are left running by default. Use ./stop-mac.sh --all to stop them too."
fi
