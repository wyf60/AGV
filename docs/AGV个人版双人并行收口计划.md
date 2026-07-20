# AGV 个人版双人并行收口计划

## 文档信息

| 项目 | 内容 |
| --- | --- |
| 文档状态 | 待执行 |
| 制定日期 | 2026-07-19 |
| 适用仓库 | AGV 个人本地版 |
| 参与人数 | 2 名开发者 |
| 预计周期 | 12～15 个工作日 |
| 主目标 | 收口团队空间、分镜操作、AI 工具、最终音频、流水线状态、真实错误展示、本地启动和自动测试 |

## 一、背景与现状

本计划基于当前源码盘点制定。现阶段已确认存在以下未收口问题：

1. 团队空间只有全局 `scope=team`，没有真实团队、成员关系、邀请记录和完整权限校验。
2. 任意本地用户可能读取或修改不属于自己的 team 画布；团队资产的共享语义也不完整。
3. “单集拆镜”按钮没有把 `episodeId` 传给后端，实际调用全项目 storyboard 重试；后端又跳过已有分镜，因此不能真正重拆已有单集。
4. 单镜头删除仍是占位；镜头编辑弹窗的部分保存回调也是空操作。
5. AI 聊天中部分导演和资产工具仍返回“功能开发中”，高风险 Action 的审批状态流也没有真正闭环。
6. 最终视频合成只使用第一段对白音频，后续对白和旁白会丢失；SFX、字幕与最终有效视频片段还可能发生时间轴偏移。
7. 流水线状态主要保存在进程内存中。服务重启后无法恢复失败状态，部分子任务失败仍可能把阶段或项目标记为完成。
8. 项目详情在后端失败时会渲染 Mock 项目；IndexedDB 旧缓存也没有清晰标注数据来源。
9. 新 macOS 环境存在数据库名不一致：后端默认 `agv_personal`，开发 PostgreSQL 容器创建 `ai_drama`。
10. macOS 启动脚本没有生成 `frontend/.env.local`，浏览器 API 请求可能错误地发往 Next.js 自身端口。
11. 当前没有安装依赖、真实 `.env` 和可选模型文件，因此尚未完成本轮端到端复验。
12. 自动测试很少，现有后端 E2E 仍断言旧的 `Hello World!` 返回值，前端没有正式测试基线。

## 二、总体目标

完成本计划后，应达到以下结果：

- 团队空间由真实本地团队、成员和邀请关系驱动，不再是对所有用户开放的全局 team scope。
- viewer、editor、admin、owner 的能力边界在前后端一致，所有权限最终由后端强制执行。
- 镜头编辑、删除、重新排序和单集重拆都形成真实、可恢复、可验证的操作闭环。
- AI 聊天不再向用户暴露占位工具、原始 `<tool_call>` 标签或虚假的执行成功状态。
- 最终视频包含完整对白、旁白、音效、BGM 和字幕时间轴。
- 流水线失败、部分失败、取消和成功状态可持久化，并且在服务重启后仍可查询。
- 后端异常时不再展示 Mock 成功数据；离线缓存如展示，必须明确标记并进入只读模式。
- 全新 macOS 环境和 Windows 本地环境有明确、可验证的启动路径。
- 自动测试可在不调用真实付费 AI API 的情况下覆盖核心业务。

## 三、范围边界

### 3.1 本期包含

- 本地团队、成员、邀请和权限体系。
- 团队文件夹、画布和团队资产共享。
- 本地邀请链接或邀请码，不发送外部邮件。
- 项目和项目子资源的本地 `userId` 归属校验。
- 分镜编辑、删除、排序、单集原子重拆。
- AI Action 审批和已支持工具的真实执行。
- 最终音频时间轴和流水线状态持久化。
- Mock 回退清理、离线缓存标识。
- macOS、Windows 本地启动改进。
- 后端、前端和浏览器冒烟测试。

### 3.2 本期不包含

- 企业统一登录、企业目录、员工号、企业角色或外部权限平台。
- 外部邮件邀请服务。
- 云资源创建、远程发布或付费 API 验收。
- 将影视项目本体改造成团队共同所有；本期项目仍以本地 `userId` 归属。
- 对个人空间和团队空间页面进行大规模 UI 重构。
- 为了“顺手整理”而全仓格式化或重写 5900 行的流水线服务。

## 四、关键设计决策

### 4.1 团队身份与权限

团队成员继续关联本地 `users.id`，不增加员工目录字段。建议使用以下本地协作角色：

| 能力 | owner | admin | editor | viewer |
| --- | --- | --- | --- | --- |
| 查看团队资源 | 是 | 是 | 是 | 是 |
| 创建、编辑画布 | 是 | 是 | 是 | 否 |
| 上传、编辑团队资产 | 是 | 是 | 是 | 否 |
| 新建、编辑文件夹 | 是 | 是 | 按文件夹策略 | 否 |
| 邀请和移除成员 | 是 | 是 | 否 | 否 |
| 修改成员角色 | 是 | 是，但不能修改 owner | 否 | 否 |
| 删除团队 | 是 | 否 | 否 | 否 |

其他约束：

- 最后一名 owner 不能退出、降级或被移除。
- 非成员访问团队资源时统一返回 404，减少资源枚举信息泄漏。
- 前端消费后端计算好的 `capabilities`，不要在前端自行推导最终权限。
- viewer 进入团队 Studio 后必须为真正只读：不能修改 store、自动保存、重命名或触发生成。

### 4.2 邀请方式

- 邀请生成可复制的本地链接或邀请码。
- 数据库只保存 token hash，不保存明文 token。
- 邀请具有过期时间、撤销状态和单次使用约束。
- 已有本地账号可登录后接受邀请。
- 未有账号时，只允许凭有效邀请创建本地账号，不开放普通自助注册。

### 4.3 分镜变更语义

- 删除镜头后重新计算目标单集的 `order`、`sceneNumber`、`cutNumber` 和 `shotLabel`。
- 删除或重拆分镜后，清空目标单集的旧 `videoUrl` 和合成状态。
- 项目状态回退到分镜可编辑阶段，不能继续保留 `COMPLETED`。
- 单集重拆先调用 AI 并验证完整结果，再在数据库事务中替换旧 shots。
- AI 失败时旧分镜保持不变。
- 同一单集同时只能有一个重拆任务，重复请求返回 409 或复用现有任务。
- 删除数据库记录不等于删除外部模型平台上的远程文件；远程清理另行处理。

### 4.4 流水线结果语义

阶段函数不再用单一字符串表达成功，应统一返回结构化结果：

```ts
type StageOutcome =
  | "succeeded"
  | "partial_failed"
  | "failed"
  | "skipped";

interface StageResult {
  outcome: StageOutcome;
  total: number;
  succeeded: number;
  failed: number;
  detail?: string;
  errors?: Array<{
    entityId?: string;
    message: string;
  }>;
}
```

流水线运行状态统一为：

- `queued`
- `running`
- `succeeded`
- `partial_failed`
- `failed`
- `cancelled`

项目进入 `COMPLETED` 前必须经过产物门禁：所有有分镜的单集都存在有效最终视频，并且没有失败单集。

## 五、双人职责与文件所有权

### 5.1 开发者 A：团队与本地运行底座

主要职责：

- 团队、成员、邀请、权限数据模型。
- 团队 Canvas 和 Asset 服务端访问控制。
- 邀请接受和邀请注册流程。
- 团队页面、成员管理、权限相关 UI。
- 团队 Studio 只读模式。
- 数据迁移基础设施与团队数据回填。
- 数据库名、env、macOS/Windows 启动和文档。
- 团队权限相关测试。

独占文件范围：

- 新建 `backend/src/modules/team/**`
- `backend/src/modules/canvas/**`
- `backend/src/modules/assets/**`
- 邀请流程涉及的 `backend/src/modules/auth/**`
- 新建 `backend/src/entities/team*.entity.ts`
- `frontend/src/app/team/**`
- 新建 `frontend/src/components/team/**`
- `frontend/src/app/creative/[id]/page.tsx` 的 capability 接入
- `start-mac.sh`、`stop-mac.sh`
- `start.ps1`、`start-dev.ps1`、`stop.ps1`
- 根目录启动和停止 `.bat`
- `docker-compose.sidecars.yml`
- `backend/.env.example`、`frontend/.env.example`
- `README.md`、`docs/启动关停备忘录.md`
- 团队迁移 `001-*`

### 5.2 开发者 B：创作链路与媒体可靠性

主要职责：

- 项目详情真实错误状态和离线缓存标识。
- 镜头完整编辑、删除、排序和单集重拆。
- AI Action 状态机和导演工具。
- 最终对白、旁白、SFX、BGM 和字幕时间轴。
- 流水线运行与阶段状态持久化。
- 失败、部分失败、取消和重试 UI。
- 项目和子资源 `userId` 归属校验。
- 工作流、媒体和流水线相关测试。

独占文件范围：

- `backend/src/modules/ai-pipeline/**`
- `backend/src/modules/ai-api/ffmpeg.service.ts`
- 新建 `backend/src/modules/ai-pipeline/storyboard.service.ts`
- 新建 `backend/src/modules/ai-pipeline/audio-composition.service.ts`
- 新建 `backend/src/modules/ai-pipeline/pipeline-run.service.ts`
- `backend/src/modules/project/project.controller.ts`
- `backend/src/modules/project/project.service.ts`
- `backend/src/entities/episode.entity.ts`
- `backend/src/entities/storyboard-shot.entity.ts`
- `backend/src/entities/pending-action.entity.ts`
- `frontend/src/app/project/**`
- `frontend/src/components/project/step1/**`
- `frontend/src/components/project/step3/**`
- `frontend/src/components/project/step4/**`
- `frontend/src/hooks/useProject.ts`
- `frontend/src/hooks/useSocket.ts`
- `frontend/src/types/project.ts`
- `frontend/src/lib/socket.ts`
- 流水线迁移 `002-*`、媒体迁移 `003-*`

### 5.3 共享文件的唯一集成人

| 文件或范围 | 唯一集成人 | 规则 |
| --- | --- | --- |
| `backend/src/app.module.ts` | A | B 提供模块注册清单，不直接长期占用 |
| `backend/src/entities/index.ts` | A | B 的实体可先直接 import，合并门再补出口 |
| 根、前端、后端 `package.json` | B | A 提供脚本需求清单 |
| `pnpm-lock.yaml` | B | 其他人禁止修改 |
| 测试框架配置和 CI | B | A 只新增自己负责的 spec 文件 |
| `README.md` | A | B 将测试细节写入 `docs/testing.md` |
| 通用 HTTP 请求层 | B 在 M0 整理后冻结 | 后续只允许修复明确缺陷 |

前端 API 建议新增：

- A 维护 `frontend/src/lib/team-api.ts`。
- B 维护 `frontend/src/lib/storyboard-api.ts` 和 `frontend/src/lib/pipeline-api.ts`。
- 暂停继续向 1300 多行的 `frontend/src/lib/api.ts` 堆叠新功能。

## 六、阶段排期

### 阶段 0：基线和契约冻结（第 1 天）

开发者 A：

- [ ] 将开发数据库规范确定为 `agv_personal`。
- [ ] 设计已有 `ai_drama` 数据库的非破坏迁移路径。
- [ ] 建立 TypeORM migration 配置和命令。
- [ ] 确定团队角色和 capability 矩阵。
- [ ] 确定邀请接受与邀请注册流程。

开发者 B：

- [ ] 移除正常项目详情路由中的 Mock 回退。
- [ ] 区分 404、网络错误、服务器错误和缓存旧数据。
- [ ] 修复现有 E2E 的旧断言。
- [ ] 固化分镜、流水线、StageResult 和终态事件契约。
- [ ] 完成一次无行为变化的前端请求层拆分，随后冻结公共层。

M0 合并门：

- [ ] `pnpm lint` 通过。
- [ ] `pnpm build` 通过。
- [ ] 后端不可达时，项目页不展示任何 Mock 资产或完成状态。
- [ ] 契约文档已冻结，后续变更需两人同时确认。

### 阶段 1：两个核心后端闭环（第 2～5 天）

开发者 A：

- [ ] 新增 `teams`、`team_members`、`team_invitations`。
- [ ] Canvas folder、Canvas project、Asset item/candidate 增加 `teamId`。
- [ ] 为旧 team scope 数据按创建人生成默认团队并回填。
- [ ] 实现 `TeamAccessService`。
- [ ] Canvas 和 Asset 的列表、读取、保存、移动、删除都经过权限校验。
- [ ] 完成邀请创建、列表、撤销、接受和邀请注册接口。

开发者 B：

- [ ] 新增 `StoryboardService`。
- [ ] 补全镜头编辑字段和真实保存流程。
- [ ] 实现单镜头删除、重排和下游视频失效。
- [ ] 实现目标单集原子重拆。
- [ ] 增加同集重拆锁或幂等处理。
- [ ] 修复 Action `pending → approved → executing → executed/failed` 状态流。
- [ ] 补项目和项目子资源 `userId` 归属校验。

M1 合并门：

- [ ] 非成员不能通过直接 ID/API 获取团队资源。
- [ ] viewer 不能写入团队资源。
- [ ] 单集重拆只改变目标 episode。
- [ ] 重拆失败时旧分镜完整保留。
- [ ] 删除镜头后顺序连续，目标单集旧视频失效。
- [ ] 后端相关单元和集成测试通过。

### 阶段 2：团队 UI、音频和流水线（第 6～10 天）

开发者 A：

- [ ] 团队切换、成员列表和成员数量展示。
- [ ] 创建邀请、复制链接、撤销邀请。
- [ ] 修改角色、移除成员和最后 owner 保护。
- [ ] 根据 capabilities 隐藏或禁用操作。
- [ ] viewer 进入 Studio 后不触发任何修改和自动保存。
- [ ] `/team/[id]` 不再显示详情空壳。

开发者 B：

- [ ] 定义逐段音频时间轴类型。
- [ ] 所有对白和旁白都生成音频片段并携带 `startTime`。
- [ ] SFX、字幕只按最终有效视频片段计算时间轴。
- [ ] BGM 循环或截断到单集总时长，并设置合理音量。
- [ ] 远程媒体先下载到受控临时目录，完成后清理。
- [ ] FFmpeg 从 shell 字符串改为参数化 `spawn`。
- [ ] 新增 `pipeline_runs` 和 `pipeline_stage_runs`。
- [ ] 新增统一 `pipeline:terminal` 事件。
- [ ] 项目完成前执行最终产物门禁。
- [ ] 接通 AI `pendingActions` 的 HTTP、历史和 UI 展示。
- [ ] 用户界面不显示原始 `<tool_call>` 文本。

M2 合并门：

- [ ] viewer 不能通过 UI 或直接 API 修改团队画布。
- [ ] 服务重启后仍能查询最近流水线失败原因。
- [ ] 0 个有效产物不能标记成功。
- [ ] 任一必需合成步骤失败时，单集和项目不得标记完成。
- [ ] 三段对白、旁白、SFX、BGM 在离线媒体 fixture 中时间正确。
- [ ] REST、数据库和 WebSocket 的终态一致。

### 阶段 3：集成、测试和启动验收（第 11～15 天）

开发者 A：

- [ ] 完成团队权限矩阵测试。
- [ ] 验证邀请过期、撤销、重复接受和最后 owner 约束。
- [ ] 完成新旧数据库名称兼容脚本。
- [ ] macOS、Windows 创建和校验前后端 env。
- [ ] 启动判断从“端口已占用”升级为实际 HTTP 健康检查。
- [ ] 更新本地启动、停止和可选 sidecar 文档。

开发者 B：

- [ ] 建立隔离的 `agv_test` PostgreSQL 测试环境。
- [ ] 后端 Jest/Supertest 覆盖项目归属、分镜事务、流水线结果和媒体状态。
- [ ] 前端 Vitest/RTL 覆盖项目错误页、缓存标识和失败状态。
- [ ] Playwright 覆盖登录、团队邀请、分镜重拆和错误态冒烟。
- [ ] 所有 AI provider 使用 stub/mock，禁止调用真实付费 API。
- [ ] CI 运行 lint、unit、e2e 和 build；检查流程与远程部署流程分离。

最终合并门：

- [ ] 两名开发者交叉审查对方主线。
- [ ] 全部自动测试通过。
- [ ] macOS 和 Windows 验收项有记录。
- [ ] 无模型文件时基础功能仍能安全启动。
- [ ] 所有外部 AI 配置为空时安全失败，不显示生成成功。
- [ ] 未实现工具已从模型工具清单移除。

## 七、目标接口契约

### 7.1 团队接口

```text
GET    /api/teams
POST   /api/teams
GET    /api/teams/:teamId
PATCH  /api/teams/:teamId
DELETE /api/teams/:teamId

GET    /api/teams/:teamId/members
PATCH  /api/teams/:teamId/members/:userId
DELETE /api/teams/:teamId/members/:userId

GET    /api/teams/:teamId/invitations
POST   /api/teams/:teamId/invitations
DELETE /api/teams/:teamId/invitations/:inviteId
POST   /api/team-invitations/:token/accept
```

Canvas 和 Asset 请求中的 team 数据必须显式包含 `teamId`，不能再把 `scope=team` 解释成对所有本地用户开放。

### 7.2 分镜接口

```text
PATCH  /api/projects/:projectId/episodes/:episodeId/shots/:shotId
DELETE /api/projects/:projectId/episodes/:episodeId/shots/:shotId

POST   /api/pipeline/:projectId/episodes/:episodeId/storyboard/regenerate
```

单集重拆请求示例：

```json
{
  "replaceExisting": true,
  "generateImages": false
}
```

### 7.3 流水线接口

```text
POST /api/pipeline/:projectId/start
GET  /api/pipeline/:projectId/progress?runId=:runId
POST /api/pipeline/:projectId/runs/:runId/stages/:stageId/retry
```

启动返回示例：

```json
{
  "runId": "uuid",
  "status": "queued"
}
```

### 7.4 Action 状态

建议状态：

```text
pending → approved → executing → executed
                         └──────→ failed
pending → rejected
```

批准接口必须以数据库条件更新保证幂等，不能只在前端把状态改成 `executed`。

## 八、数据迁移顺序

### 001：团队数据模型

- 新建 `teams`、`team_members`、`team_invitations`。
- Canvas folder/project、Asset item/candidate 增加 nullable `teamId`、索引和外键。
- 按旧数据创建默认团队并回填。
- 回填完成后增加应用层和数据库约束：team scope 必须有 `teamId`。
- 暂时保留现有 `teamProjectId` 字段，不在同一迁移中强制改名或删除。

### 002：流水线运行记录

- 新建 `pipeline_runs`。
- 新建 `pipeline_stage_runs`。
- 索引 `projectId/status/createdAt`。
- 阶段记录索引 `runId/stageId/attempt`。
- 服务启动时，将超时的 `running` 记录标为 interrupted/failed，并保留错误信息。

### 003：媒体和错误状态

- `storyboard_shots` 增加 `errorMessage` 和 `updatedAt`。
- `episodes` 增加 `compositionError`。
- 如需独立试听最终音轨，再增加 `finalAudioUrl` 和 `audioDuration`。

迁移前必须先统一数据库名。不得通过删除 Docker volume 解决兼容问题。

## 九、自动测试计划

### 9.1 后端单元与集成测试

- TeamAccessService 权限矩阵。
- 邀请创建、过期、撤销、接受、重复接受。
- 最后一名 owner 保护。
- Canvas/Asset 直接 ID 越权。
- 项目和子资源 `userId` 归属。
- 删除镜头后的重排与视频失效。
- 单集重拆成功、失败回滚和并发冲突。
- Action 批准、拒绝、执行失败和幂等。
- StageResult 聚合和项目完成门禁。
- 服务重启后的失败状态恢复。

### 9.2 前端组件测试

- 后端 404、500、网络失败时不渲染 Mock 项目。
- 离线缓存标识、缓存时间和只读状态。
- viewer 不显示写操作，也不会触发自动保存。
- 镜头删除失败时保留弹窗和原数据。
- 单集重拆请求包含正确 `episodeId`。
- Action 执行失败时 UI 不显示已执行。
- 流水线 failed/partial_failed 的展示和重试入口。

### 9.3 浏览器冒烟测试

1. owner 创建团队邀请，第二个本地账号接受，随后角色在 viewer/editor 间切换。
2. viewer 不能修改团队画布，editor 可以保存，移除成员后立即失去访问。
3. 删除单镜头并重拆一个单集，其他集保持不变。
4. 后端不可达时项目页显示错误、重试和返回入口，不展示演示数据。
5. 流水线合成失败时项目不会进入完成状态。

### 9.4 媒体离线测试

使用本地短视频和 WAV fixture，不调用 AI：

- 至少三段不同时刻的对白均可听见。
- 旁白、SFX 和 BGM 出现在正确时间。
- 无视频镜头不会导致后续字幕和音频漂移。
- 输出同时具有视频流和音频流。
- 最终音视频时长误差控制在约 100～250ms。
- 临时文件在成功和失败路径都能清理。

## 十、验证命令

```bash
bash -n start-mac.sh stop-mac.sh
docker compose -f docker-compose.sidecars.yml config --quiet
docker compose -f docker-compose.test.yml config --quiet

corepack enable
pnpm install --frozen-lockfile
pnpm lint
pnpm build
pnpm test --runInBand
pnpm --filter backend test:e2e --runInBand
pnpm --filter frontend test
pnpm --filter frontend test:e2e
```

本地启动还需验证：

```bash
curl -fsS http://localhost:4000/health
curl -fsS http://localhost:4000/api/auth/config
docker compose -f docker-compose.sidecars.yml exec -T postgres \
  psql -U postgres -d agv_personal -c 'select current_database();'
```

## 十一、Git 和日常协作规则

建议创建两个独立 worktree/分支：

```text
codex/team-platform
codex/workflow-reliability
```

协作规则：

1. 两个分支必须从同一个 M0 基线创建。
2. 每个提交控制在半天到一天工作量，并保持可构建或明确标注 WIP。
3. 只在 M0、M1、M2 和最终合并门同步基线，不在功能开发中随意互相改文件。
4. 不运行全仓格式化；只格式化自己修改的文件。
5. `pnpm-lock.yaml` 只能由 B 修改。
6. `README.md` 只能由 A 修改。
7. `ai-pipeline.service.ts` 只能由 B 修改。
8. `backend/src/app.module.ts` 和 `backend/src/entities/index.ts` 由 A 集中合入。
9. 新迁移文件使用预先分配的编号，禁止两人创建同名或同序号迁移。
10. 当前未跟踪的用户文档不清理、不重命名、不纳入无关提交。
11. 禁止使用 `git reset --hard`、删除数据库 volume 或覆盖真实 `.env`。
12. 测试检查与远程部署流程分离，本计划不触发发布或上线。

建议每天用 15 分钟同步以下四项：

- 昨日完成的可合并提交。
- 今日会修改的文件范围。
- 是否需要调整已冻结接口。
- 是否出现跨分支依赖或迁移顺序变化。

## 十二、验收矩阵

| 场景 | 预期结果 |
| --- | --- |
| 全新 PostgreSQL volume | 自动创建并连接 `agv_personal` |
| 旧 volume 只有 `ai_drama` | 提示并执行非破坏迁移，原库保留 |
| 没有模型目录 | 基础应用启动，AI 功能明确提示未配置 |
| AI 地址和密钥为空 | 安全失败，不伪造成功结果 |
| 项目 ID 不存在 | 显示 404，不展示 Mock 项目 |
| 后端网络不可达 | 显示错误和重试，不展示生成完成 |
| viewer 直接调用写 API | 403/404，数据库无变化 |
| 非成员伪造 teamId | 404，不能枚举团队资源 |
| 单集重拆 AI 失败 | 原分镜完整保留 |
| 单集合成失败 | episode 为 failed，项目不是 completed |
| 服务在流水线中途重启 | 运行记录恢复为 interrupted/failed，可查询和重试 |

## 十三、完成定义（Definition of Done）

只有同时满足以下条件，本轮收口才可视为完成：

- [ ] 团队空间由真实 teamId 和 membership 驱动。
- [ ] 所有团队 Canvas/Asset API 都经过服务端权限校验。
- [ ] 两个本地账号能够完成邀请、接受、角色修改和撤权。
- [ ] viewer 的团队 Studio 为真正只读。
- [ ] 镜头编辑、删除和单集重拆均真实落库。
- [ ] 单集重拆失败不会丢失旧数据。
- [ ] AI 聊天不再暴露占位工具或原始 tool call。
- [ ] Action 的实际执行结果和 UI 状态一致。
- [ ] 最终视频包含全部对白、旁白、SFX、BGM 和字幕。
- [ ] 流水线失败状态可持久化并在重启后恢复。
- [ ] 项目只有在所有必需产物成功时才能进入 `COMPLETED`。
- [ ] 项目详情后端失败时不展示 Mock 成功数据。
- [ ] 离线缓存明确标记来源和时间，并禁用写操作。
- [ ] 新 macOS 环境不存在数据库名和前端 env 启动问题。
- [ ] Windows 本地启动路径与文档一致。
- [ ] 自动测试不调用真实付费 API。
- [ ] lint、build、unit、e2e 全部通过。
- [ ] 未提交任何真实密钥、Cookie、Token、账号或内部地址。

## 十四、主要风险与应对

| 风险 | 应对 |
| --- | --- |
| TypeORM 当前依赖 `synchronize=true` | 先建立 migration 基础设施，再改实体 |
| 旧 team scope 数据没有 teamId | 按创建人建立默认团队并回填，保留原数据 |
| 巨型 pipeline service 冲突和回归风险 | 新增三个小服务，只在原服务中做薄委托 |
| 前端 `api.ts` 过大 | 按团队、分镜、流水线拆 feature API，冻结通用请求层 |
| 远程媒体地址被直接传给 FFmpeg | 统一下载到受控临时目录，验证后再合成 |
| 部分失败被吞掉 | 所有批处理返回结构化 StageResult，并执行产物门禁 |
| 两人同时修改 schema 注册文件 | A 作为 schema 集成人，B 使用独立迁移编号 |
| 缺少模型导致无法验收 | AI 全部 mock；基础启动与媒体 fixture 独立验证 |
| 现有用户数据受损 | 禁止删除 volume，迁移前备份并设计幂等回退路径 |

