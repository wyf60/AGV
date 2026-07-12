# 2026-06-09 开发日志：资产关联与AI角色重构

## 一、总体目标

解决三个核心问题：
1. **共用道具一致性** — 同一道具在不同角色/场景中外观不统一
2. **场景地点关联** — 同一地点的不同场景（内外景、不同时间）视觉风格不一致
3. **AI 角色错位** — 美术生成阶段的 AI 对话角色应该是"视觉总监陈墨"而非"编剧老赵"

## 二、数据模型变更

### 新建实体

| 文件 | 说明 |
|------|------|
| `backend/src/entities/location.entity.ts` | Location（物理地点）独立实体 |

Location 字段：
- `name` — 核心地名（如"夏朝都城"）
- `locationType` — "内" / "外" / "内外"
- `fixedDescription` — 建筑/地理/植被等永久性元素描述
- `canonicalImageUrl` — 干净背景板（无人物、中性光照）
- `birdEyeUrl` — 鸟瞰图

### 修改实体

| 实体 | 新增字段 | 说明 |
|------|---------|------|
| Scene | `locationId` | 关联 Location |
| Scene | `instanceDescription` | 该实例特有的时间/氛围/人群描述 |
| Scene | `timeOfDay` | 清晨/午后/黄昏/深夜等 |
| Scene | `weather` | 晴/阴/雨/雪/雾 |
| Scene | `crowdLevel` | empty/sparse/moderate/crowded |
| Prop | `sourceSheetCropUrl` | 从设定稿 AI 裁切的配饰局部图 |
| Prop | `canonicalImageUrl` | 道具标准正面产品图（首次生成快照） |
| Project | `locations` | OneToMany 关联 Location |

## 三、后端管线改造

### 3.1 结构化阶段（structurize）

- 新增 `parseSceneHeading()` 方法，从场景头（如"日 外 夏朝都城-城门广场"）中提取：
  - `locationName`（核心地名）
  - `locationType`（内/外）
  - `timeOfDay`（时间段）
- 新增 `locationAggregate`，按地点聚合多个场景
- 创建 Location 实体，Scene 通过 `locationId` 关联

### 3.2 描述增强（enhanceScenes）

- LLM prompt 改为要求输出两层描述：
  - `locationFixed` → 写入 Location.fixedDescription（建筑/地理等不变元素）
  - `instanceVariable` → 写入 Scene.instanceDescription（时间/天气/人群等可变元素）
- 同一 Location 下所有 Scene 共享同一份 locationFixed

### 3.3 场景生图（generateSceneImages）— 三步级联

```
Step 1: Location 背景板生成
  外景优先 → 内景用外景背景板做 img2img 参考

Step 2: Location 鸟瞰图生成
  基于背景板 img2img

Step 3: 各 Scene 实例图
  从 Location 背景板派生（img2img）
  prompt 中注入 instanceDescription（时间/天气/人群）
```

### 3.4 道具生图（generatePropImages）— 参考图优先级链

```
优先级 1: prop.sourceSheetCropUrl（设定稿裁切图）
优先级 2: 角色设定稿（characterSheetUrl）
优先级 3: 角色正视图（imageUrl）
优先级 4: 风格参考图（anchorImage / styleRef）
```

- 共用道具（多角色共享）：prompt 强调"物件固有外观，不随持有者变化"
- 生成完成后自动写入 `prop.canonicalImageUrl`

### 3.5 设定稿配饰裁切（extractPropsFromSheet）

- 设定稿生成后自动触发（非阻塞）
- Vision AI（GPT-4V）分析设定稿，识别配饰的 bounding box
- sharp 按坐标裁切 → 上传存储 → 写入 `prop.sourceSheetCropUrl`

### 3.6 角色生图（generateCharacterImages）

- 配饰道具的 canonicalImageUrl 注入 prompt：
  "配饰造型必须与标准产品图一致"
- 共用道具也纳入配饰标注

### 3.7 AI 角色对齐

- `enhanceCharacters`、`enhanceScenes`、`enhanceProps` 的 LLM role 从 `screenwriter` 改为 `artist`
- `STAGE_THINKING` 中 characters/scenes/props 阶段角色改为"视觉总监陈墨"
- `handleUserChat()` 按项目阶段路由到不同 AI 角色：

| 阶段 | AI 角色 | 说明 |
|------|---------|------|
| Step1（剧本） | 编剧老赵 | screenwriter |
| Step2（美术） | 视觉总监陈墨 | artist |
| Step3（分镜） | 导演James | director |

## 四、新增 API

| 端点 | 方法 | 说明 |
|------|------|------|
| `/api/projects/:id/locations` | GET | 获取项目所有地点 |
| `/api/projects/:id/locations/:locationId` | PATCH | 更新地点信息 |
| `/api/projects/:id/props/:propId/sheet-crop` | POST | 更新道具设定稿裁切图 |
| `/api/pipeline/:projectId/chat` | POST | 新增 `stage` 参数 |

## 五、前端变更

### 类型定义
- 新增 `Location` 接口
- `Scene` 增加 locationId/instanceDescription/timeOfDay/weather/crowdLevel
- `Prop` 增加 sourceSheetCropUrl/canonicalImageUrl
- `Project` 增加 locations 数组

### UI 改造

| 组件 | 改动 |
|------|------|
| `Step2Assets.tsx` | 场景 tab 按 Location 分组展示，每组显示背景板缩略图、内/外景 Badge、可折叠；每个场景卡片显示 timeOfDay 和 weather Badge |
| `PropDetailPanel.tsx` | category 分段选择器（角色配饰/场景道具/共用道具）；共用道具自动开多角色选择；设定稿裁切图预览 |
| `AIChatPanel.tsx` | 接收 stage 参数，传递给后端 |
| `FloatingChatButton.tsx` | 按当前步骤传递 stage |
| `Step1ScriptOutline.tsx` | 补充 stage="step1" |

## 六、修改文件清单

```
backend/src/entities/location.entity.ts          (新建)
backend/src/entities/scene.entity.ts              (修改)
backend/src/entities/prop.entity.ts               (修改)
backend/src/entities/project.entity.ts            (修改)
backend/src/entities/index.ts                     (修改)
backend/src/modules/ai-pipeline/ai-pipeline.module.ts    (修改)
backend/src/modules/ai-pipeline/ai-pipeline.service.ts   (修改)
backend/src/modules/ai-pipeline/ai-pipeline.controller.ts (修改)
backend/src/modules/project/project.module.ts     (修改)
backend/src/modules/project/project.service.ts    (修改)
backend/src/modules/project/project.controller.ts (修改)
frontend/src/types/project.ts                     (修改)
frontend/src/hooks/useProject.ts                  (修改)
frontend/src/lib/api.ts                           (修改)
frontend/src/lib/mock-data.ts                     (修改)
frontend/src/components/project/step2/Step2Assets.tsx          (修改)
frontend/src/components/project/step2/PropDetailPanel.tsx      (修改)
frontend/src/components/project/step1/AIChatPanel.tsx          (修改)
frontend/src/components/project/step1/Step1ScriptOutline.tsx   (修改)
frontend/src/components/project/FloatingChatButton.tsx         (修改)
```

## 七、测试验证

- 后端 `nest build` 编译通过
- 前端 `next build` 编译通过
- 后端 watch 模式启动成功，新路由已注册，数据库表自动同步
- 需要新建项目或重新跑结构化来测试完整流程
