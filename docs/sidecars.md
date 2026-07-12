# AGV Sidecars 启动策略

AGV 的主应用和本地 AI 能力分层管理：

- `frontend` / `backend`：本地开发继续用 `pnpm dev`，保留热更新和现有调试体验。
- `Whisper` / `IOPaint` / `IndexTTS`：统一走 Docker Compose sidecars，便于本地一键启动和按需启停。

## 日常启动

```bash
pnpm dev
```

在 macOS 上，`pnpm dev` 会执行 `start-mac.sh`，并按顺序自动尝试启动：

- `whisper`：`http://localhost:8500`
- `iopaint`：`http://localhost:8080`
- `backend`：`http://localhost:4000`
- `frontend`：`http://localhost:3000`

所以日常只需要一条命令，不需要先手动执行 `pnpm sidecars:start`。

## 单独启动 sidecars

只有在你想单独预热 AI sidecars、但暂时不启动前后端时，才需要执行：

```bash
pnpm sidecars:start
```

## 停止

只停前后端：

```bash
pnpm stop
```

前后端和 sidecars 一起停：

```bash
pnpm stop:all
```

停 sidecars 容器：

```bash
pnpm sidecars:stop
```

停止并删除 sidecars 容器网络：

```bash
pnpm sidecars:down
```

## 日志

```bash
pnpm sidecars:logs
```

## 模型目录

本地模型不进 Git，按机器挂载：

- Whisper：`.models/Systran/faster-whisper-large-v3`
- IOPaint：`models/iopaint/torch`
- IndexTTS：`.models/IndexTeam/IndexTTS-2`

## IndexTTS

`IndexTTS` 目前是可选 profile，因为当前仓库不包含 `index-tts/` 源码目录。

补齐 `index-tts/` 和模型后启动：

```bash
docker compose -f docker-compose.sidecars.yml --profile indextts up -d
```

## 本地连接配置

- 后端通过环境变量连接本机 sidecars：
  - `WHISPER_URL=http://127.0.0.1:8500`
  - `IOPAINT_URL=http://127.0.0.1:8080`
