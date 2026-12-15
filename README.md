# AGV · Auto Generate Video

AGV is a self-hosted, end-to-end AI video creation platform. From a single idea or a script, it automatically generates characters, scenes, props, storyboards, voice casting, shot videos, and the final edit — a full AI pipeline from text to finished video, in any duration, genre, or aspect ratio.

Built for personal/local use: local accounts, unified model-provider configuration (bring your own LLM / image / video / TTS API keys), and Docker deployment. No external API is called unless you configure one.

- Frontend: Next.js 16 + TypeScript + Tailwind CSS
- Backend: NestJS 11 + PostgreSQL + Redis/BullMQ + MinIO/S3
- AI services: pluggable providers for script, image, video, and TTS

Quick start: `pnpm install`, copy the `.env.example` files, then `pnpm dev` (frontend on http://localhost:3000, backend on http://localhost:4000).

## License

MIT

# AGV 个人版 · Auto Generate Video

一站式 AI 视频创作平台——从一句话灵感或一份剧本，到完整的角色、场景、分镜、视频，全流程 AI 自动生成。
支持任意时长（短剧、电影、连续剧），任意题材，任意画幅。

当前仓库面向个人、本地使用：认证使用本地账号，不依赖企业统一登录、员工目录、外部权限平台或企业内部域名。外部模型服务默认未配置，不会自动调用付费 API。

## 项目架构

```
AGV-personal/
├── frontend/          # Next.js 16 前端
│   ├── src/app/       # 页面路由
│   ├── src/components/ # UI组件
│   ├── src/types/     # TypeScript类型
│   └── src/lib/       # 工具函数
├── backend/           # NestJS 后端
│   ├── src/entities/  # 数据库实体
│   ├── src/modules/   # 业务模块
│   │   ├── project/   # 项目管理
│   │   └── ai-pipeline/ # AI流水线
│   └── src/common/    # 通用工具
├── docker-compose.prod.yml     # CPU 服务器生产编排
├── docker-compose.https.yml    # HTTPS 覆盖配置
├── docker-compose.sidecars.yml # 可选本地 AI sidecars（默认关闭）
└── backend/.env.example        # 后端脱敏配置模板
```

## 技术栈

### 前端
- **框架**: Next.js 16 (App Router)
- **语言**: TypeScript
- **样式**: Tailwind CSS v4 + Shadcn/UI
- **工具**: react-dropzone, lucide-react, framer-motion

### 后端
- **框架**: NestJS 11
- **数据库**: PostgreSQL 16 + TypeORM
- **缓存/队列**: Redis + BullMQ
- **文件存储**: MinIO/S3 兼容

### AI服务（可插拔）
- **剧本生成**: LLM API
- **图像生成**: 图像API
- **视频生成**: 视频API
- **语音合成**: TTS API

## 快速启动

本项目统一使用 pnpm 管理依赖和脚本。

### 1. 安装依赖
```bash
corepack enable
pnpm install
```

### 2. 创建本地配置

```bash
cp backend/.env.example backend/.env
cp frontend/.env.example frontend/.env.local
```

至少修改 `backend/.env` 中的 `JWT_SECRET` 和数据库密码。默认 `AUTH_MODE=local`，首次访问登录页时创建唯一管理员；以后初始化入口自动关闭。模型接口统一在应用的「设置 → 模型提供商」中管理，包括接口协议、地址、密钥、请求头、能力类型和模型列表。`MODEL_API_BASE_URL` / `MODEL_API_KEY` 只用于首次导入；保持空白时不会发起外部模型请求。

### 3. 一键启动本地开发服务
```bash
pnpm dev
```

前端运行在 http://localhost:3000，后端运行在 http://localhost:4000。

Whisper、IndexTTS 和 IOPaint 默认不启动也不探测。需要本地 GPU sidecar 时，先启动对应服务，再显式填写它的 URL。

### 4. 停止本地开发服务
```bash
pnpm stop
```

### 常用命令
```bash
pnpm build          # 构建前后端
pnpm lint           # 检查前后端
pnpm dev:backend    # 仅启动后端
pnpm dev:frontend   # 仅启动前端
```

## 购买服务器前的生产模拟

生产编排只启动 Next.js、NestJS、PostgreSQL 和 Nginx，不包含 GPU sidecar，也不会在模型 Key 为空时调用外部 API。

```bash
cp .env.production.example .env.production
# 将 POSTGRES_PASSWORD、JWT_SECRET 替换为随机密钥
docker compose --env-file .env.production -f docker-compose.prod.yml build
docker compose --env-file .env.production -f docker-compose.prod.yml up -d
```

打开 http://localhost:8080，首次创建管理员。验证成功后，把 `.env.production` 中的 `DB_SYNCHRONIZE` 改为 `false`，再重启服务。上传文件保存在 Docker 的 `uploads_data` 卷，数据库保存在 `postgres_data` 卷。

服务器已有域名和证书后，设置 `PUBLIC_BASE_URL=https://你的域名`、`SERVER_NAME` 与 `TLS_CERT_PATH`，再启用 HTTPS 覆盖：

```bash
docker compose --env-file .env.production \
  -f docker-compose.prod.yml \
  -f docker-compose.https.yml up -d
```

生产环境会拒绝 `AUTH_MODE=dev`、弱 JWT、默认数据库密码。真实 `.env.production` 已被 `.gitignore` 中的 `.env` 规则排除，不要把它发给他人。模型 Key 只通过服务器环境变量或登录后的模型提供商设置写入，模板中不包含任何真实凭证。

## 核心功能流程

```
用户输入灵感 → AI全自动流水线
  ① 剧本生成/解析
  ② 角色/场景/道具 提取
  ③ 音色自动匹配
  ④ 视觉资产AI生成（角色形象+场景+道具）
  ⑤ 分镜智能拆解（自动决策所有镜头参数）
  ⑥ 分镜视频生成
  ⑦ 自动剪辑合成（转场+配乐+字幕）
  → 输出成片
```

## API 接口

### 项目管理
- `POST /api/projects` - 创建项目
- `GET /api/projects` - 获取项目列表
- `GET /api/projects/:id` - 获取项目详情
- `PUT /api/projects/:id` - 更新项目
- `DELETE /api/projects/:id` - 删除项目

### AI流水线
- `POST /api/pipeline/:projectId/start` - 启动全自动流水线
- `GET /api/pipeline/:projectId/progress` - 获取流水线进度
