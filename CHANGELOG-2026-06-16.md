# 2026-06-16 解析引擎全面升级 — 数据零丢失防御 + 三阶段渐进式解析

## 一、升级背景

在实际使用中发现以下核心问题：

1. **角色/服饰丢失** — LLM 解析返回了正确的角色和服饰信息，但平台在落库、增强等环节存在数据丢失链路
2. **JSON 解析脆弱** — 单次全量 JSON 解析依赖模型一次性输出完美结构，一旦 token 截断或格式偏差就全量降级为正则
3. **并发安全问题** — 用户双击按钮、前端重复提交导致后端并发操作数据库，出现 cascade 覆盖
4. **增量能力缺失** — diff 提取后的增强步骤仍然全量执行，浪费时间和 token

本次升级包含 **24 项修改**，分为 4 个优先级层次。

---

## 二、P0 — 数据零丢失防御（11 项）

### 2.1 角色回填保险

**问题**：LLM 有时不把场景中的角色写入顶层 `allCharacters`，导致角色被遗漏。

**修复**（两层保险）：
- `screenwriter.agent.ts` — `normalizeParsedEpisode` 完成后，遍历所有 scenes 的 characters 和 blocks 中的 character 字段，补充到 allCharacters
- `ai-pipeline.service.ts` — `structurizeEpisodes` 和 `diffStructurize` 的聚合循环中，从 scenes/blocks 二次补全 characterAggregate

### 2.2 服饰过滤放宽

**问题**：之前 `.filter(c => c.description)` 把只有 label 无 description 的服饰直接丢弃。

**修复**：改为 `.filter(c => c.label || c.description)`，有 label 就保留。description 在后续增强阶段由 AI 补全。

### 2.3 解析失败追溯

**问题**：fallback 降级后，LLM 原始输出丢失，无法排查解析失败原因。

**修复**：`fallbackParseFromText` 新增 `rawLlmOutput` 参数，LLM 原始输出的前 1500 字保存到 `parseNote`，同时输出到日志。

### 2.4 Appearance 保护机制增强

**问题**：只保护 `imageUrl` 或 `COMPLETED` 状态的 appearance，导致：
- 有 description 但尚未生图的 appearance 被删除
- 正在生图（`GENERATING`）的 appearance 被删除

**修复**：`hasProtectedAppearance` 扩展为检查 4 个条件：

```typescript
a.imageUrl || a.description || a.status === AssetStatus.COMPLETED || a.status === AssetStatus.GENERATING
```

### 2.5 服饰自动补全（太康核心修复）

**问题**：LLM 返回了太康的两套服饰（朝服+猎装），但 `enhanceCharacters` 只更新已有 appearance，不创建缺失的。

**修复**（两个场景）：
- **已有 appearance 时**：LLM 返回的 costumes 中，匹配不到已有 appearance 的自动创建为"造型变体"
- **无 appearance 时**：多套 costumes 全部创建（基础形象 + N 个造型变体，带 parentId 层级关系），不再只取 `costumes[0]`

### 2.6 解析源统一

**问题**：`structurizeEpisodes` 和 `diffStructurize` 使用 `episode.originalScriptContent || episode.scriptContent`，导致用户编辑后的剧本修改不生效。

**修复**：统一改为读取 `episode.scriptContent`（用户最新版本）。`originalScriptContent` 仅作为原始快照保留。

### 2.7 并发锁加固

**问题**：`confirmScript` 没有 `withProjectLock`，双击按钮触发并发操作。

**修复**：`confirmScript` 拆分为外层加锁 + `_confirmScriptInner` 内层执行。

### 2.8 Cascade 防护全覆盖

**问题**：`enhanceScenes` 和 `enhanceProps` 使用 `save()` 更新描述，触发 TypeORM cascade 可能覆盖子实体。

**修复**：
- `enhanceScenes` — `sceneRepo.save(scene)` 改为 `sceneRepo.update(scene.id, { description, instanceDescription, ... })`
- `enhanceProps` — `propRepo.save(prop)` 改为 `propRepo.update(prop.id, { description, ... })`
- `locationRepo.save(loc)` 同样改为 `locationRepo.update(locId, { fixedDescription, ... })`

---

## 三、P1 — 补强保险 + 交互优化（7 项）

### 3.1 角色名标准化

所有角色名收集处增加 `normalizeCharName()`，去除零宽字符（`\u200B-\u200D`、`\uFEFF`、`\u00A0`）、多余空格、首尾空白。防止 LLM 输出的角色名因不可见字符导致匹配失败。

### 3.2 前端操作分离

之前只有一个「重新提取资产」按钮，现在分为两个独立按钮：

| 按钮 | 功能 | 适用场景 |
|------|------|---------|
| 重新提取资产 | Diff 对比当前资产与剧本，预览变更后确认 | 剧本修改后，只想更新受影响的资产 |
| 重新解析剧本 | 基于当前剧本内容完全重新结构化+提取+增强 | 大幅修改剧本后需要全量重建 |

### 3.3 按钮防重复点击

- 「确认剧本」按钮加 `disabled` 状态，点击后显示 loading 动画
- 「重新提取资产」和「重新解析剧本」互斥 disabled
- 所有按钮处理中显示 spinner + 状态文字

### 3.4 增量增强

`applyDiffStructurize` 中调用 `enhanceCharacters/Scenes/Props` 时传入 `entityIds`，只增强新增或需要更新的实体，避免全量重跑。

### 3.5 天气/人群密度提取

| 字段 | 类型 | 取值 | 说明 |
|------|------|------|------|
| `weather` | `string \| null` | 晴/阴/雨/雪/雾/风沙/null | 从剧本描写推断 |
| `crowdLevel` | `string \| null` | 空旷/稀疏/适中/密集/拥挤/null | 从画面描写推断 |

全链路打通：
- `ParsedScene` 类型定义 → `normalizeParsedEpisode` 解析 → prompt 示例 → sceneAggregate 聚合 → Scene 实体落库

---

## 四、P2 — 系统完善（2 项）

### 4.1 完整性校验

`confirmScript` 流程末尾自动校验：
- 每个角色至少有 1 个 appearance 带 description
- 主角（PROTAGONIST）必须有角色描述

不满足时通过导演 James 的对话消息提醒用户。

### 4.2 增量摘要更新

`applyDiffStructurize` 完成后自动调用 `generateDeepSummary` 更新项目摘要，与 `confirmScript` 流程对齐。摘要更新失败不阻塞主流程。

---

## 五、P3 — 三阶段渐进式解析架构（4 项）

### 5.1 设计思路

原有 `parseScript` 要求 LLM 一次性输出完整 JSON（场景+blocks+角色+服饰+道具+摘要），对模型能力和 maxTokens 要求极高。三阶段架构将大任务拆分为小任务，每阶段独立调用，失败互不影响：

```
Phase 1: parseScriptSkeleton    → 场景列表 + 角色名单 + 主角（极简 JSON）
Phase 2: parseSceneBlocks       → 逐场景 blocks + 道具（可 3 场景并行）
Phase 3: analyzeCharacterCostumes → 角色服饰变化识别
```

### 5.2 "服饰"升级为"视觉状态"

`characterCostumes` 提取从仅关注服饰变化，升级为识别所有影响画面呈现的外观变化：

| 变化类型 | 示例 | label 示例 |
|---------|------|-----------|
| 服饰变化 | 朝服→猎装→囚衣 | "朝服"、"猎装" |
| 发型/胡须 | 无须→蓄须、长发→剃度 | "老年蓄须"、"剃度" |
| 年龄/体态 | 少年→青年→老年、健壮→消瘦 | "青年"、"老年" |
| 伤痕/残疾 | 战后面部伤疤、断臂 | "战后伤疤" |
| 特殊状态 | 落魄流浪、乔装商人、浑身泥泞 | "囚禁状态"、"乔装商人" |

AI 增强阶段 `enhanceCharacters` 的 prompt 同步升级：
- "服装变体"末尾标注保持五官一致、仅改变服饰
- "状态变体"（年龄/伤痕/胡须等）末尾明确写出哪些特征变化了、哪些保持一致

### 5.3 三个新方法

| 方法 | 输入 | 输出 | token 消耗 |
|------|------|------|-----------|
| `parseScriptSkeleton` | 全文 | scenes[], allCharacters[], protagonists[] | ~0.5x 原文长度 |
| `parseSceneBlocks` | 单场景文本 + 角色列表 | blocks[], props[] | ~3x 场景文本长度 |
| `analyzeCharacterCostumes` | 全文 + 角色名单 | characterCostumes[] | ~300 token/角色 |

### 5.3 组合调用与降级策略

新增 `parseScriptPhased` 方法将三阶段串联，包含：
- `splitSceneTexts`：根据场景标题从原文中切割每个场景的文本片段
- Phase 2 以 3 场景为一批并行调用
- 道具自动去重

降级链路：

```
parseScript（全量一次性）
  ↓ 失败
parseScript（重试，更严格 prompt + 更高 maxTokens）
  ↓ 失败
parseScriptPhased（三阶段渐进式）
  ↓ 失败
fallbackParseFromText（正则降级 + 保存原始输出）
```

---

## 六、修改文件清单

```
backend/src/modules/screenwriter-agent/screenwriter.types.ts    (修改：ParsedScene 新增 weather/crowdLevel)
backend/src/modules/screenwriter-agent/screenwriter.agent.ts    (修改：P0-1/2/3 + P1-7 + P3-1/2/3/4)
backend/src/modules/ai-pipeline/ai-pipeline.service.ts          (修改：P0-4~11 + P1-1/2/5 + P2-1/2)
frontend/src/lib/api.ts                                         (修改：新增 reparseScript 方法)
frontend/src/components/project/step1/ScriptContent.tsx          (修改：P1-3/4)
```

---

## 七、验证

- 后端 `tsc --noEmit` 编译通过
- 前端 `tsc --noEmit` 编译通过
- 无 lint 错误
