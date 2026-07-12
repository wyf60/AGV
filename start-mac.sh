#!/usr/bin/env bash
set -euo pipefail

ROOT="$(cd "$(dirname "$0")" && pwd)"
LOG_DIR="$ROOT/.logs"
PID_DIR="$ROOT/.pids"
SKIP_WHISPER=1
SKIP_IOPAINT=1
START_BACKEND=1
START_FRONTEND=1

mkdir -p "$LOG_DIR" "$PID_DIR"

for arg in "$@"; do
  case "$arg" in
    --skip-whisper)
      SKIP_WHISPER=1
      ;;
    --with-whisper)
      SKIP_WHISPER=0
      ;;
    --skip-iopaint)
      SKIP_IOPAINT=1
      ;;
    --with-iopaint)
      SKIP_IOPAINT=0
      ;;
    -h|--help)
      echo "Usage: ./start-mac.sh [--with-whisper] [--with-iopaint]"
      exit 0
      ;;
    *)
      echo "Unknown option: $arg"
      echo "Usage: ./start-mac.sh [--with-whisper] [--with-iopaint]"
      exit 1
      ;;
  esac
done

require_cmd() {
  if ! command -v "$1" >/dev/null 2>&1; then
    echo "Missing command: $1"
    echo "Please install it first, then run ./start-mac.sh again."
    exit 1
  fi
}

port_in_use() {
  lsof -tiTCP:"$1" -sTCP:LISTEN >/dev/null 2>&1
}

ensure_port_free() {
  local port="$1"
  local name="$2"
  if port_in_use "$port"; then
    echo "$name port $port is already in use."
    echo "Run ./stop-mac.sh first, or close the process using that port."
    exit 1
  fi
}

status_tag() {
  local port="$1"
  if port_in_use "$port"; then
    echo "[OK]"
  else
    echo "[..]"
  fi
}

wait_for_port() {
  local port="$1"
  local name="$2"
  local timeout="${3:-60}"
  local elapsed=0

  while [ "$elapsed" -lt "$timeout" ]; do
    if port_in_use "$port"; then
      echo "$name: ready on port $port"
      return 0
    fi
    sleep 1
    elapsed=$((elapsed + 1))
  done

  echo "$name: not ready after ${timeout}s"
  return 1
}

ensure_docker_running() {
  if ! command -v docker >/dev/null 2>&1; then
    return 1
  fi

  if docker info >/dev/null 2>&1; then
    return 0
  fi

  if [[ "$(uname -s)" == "Darwin" ]] && command -v open >/dev/null 2>&1; then
    echo "Docker engine is not running. Opening Docker Desktop..."
    open -gj -a Docker >/dev/null 2>&1 || true
    for _ in {1..90}; do
      if docker info >/dev/null 2>&1; then
        echo "Docker engine: ready"
        return 0
      fi
      sleep 1
    done
  fi

  return 1
}

start_database() {
  if port_in_use 5432; then
    echo "PostgreSQL: already running on localhost:5432"
    return 0
  fi

  echo "Starting PostgreSQL..."
  if [ ! -f "$ROOT/docker-compose.sidecars.yml" ]; then
    echo "PostgreSQL: docker-compose.sidecars.yml missing"
    exit 1
  fi

  if ! ensure_docker_running; then
    echo "PostgreSQL: Docker is required when no local Postgres is running."
    echo "  Start Docker Desktop, then run ./start-mac.sh again."
    exit 1
  fi

  if docker compose -f "$ROOT/docker-compose.sidecars.yml" up -d postgres >/dev/null 2>&1; then
    echo "PostgreSQL: container starting"
  else
    echo "PostgreSQL: docker compose failed"
    echo "  Check: docker compose -f docker-compose.sidecars.yml logs postgres"
    exit 1
  fi

  if ! wait_for_port 5432 "PostgreSQL" 90; then
    docker compose -f "$ROOT/docker-compose.sidecars.yml" logs --tail=80 postgres || true
    exit 1
  fi
}

start_screen() {
  local name="$1"
  local command="$2"
  local log_file="$3"

  screen -S "$name" -X quit >/dev/null 2>&1 || true
  screen -dmS "$name" bash -lc "$command > '$log_file' 2>&1"
}

require_cmd node
require_cmd lsof

if ! command -v pnpm >/dev/null 2>&1; then
  if command -v corepack >/dev/null 2>&1; then
    echo "pnpm not found. Enabling pnpm with corepack..."
    corepack enable
  fi
fi
require_cmd pnpm
require_cmd screen

if port_in_use 4000; then
  echo "Backend: already running on port 4000, will not start another backend"
  START_BACKEND=0
fi

if port_in_use 3000; then
  echo "Frontend: already running on port 3000, will not start another frontend"
  START_FRONTEND=0
fi

if [ ! -f "$ROOT/backend/.env" ] && [ -f "$ROOT/backend/.env.example" ]; then
  cp "$ROOT/backend/.env.example" "$ROOT/backend/.env"
  echo "Created backend/.env from backend/.env.example"
fi

if [ ! -d "$ROOT/backend/node_modules" ] || [ ! -d "$ROOT/frontend/node_modules" ]; then
  echo "Installing dependencies..."
  (cd "$ROOT" && pnpm install)
fi

start_database

echo "Starting sidecars..."

if [ "$SKIP_WHISPER" -eq 1 ] && [ "$SKIP_IOPAINT" -eq 1 ]; then
  echo "Sidecars: disabled by default"
elif ! command -v docker >/dev/null 2>&1; then
  echo "Sidecars: docker not found, skipped"
elif ! docker info >/dev/null 2>&1; then
  echo "Sidecars: Docker engine is not running, skipped"
elif [ ! -f "$ROOT/docker-compose.sidecars.yml" ]; then
  echo "Sidecars: docker-compose.sidecars.yml missing, skipped"
else
  SIDECAR_SERVICES=()
  if [ "$SKIP_WHISPER" -eq 1 ]; then
    echo "Whisper: skipped by --skip-whisper"
  elif [ ! -d "$ROOT/.models/Systran/faster-whisper-large-v3" ]; then
    echo "Whisper: model missing; container may start but STT will not be ready"
    echo "  Expected: $ROOT/.models/Systran/faster-whisper-large-v3"
    SIDECAR_SERVICES+=("whisper")
  else
    SIDECAR_SERVICES+=("whisper")
  fi

  if [ "$SKIP_IOPAINT" -eq 1 ]; then
    echo "IOPaint: skipped by --skip-iopaint"
  else
    SIDECAR_SERVICES+=("iopaint")
  fi

  # Compose profiles are not needed for the default sidecars. IndexTTS is opt-in
  # because ./index-tts is machine-provisioned and not present in this repo.
  echo "Sidecars: docker compose up -d ${SIDECAR_SERVICES[*]}"
  if docker compose -f "$ROOT/docker-compose.sidecars.yml" up -d "${SIDECAR_SERVICES[@]}" >/dev/null 2>&1; then
    echo "Sidecars: containers starting"
  else
    echo "Sidecars: docker compose failed"
    echo "  Check: docker compose -f docker-compose.sidecars.yml logs"
  fi
fi

if [ "$START_BACKEND" -eq 1 ]; then
  echo "Starting backend..."
  BACKEND_CLI="$ROOT/backend/node_modules/.bin/nest"
  if [ ! -x "$BACKEND_CLI" ]; then
    echo "Missing backend Nest CLI. Run pnpm install first."
    exit 1
  fi
  BACKEND_SIDECAR_ENV=""
  if [ "$SKIP_WHISPER" -eq 0 ]; then
    BACKEND_SIDECAR_ENV="$BACKEND_SIDECAR_ENV WHISPER_URL='http://127.0.0.1:8500'"
  fi
  if [ "$SKIP_IOPAINT" -eq 0 ]; then
    BACKEND_SIDECAR_ENV="$BACKEND_SIDECAR_ENV IOPAINT_URL='http://127.0.0.1:8080'"
  fi
  start_screen \
    "agv-backend" \
    "cd '$ROOT/backend' && env $BACKEND_SIDECAR_ENV '$BACKEND_CLI' start --watch" \
    "$LOG_DIR/backend.log"
else
  echo "Backend: skipped"
fi

if [ "$START_FRONTEND" -eq 1 ]; then
  echo "Starting frontend..."
  FRONTEND_CLI="$ROOT/frontend/node_modules/next/dist/bin/next"
  if [ ! -f "$FRONTEND_CLI" ]; then
    echo "Missing frontend Next CLI. Run pnpm install first."
    exit 1
  fi
  start_screen \
    "agv-frontend" \
    "cd '$ROOT/frontend' && node '$FRONTEND_CLI' dev" \
    "$LOG_DIR/frontend.log"
else
  echo "Frontend: skipped"
fi

if [ "$START_BACKEND" -eq 1 ]; then
  wait_for_port 4000 "Backend" 60 || true
fi

if [ "$START_FRONTEND" -eq 1 ]; then
  wait_for_port 3000 "Frontend" 60 || true
fi

echo ""
echo "AGV is starting."
echo "Frontend: $(status_tag 3000) http://localhost:3000"
echo "Backend:  $(status_tag 4000) http://localhost:4000"
echo "Whisper:  $(status_tag 8500) http://localhost:8500"
echo "IOPaint:  $(status_tag 8080) http://localhost:8080"
echo ""
echo "Logs:"
echo "  tail -f .logs/frontend.log"
echo "  tail -f .logs/backend.log"
echo "  docker compose -f docker-compose.sidecars.yml logs -f"
echo "  screen -ls"
echo ""
echo "Stop with:"
echo "  ./stop-mac.sh"
echo "  ./stop-mac.sh --all"
