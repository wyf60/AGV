# 画布生成体验优化 · 2026-06-18

> 本轮把 6-17 文档里列出的 P0/P1/P2 已知问题全部处理完，并重点打磨了"输入栏 @ 引用、生成状态、批量生成"三处高频操作的体验。
> 验证状态：前端 `tsc --noEmit` ✅ · 前端 `next build` ✅ · 后端 `tsc --noEmit` ✅ · ESLint 无新增报错 ✅

---

## 一、本轮优化清单（对照昨天的 P0/P1/P2）

| 编号 | 问题 | 处理结果 | 关键文件 |
| --- | --- | --- | --- |
| P0-1 | 视频轮询不能跨节点续传 | ✅ 改为**全局轮询器**，按节点 `genTaskId` 扫描，切节点/刷新都能继续 | `useVideoTaskPoller.ts`、`StudioCanvas.tsx` |
| P0-2 | 生成结果未持久化 / 刷新丢失 | ✅ 沿用已有自动保存（`updateNodeData`→2s 防抖落库）；新增**加载时清理陈旧"生成中"** | `page.tsx`、`canvasStore.ts` |
| P1-3 | 标签编号随增删漂移 | ✅ 提及改为**稳定 key**（`n:节点id` / `u:图片url`），仅在送模型时映射成"图片N" | `MentionEditor.tsx`、`NodeGeneratePanel.tsx` |
| P1-4 | 批量生成只有主节点有状态 | ✅ 点击即**预创建占位节点**并统一进入"生成中"，结果逐个回填 | `NodeGeneratePanel.tsx` |
| P1-5 | 视频参数写死 | ✅ 比例 / 时长 / 分辨率改为**可选下拉**并透传后端 | `NodeGeneratePanel.tsx`、`generation.service.ts` |
| P1-6 | @ 弹层抢焦点、要点两下 | ✅ 改为**内联过滤 + 键盘导航**（不抢焦点，边打字边筛） | `MentionEditor.tsx`、`NodeGeneratePanel.tsx` |
| P2-7 | 错误信息可读性差 | ✅ 后端按 **HTTP 状态码→中文**映射（401/402/429/5xx 等） | `model-platform.service.ts` |
| P2-8 | 上传无校验 | ✅ 前端加**格式 + 10MB 大小**校验，超限给中文提示 | `NodeGeneratePanel.tsx` |
| P2-9 | 轮询固定 5s | ⏳ 保留 5s（见"仍待办"），但已收口到单一全局轮询器 | — |
| P2-10 | `dist/` 进 git | ✅ 复核：`backend/.gitignore` 已含 `dist/`，且 `git ls-files` 为 0，无需处理 | `backend/.gitignore` |

---

## 二、操作体验是怎么设计的（重点）

### 1. @ 引用：像 Notion/Linear 一样"边打字边筛"
- **不再抢焦点**：输入 `@` 后光标始终留在输入框，继续打字就是过滤词，弹层实时筛选当前参考图 + 画布图片/视频节点。
- **纯键盘可达**：`↑ / ↓` 选择、`Enter / Tab` 确认、`Esc` 关闭；鼠标悬停也会同步高亮，鼠标点击用 `mousedown` 拦截，避免输入框失焦。
- **所见即所引**：选中后插入的是带缩略图的**胶囊标签**（图片显示小图、视频显示圆点），而不是裸文本。
- **弹层有操作提示**：顶部常驻 `↑↓ 选择 · ↵ 确认 · esc 关闭`，降低学习成本。

### 2. 稳定标签：删中间一张也不会指错
- 标签底层存的是**稳定 key**（节点 id / 图片 url），UI 上动态显示"图片N"。
- 删掉中间一张参考图，已插入的标签会**自动重排显示编号**，不再出现"文本里写图片3、实际指到别的图"的错位。
- 已被删除的引用会显示成灰色删除线的"已删除"胶囊，提示用户清理，而不是静默错位。
- 送给模型时统一按**当前顺序**翻成"图片1/2/3…"，且 `referenceImages` 数组顺序与之一致，编号与图一一对应。

### 3. 生成状态：一处触发，处处可见、刷新不丢
- 状态（生成中 / 成功 / 失败+原因 / 进度）**持久化在节点数据上**，是唯一事实源：
  - 切到别的节点再切回来，状态还在；
  - 刷新页面后，**视频任务凭 `genTaskId` 自动续传**继续转圈直到出片；
  - 图片/文本这种无法续传的"生成中"，**加载时自动清理**，不会卡死在转圈。
- 失败时给**具体中文原因** + 一键"重新生成"；成功时绿条提示并 3s 自动消失。
- 画布节点本身也有遮罩（转圈/红色失败），不用打开面板也能看到。

### 4. 批量生成：先占位、再回填
- 点 `2x / 4x` 生成时，**立刻**在主节点旁创建对应数量的占位节点并都进入"生成中"，用户马上看到"要出几张"。
- 返回后逐个回填结果；某一路失败只标记那一个节点失败，不影响其它。

### 5. 视频参数：可调而非摆设
- 视频模式下新增三个下拉：**比例**（16:9 / 9:16 / 1:1）、**时长**（5s / 8s / 10s）、**分辨率**（720p / 1080p）。
- 选择会随节点记忆（存入节点 `lastVideoParams`），并在生成时透传给后端模型调用。

### 6. 错误更"说人话"
- 后端把模型/网关返回的状态码翻成中文，例如：
  - `401` → 模型鉴权失败：API Key 未配置或无效
  - `402` → 账户额度不足或欠费
  - `429` → 调用过于频繁或达到限流，请稍后重试
  - `5xx` → 模型服务/网关错误，请稍后重试
- 同时保留原始 message 末尾，方便排查。

---

## 三、改动文件一览

**前端**
- `components/studio/MentionEditor.tsx`：重写为稳定 key + 内联 @ 过滤 + 键盘导航。
- `components/studio/NodeGeneratePanel.tsx`：内联弹层、批量占位、视频参数下拉、状态改为节点派生、上传校验。
- `components/studio/useVideoTaskPoller.ts`（新增）：全局视频任务轮询。
- `components/studio/StudioCanvas.tsx`：挂载全局轮询器。
- `stores/canvasStore.ts`：新增 `genTaskId`；加载时清理陈旧"生成中"。
- `app/creative/[id]/studio.css`：失效标签样式。
- `lib/api.ts`：`canvasGenerate` 支持视频参数。

**后端**
- `modules/ai-api/model-platform.service.ts`：`friendlyError` 状态码→中文映射。
- `modules/canvas/generation.service.ts`：`GenerateRequest` 支持 `aspectRatio/duration/resolution` 并透传。

---

## 四、仍待办（下一轮建议）

| 优先级 | 事项 | 说明 |
| --- | --- | --- |
| P2 | 轮询升级为指数退避 / WebSocket 推送 | 当前固定 5s。项目已有 `ws` 模块，长视频可改推送，省请求、更实时。 |
| P3 | 全屏编辑器内的提及 | 全屏文本框是纯 textarea，里面的提及降级为普通文本"@图片N"（功能正常、不影响送模型，但不再是胶囊）。可后续做成富文本。 |
| P3 | 参考图重排（拖拽排序） | 现支持稳定引用，但还不能手动调参考图顺序；如需精确控制"图1/图2"可加拖拽排序。 |
| P3 | 失败任务的"全部重试" | 批量里多个失败时目前需逐个重试，可加一键全部重试。 |

---

## 五、建议的手动验收清单

**@ 引用 / 标签**
1. 输入框打 `@`，不点鼠标直接接着打字 → 弹层应实时筛选；`↑↓` 能移动、`Enter` 能选中、`Esc` 能关。
2. 选中后应出现带缩略图的胶囊；把上方某张参考图缩略图**拖进**输入框也应生成胶囊。
3. 先 @ 三张图，删掉中间一张 → 标签编号应自动重排，不再错位；被删引用显示"已删除"。

**生成状态 / 续传**
4. 触发图片/文本生成 → 面板与节点都应显示"生成中"；成功后绿条 3s 消失，失败显示中文原因 + 重新生成。
5. 触发视频生成后**立刻切到别的节点**，再切回来 → 进度应仍在更新（不再卡死）。
6. 视频生成中**刷新页面** → 该节点应自动继续轮询直到出片。
7. 图片"生成中"时刷新页面 → 不应卡在转圈（自动清理为可重试）。

**批量 / 视频参数**
8. 选 `4x` 生成 → 应立刻出现 4 个"生成中"占位节点，结果逐个回填。
9. 视频模式下改比例/时长/分辨率 → 切节点再回来应记住；生成请求应带上这些参数。

**错误 / 上传**
10. 故意用错/空的模型 Key 触发 → 失败原因应是中文（如"模型鉴权失败"）。
11. 上传 >10MB 或非图片文件 → 应出现黄色中文提示而非静默失败。

---

# 第二批 · 画布生成管线升级（Phase 1–8）

> 衔接 `开发计划-master.md` / `DEV-PLAN-master.md`。本批完成 Phase 1 收尾 + Phase 2–8，Phase 9 待接口文档。

## 一、Phase 1 收尾（撤销历史）
- 节点内**替换 / 清空**图片、视频时压入 undo 历史（`ImageNode` / `VideoNode` 调用 `_pushHistory()`），`Ctrl+Z` 可撤销。

## 二、Phase 2 · 拖线即生成
- 从节点输出圆点拖出连线、松手落在**空白画布**时，弹出"引用该节点生成"菜单（文本 / 图片 / 视频，及占位的视频合成 / 导演台 / 音频 / 脚本 / 参考节点）。
- 选择后在落点创建新节点并**自动连线**，把源节点输出作为新节点输入（图片/视频→参考图，文本→提示词种子）。
- 新增 `canvasStore.createConnectedNode()`；`StudioCanvas` 接 `onConnectStart/onConnectEnd`；新增 `DragConnectMenu` 组件。

## 三、Phase 3–5 · 后端 conan 图片能力（已实测）
- 新增 `modai-image.service.ts`：Gemini 文/图生图 + 反推、GPT Image 文/图生图、Midjourney imagine/blend/upscale/describe、背景移除。统一封装、超时、中文友好错误，并把结果图**转存到本地存储**（防上游过期）。
- 关键结论（实测复核）：平台**所有图片接口同步返回**结果，不需前端轮询；仅视频接口异步。
- 新增 `modai-models.ts` 模型注册表（family / 比例 / 尺寸 / 质量 / 上限），`generation.service` 按 family 路由，并按"有无参考图"**自动判定 T2I / I2I**；Midjourney I2I 走 image-prompt（URL 前置）。
- 新增控制器端点：`POST /api/canvas/image/{reverse-prompt|upscale|blend|remove-bg}`。
- **实测**：`reverse-prompt`（Gemini 反推返回英文提示词，201）、`remove-bg`（抠图成功并本地化为 `…/api/files/static/canvas/*.png`，201）。

## 四、Phase 6 · 动态参数面板
- 生成面板按所选**图片模型 family** 动态显示参数：Gemini → 比例 + 1K/2K/4K；GPT → 尺寸预设（含 2K/4K）+ 质量；Midjourney → 比例。
- 参数随节点记忆（`lastImageParams`），随请求 `params` 透传后端；新增前端镜像 `lib/modaiModels.ts`。

## 五、Phase 7 · 图片高级功能
- 图片节点 hover 工具栏：**反推**（→ 连出文本节点）、**抠图**（→ 连出透明 PNG 图片节点）。
- Midjourney 生成图若带 `mjTaskId` → 显示 **U1–U4** 放大按钮，结果连出新图片节点。
- 多选 ≥2 张图片 → 顶部批量栏出现**融合**按钮（Midjourney Blend，2–5 张）。
- 新增 `canvasStore.addResultNode()`（生成结果落到已连线的下游新节点）。

## 六、Phase 8 · 标注 → 图生图
- 图片节点"标注"按钮打开标注弹窗：在图上自由圈画（多色/粗细/撤销/清空）+ 文字说明。
- "应用标注并重绘"：原图 + 标注**原分辨率合成 PNG** → 上传 → 以 img2img 重绘到连出的新节点（默认 Gemini）。

## 七、Phase 9 · 火山视频增强（已接入并实测）
- 拿到火山 AI MediaKit 文档后落地。新增后端 `modai-video-edit.service.ts`：覆盖全部 18 个 operation（video.* / audio.* / media.*）的**异步提交 + 轮询**，统一信封/超时/中文报错；状态归一化（PENDING/PROCESSING/COMPLETED/FAILED/CANCELLED → 小写）。
- 新增端点：`POST /api/canvas/video-edit`（提交，返回 `taskId`）、`GET /api/canvas/video-edit/task?taskId=`（轮询，完成回 `resultFiles` / ASR 字幕在 `metadata`）。
- 前端 `lib/videoEdit.ts`：`runVideoEditOp()`（提交后每 5s 轮询至终态）、`autoSubtitle()`（ASR → 取 `metadata.subtitles` → 烧录 add-subtitle 两步链）、`isPubliclyReachable()`（拦截 localhost）。
- 视频节点 hover 工具栏新增：**超分**（video.enhance）、**字幕**（asr→add-subtitle）、**去字幕**（erase-subtitle），结果连出新视频节点（生成中 → 成功/失败）。
- **实测**：提交 `video.trim` → `taskId=425973` → 轮询 PROCESSING→COMPLETED，结果为公网 OSS mp4（平台已转存）。submit/poll 全链路打通。
- ⚠️ **限制**：火山需公网可访问输入 URL；本地上传视频为 `localhost` 地址，前端会提示"需配置公网/OSS"。生成类视频与各 op 结果均落在公网 OSS，可继续链式处理。

## 八、验证
- 后端 `tsc --noEmit` ✅ / `nest build` ✅；前端 `tsc --noEmit` ✅ / `next build` ✅。
- 关键端点 live 实测：反推 ✅、抠图（含本地化转存）✅、火山 video.trim 提交+轮询至完成 ✅。
- 全部改动文件 lint 无错。

## 九、建议手动验收（本批新增）
1. 拖线到空白处 → 出菜单，选"图片" → 新图片节点出现且与源已连线。
2. 选 Gemini/GPT/MJ 不同图片模型 → 参数控件应随之变化（比例 / 尺寸 / 质量）。
3. 用 MJ 生成一张图 → 节点出现 U1–U4，点击应连出放大图。
4. 任一已出图节点 → "反推"连出文本、"抠图"连出透明图。
5. 多选 2–4 张图 → 顶部"融合"，点击连出融合图。
6. 图片节点"标注" → 圈画 + 写说明 → "应用并重绘"应连出重绘中的新节点。

## 十、打磨项（第三批 · 体验对齐竞品）
- **图片节点工具收成「编辑▾」下拉**：把原先散落的反推/抠图/标注按钮统一进一个竞品式下拉菜单，菜单项：高清重绘 / 重绘（标注）/ 擦除（涂抹）/ 抠图 / 裁剪 / 反推提示词；MJ 来源图额外保留 U1–U4 行内放大按钮。每个动作仍**连出新节点**（可回溯/可对比），不原地覆盖。
- **新增 裁剪**（`CropModal.tsx`，纯前端）：在弹窗内拖框选区 → 按原始分辨率导出 PNG → 上传 → 连出新图片节点；不框选则按整图。零 API 成本、秒级完成。
- **新增 高清重绘**：走 `img2img`（gpt-image，`size=2560x1440 / quality=high`）+ 固定提示"保持内容构图风格、提升清晰度细节"，连出高清结果节点。
- **新增 擦除模式**：`AnnotationModal` 增加 `mode="erase"`，红色画笔涂抹要去除的物体，走 i2i + "用周围背景自然填补"提示；与"重绘"复用同一标注画布（归一化坐标，分辨率无关）。
- **Phase 7 拖线整图热区**：`canvasStore` 新增 `connecting` 标志（`StudioCanvas` 在 `onConnectStart/End` 切换）。拖动连线时，图片节点**整卡成为 target 投放区**（覆盖整卡的隐藏 target handle id=`whole`），并实时**压暗 + 跟随鼠标 3D 倾斜 + 高亮描边 + "松开连接到此图"提示**，松手即连。

## 十一、验证（第三批）
- 前端 `tsc --noEmit` ✅（exit 0）；改动文件 lint 无错。
- `api.canvasGenerate` 已支持 `params.size/quality`，高清重绘/标注重绘参数链路打通。
- 待手动验收：① 编辑▾各项连出新节点；② 裁剪框选导出；③ 擦除涂抹重绘；④ 拖线悬停图片卡出现压暗+倾斜，松手成功连线。

## 十二、接入本地 AI 模型（第四批 · 擦除/超分走真模型）
背景：平台图片端点**不支持 mask 蒙版**，纯算法擦除/插值放大追不平竞品。改为接入 **IOPaint（原 Lama Cleaner）本地边车服务**，底层 LaMa 擦除 + RealESRGAN 超分。
- **后端** 新增 `ai-api/iopaint.service.ts`：服务端 `fetch` 原图转 base64 → 调 IOPaint（`/api/v1/inpaint`、`/api/v1/run_plugin_gen`）→ 结果存盘返回本地 URL（顺带绕开浏览器 CORS）。env `IOPAINT_URL` 开关，未配置时返回友好 503，不影响现有功能。
- **后端** `generation.service` 新增 `eraseObject(imageUrl, mask)` / `superResolve(imageUrl, scale)`；controller 新增 `POST /api/canvas/image/erase`、`POST /api/canvas/image/super-res`。
- **前端** `AnnotationModal` 擦除模式改为导出**纯二值蒙版**（黑底白笔触、native 分辨率、轻微膨胀给 LaMa 留余量）——只画笔触不读原图像素，**天然不触发 CORS 污染**；并修复弹窗 apply 成功后未关闭的旧问题。
- **前端** `ImageNode` 编辑▾：擦除 → `canvasErase`(LaMa)；新增「高清放大」→ `canvasSuperRes`(RealESRGAN，**保真不改内容**)；原 i2i 高清更名「AI 重绘增强」（会改内容、二者区分）。
- **已在本机运行并跑通**：独立 venv（`.iopaint-venv`，Python 3.10）安装 torch 2.5.1+cu121 + iopaint 1.6.0，IOPaint 服务运行于 `http://127.0.0.1:8080`（LaMa 在 RTX 4090 GPU、RealESRGAN 插件已加载），`backend/.env` 已设 `IOPAINT_URL`。
- **契约校正**：超分端点为 `POST /api/v1/run_plugin_gen_image`（请求体 `{name:'RealESRGAN',image,scale}`），非最初假设的 `/run_plugin_gen`；inpaint 为 `POST /api/v1/inpaint`（`{image,mask}` base64，返回二进制 PNG）——均经 OpenAPI 核对。
- **端到端实测（穿过我们后端）**：
  - 擦除：128×128 测试图（中心红块）+ 白色蒙版 → `201`，结果中心像素 `(188,187,188)`＝背景灰，红块被 LaMa **干净填补**。
  - 超分：128×128 → **256×256**（RealESRGAN 2x），`201`，返回本地化 URL 可正常访问。
  - 未配 `IOPAINT_URL` 时两端点返回 `503 本地 AI 图像服务未启用`，降级正确。
- 后端/前端 `tsc --noEmit` 均 ✅。
- **启动备忘**：`.\.iopaint-venv\Scripts\python.exe -m iopaint start --model=lama --enable-realesrgan --realesrgan-model realesr-general-x4v3 --device=cuda --port=8080`。超分插件默认在 CPU，如需 GPU 加速可加 `--realesrgan-device cuda`。动漫图可换 Real-CUGAN（[bilibili/ailab Real-CUGAN](https://github.com/bilibili/ailab/blob/main/Real-CUGAN/README_EN.md)），照片/通用用 RealESRGAN。

## 十三、IOPaint 边车 Docker 化（第五批 · 摆脱污染 venv）
背景：本机 Python 被全局 `PIP_TARGET=D:\PythonPackages` + `PYTHONPATH` 污染，venv 是"假隔离"。改为用 **Docker GPU 容器**封装 IOPaint，宿主只需 Docker，权重外挂、可移植。
- **新增 `docker/iopaint/Dockerfile`**：`FROM pytorch/pytorch:2.5.1-cuda12.1-cudnn9-runtime`（torch+CUDA 预装）→ apt 装 `libgl1/libglib2.0-0` → `pip install iopaint==1.6.0`；`ENTRYPOINT` 启 LaMa + RealESRGAN（`--realesrgan-device cuda --device=cuda --host=0.0.0.0 --port=8080`）。
- **新增 `docker-compose.iopaint.yml`**：服务 `iopaint`，`gpus: all`，发布 `8080:8080`，挂载 `./models/iopaint/torch → /root/.cache/torch`（权重项目内、首启**不依赖 GitHub**），`restart: unless-stopped`。
- **权重**：`big-lama.pt`(205MB) + `realesr-general-x4v3.pth`(4.9MB) 复制到 `models/iopaint/torch/hub/checkpoints/`，`.gitignore` 忽略 `models/`（大文件，按机器/Git LFS 单独下发）。
- **`start-all.ps1`** 第 1 步改为 `docker compose -f docker-compose.iopaint.yml up -d`（替代 venv 脚本）；`backend/.env` 的 `IOPAINT_URL=http://127.0.0.1:8080` 不变。
- ⚠️ **国内网络两大坑（已解决，迁移必看）**：
  1. **Docker Hub 被墙**：基础镜像走加速器拉取——`docker.1ms.run` 不提供 pytorch 大层/nvidia-cuda，最终用 **`docker.m.daocloud.io/pytorch/pytorch:...`** 拉通；Dockerfile 已改用该前缀。
  2. **宿主靠本地代理上网（127.0.0.1:1080）**：容器内访问不到该代理，导致构建期 apt/pip 失败。Dockerfile 内已 `env -u http_proxy ...` **绕开代理** + 改用**清华域名源**（apt 走 `mirrors.tuna`、pip 走 `pypi.tuna`，国内直连无需翻墙）。
- **端到端实测（直连容器 8080，与后端同契约）**：擦除 `200 / 0.92s`，红块被擦除（中心像素 `(254,254,254)`）；RealESRGAN x2 `200 / 0.22s`，256→512。日志确认 **RealESRGAN/LaMa 均在 `Device.cuda`**、权重从挂载卷加载、Uvicorn 跑在 `0.0.0.0:8080`。0.22s 即 GPU 速度。
