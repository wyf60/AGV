# 开发计划 · master

> 画布体验修复/增强 + conan ModAI 图片接入 + 视频合成增强
> 最近更新：2026-06-18

## 进度总览

| 阶段 | 内容 | 状态 |
|---|---|---|
| Phase 0 | 环境修复 | ✅ 已完成 |
| Phase 1 | 本地上传/替换/删除 + 智能落点（含修 bug） | ✅ 已完成（撤销历史已补） |
| Phase 2 | 拖线即生成（连接式建节点） | ✅ 已完成 |
| Phase 3 | 后端 conan 图片服务 | ✅ 已完成（已实测） |
| Phase 4 | 模型注册表 + 路由 + 自动 T2I/I2I | ✅ 已完成 |
| Phase 5 | 新能力控制器端点（反推/upscale/blend/抠图） | ✅ 已完成（反推/抠图已实测） |
| Phase 6 | 前端动态参数面板（比例·尺寸） | ✅ 已完成 |
| Phase 7 | 图片高级功能与交互（反推/MJ放大/Blend/抠图/整图热区） | ✅ 已完成 |
| Phase 11 | 打磨：编辑▾下拉 + 高清/擦除/裁剪 + 拖线整图热区 3D | ✅ 已完成 |
| Phase 8 | 标注 → 图生图 | ✅ 已完成 |
| Phase 9 | 火山视频增强（超分/字幕/去字幕，视频合成画布） | ✅ 已完成（trim 提交+轮询已实测） |
| Phase 10 | 验证与交付 | ✅ tsc/lint/build 全过 + CHANGELOG |

**建议执行顺序**：Phase 0 → 1 → 2 → 3 → 4 → 6 → 5 → 7 → 8 → 9 → 10

> 2026-06-18 更新：Phase 1–10 全部完成并验证（详见 `CHANGELOG-2026-06-18.md`「第二批」）。
> Phase 9 火山输入需公网 URL（本地上传视频会提示配置 OSS）；Phase 7 的"整图连接热区"3D 视觉已落地（Phase 11）。

---

## 关键架构结论（实测校准，2026-06-18）

- **所有图片接口都是同步阻塞返回**（Gemini、GPT Image、MJ imagine/blend/upscale/describe、remove-bg、reverse-prompt）——平台兜住上游异步，调用直接拿 `data.resultFiles`。**图片侧无需轮询层。**
- `/tasks/{id}/params` **不返回 `resultFiles`**（只回 parameters/inputFiles/metadata 为 JSON 字符串 + status/progress），是"查入参+状态"的辅助接口，图片流程用不到。
- **只有视频是真异步**：`veo3/poll-operation`、`seedance/poll-task` 才需轮询，且返回 `data.resultFiles`。复用现有视频轮询器。
- 统一信封：成功 `{success:true, data:{ resultFiles[], metadata, taskId }}`；MJ describe → `data.metadata.descriptions[4]`；reverse-prompt → 顶层 `data.prompt`；失败 `{success:false, error}`。
- 后端 `.env` 已配 `MODAI_BASE_URL` + `MODAI_API_KEY`（指向 conan 平台）。

### 完整 API 全景（文档站扒取）
- 图片：`gemini/text-to-image`、`gemini/image-to-image`、`gemini/reverse-prompt`、`azure-openai/text-to-image`、`azure-openai/image-to-image`、`midjourney/imagine`、`midjourney/upscale`、`midjourney/describe`、`doubao/text-to-image`、`doubao/image-to-image`、`image/remove-background`
- 视频：`veo3/text-to-video`、`veo3/image-to-video`、`veo3/poll-operation`、`seedance/text-to-video`、`seedance/image-to-video`、`seedance/poll-task`
- 火山视频剪辑：`volcengine/video/{concat,trim,speed,flip,add-subtitle,add-image,enhance,enhance-generative,erase-subtitle,erase-subtitle-pro,segment-scenes}`、`volcengine/media/{asr-subtitles,mux-audio-video}`、`volcengine/audio/{concat,trim,extract,mix,speed}`、`volcengine/tasks`（轮询）
- 任务：`tasks/{taskId}/params`（查参数+状态）

---

## 轨道一 · 画布体验修复与增强

### Phase 0 · 环境修复 ✅
- 确认当前为单一 dev 实例（前端 :3000 + 后端 nest watch），无重复进程。
- 修改均 HMR 友好 + tsc 干净，保存即热更新；浏览器 Ctrl+F5 即可见。
- 「测旧代码」根因：历史多实例 + 编译错误打断 HMR。

### Phase 1 · 本地上传 / 替换 / 删除 + 智能落点（含修 bug）✅
**改动文件**
- 后端 `file.controller.ts`：30MB 死限 → 按类型分级（图 `MAX_IMAGE_UPLOAD_MB`=30 / 视频 `MAX_VIDEO_UPLOAD_MB`=500，走 env），multer 硬顶 1GB，超限友好中文提示。
- 后端 `.env.example`：补两个上限配置。
- 前端 `lib/uploadFile.ts`（新）：公用上传工具，失败抛中文错误。
- 前端 `stores/toastStore.ts` + `components/studio/StudioToaster.tsx`（新）：全局 toast。
- 前端 `canvasStore.ts`：`placeInView()`（视口中心 + 避让已有节点找空位）+ 视口中心解析器。
- 前端 `StudioCanvas.tsx`：注册视口中心；拖放上传用公用工具 + toast；挂载 Toaster。
- 前端 `LeftPanel.tsx`：新建/上传都用 `placeInView()`；上传中转圈；成功/失败 toast。
- 前端 `ImageNode.tsx` / `VideoNode.tsx`：空节点"上传本地"按钮、hover"替换"、头部"清空内容"。

**验证**：前后端 tsc 通过；lint 无错；40MB 视频上传 201、35MB 图片被拒并提示；存档不受污染。

**待完善**
1. 节点内上传/替换/清空未入 undo 历史（建议加 `_pushHistory()`）。
2. 大视频走内存存储，后续改磁盘/流式。
3. 上传无百分比进度（可用 XHR 进度回调）。
4. 上传素材当参考图的闭环依赖 Phase 2。
5. 上传 URL 为 `localhost`，多端访问需换 `FILE_BASE_URL`/真 OSS。

### Phase 2 · 拖线即生成（连接式建节点）⬜
- `StudioCanvas` 补 `onConnectStart`/`onConnectEnd`：落点为空白 → 弹"引用该节点生成"菜单。
- 新 `DragConnectMenu`（文本/图片/视频/视频合成/导演台/音频/脚本，未开放置灰）。
- store 加 `createConnectedNode(sourceId, type, position)`：建节点 + 连边，源产出预填为新节点输入（图→参考图、文本→提示词）。

---

## 轨道二 · 图片生成接入（conan ModAI）

### Phase 3 · 后端 conan 图片服务 ⬜
新 `backend/src/modules/ai-api/modai-image.service.ts`：`geminiT2I/I2I/reversePrompt`、`gptT2I/I2I`、`mjImagine/Blend/Upscale/Describe`、`removeBackground`。统一拆信封、`resultFiles` 转存本地、180s 超时、中文报错。全同步。

### Phase 4 · 模型注册表 + 路由 + 自动 T2I/I2I ⬜
`modai-models.ts` 能力表（ratio/size/quality/数量上限/是否 I2I/多图）；`generation.service.ts` 按模型路由（老模型保留）；按有无参考图自动判定 T2I/I2I；写 `GenerationHistory`。

### Phase 5 · 新能力控制器端点 ⬜
`/canvas/image/reverse-prompt`、`/upscale`、`/blend`、`/remove-bg` + DTO 校验。

### Phase 6 · 前端动态参数面板 ⬜
`NodeGeneratePanel` + 新 `ImageParamPanel`：模型下拉（Gemini/GPT/MJ）；比例·尺寸合并控件（`16:9 · 4K`）；quality/数量/负面词按 schema 显隐；GPT size 约束校验。

### Phase 7 · 图片高级功能与交互 ⬜
反推填词、MJ 4宫格选格放大、多图 Blend、一键抠图、整图连接热区（拖线整图压暗 + 朝光标 3D 倾斜）。

### Phase 8 · 标注 → 图生图 ⬜
图上叠 `<canvas>` 标注层（画笔/框/文字/颜色）；导出标注图；`[原图,标注图]` 作 `inputFileUrls` 做精准局部重绘。

---

## 轨道三 · 视频合成增强

### Phase 9 · 火山 超分 / 字幕 / 去字幕 ⬜
后端 `modai-video-edit.service.ts`（提交→`volcengine/tasks` 轮询，复用泛化视频轮询器）：`enhance/enhance-generative`(超分)、`asr-subtitles`+`add-subtitle`(字幕)、`erase-subtitle(-pro)`(去字幕)。前端挂在"视频合成 Beta"入口下做工具栏。

---

## 轨道四 · 收尾

### Phase 10 · 验证与交付 ⬜
`tsc`/`lint`/`next build` 全过；用 .env Key 实跑每接口回归；写 CHANGELOG + 操作体验自查文档。
