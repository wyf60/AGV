# AGV Visual Design Guide

更新日期：2026-07-05

本文档记录 AGV 当前已确认的视觉方向，后续页面开发、组件新增、视觉微调优先按本文规则执行。本文不是最终冻结稿，允许继续迭代，但新增设计应先保持这套语言的一致性。

## 设计目标

AGV 的视觉方向是极简科技风、暗色电影感、半透明玻璃界面。整体应像一个创作工作台，而不是传统后台系统。

关键词：

- 暗色电影感背景
- 半透明玻璃胶囊
- 低饱和青蓝微光
- 大面积留白和低噪声
- 功能复杂但视觉克制
- 语义色可区分，但不能高饱和抢画面

## 全局视觉基调

主背景使用深黑到近黑渐变，并辅以极弱的青蓝/靛蓝径向光：

- 基础黑：`#050607`
- 页面深灰：`#090a0d`
- 青蓝光：`rgb(34 211 238 / 0.06-0.10)`
- 靛蓝光：`rgb(99 102 241 / 0.06-0.10)`

全局暗色页面优先使用：

- `agv-cinematic-page`
- `agv-dark-scope`
- `agv-glass-panel`

对应位置：

- `/frontend/src/app/globals.css`

## 玻璃材质

玻璃容器应满足：

- 边框：白色低透明，通常 `white/10` 左右。
- 背景：白色低透明，通常 `white/[0.045]` 到 `white/[0.075]`。
- 阴影：黑色大阴影 + 内部顶部 1px 高光。
- 模糊：`backdrop-blur-xl` 或 `backdrop-blur-2xl`。

推荐形态：

- 页面主卡片：`rounded-2xl`
- 大输入区：`rounded-[1.75rem]`
- 主操作按钮：`rounded-full`
- 工具按钮：圆形或胶囊，避免直角矩形按钮

避免：

- 纯白卡片
- 传统后台灰色表格
- 高饱和紫色渐变按钮
- 大面积单色块
- 浅色主题组件直接嵌入暗色页面

## 文字层级

暗色页面不要大量使用纯白文字。文字应按层级降低透明度：

- 主标题：`text-white/70` 到 `text-white/86`
- 主要正文：`text-white/62` 到 `text-white/78`
- 次级说明：`text-white/34` 到 `text-white/50`
- 辅助标签：`text-white/28` 到 `text-white/42`

首页标题可以有电影感，但不应比输入胶囊更抢眼。

## 首页

首页的核心规则：

- 默认展示窄长半透明胶囊输入区。
- 胶囊左右半圆，中心文字为“一念成卷”。
- 点击胶囊后展开完整剧本生成模块。
- 复杂配置项默认不要抢第一视觉。

当前实现位置：

- `/frontend/src/app/page.tsx`

首页背景使用视频/图片底层时，应保持暗色遮罩，避免主体 UI 读不清。

## 悬浮侧栏

暗色页面统一使用悬浮胶囊侧栏。

规则：

- 左侧垂直居中。
- 不贴边铺满高度。
- 使用圆形图标按钮。
- 当前项使用青蓝低亮光效。
- hover 时轻微上浮。
- tooltip 使用暗色玻璃浮层。

当前实现：

- 普通页面侧栏：`/frontend/src/components/layout/AppSidebar.tsx`
- 画布侧栏：`/frontend/src/components/studio/LeftPanel.tsx`

适用页面：

- 首页
- 创意列表页
- 设置页
- 项目详情页
- 画布页

## 项目详情页

项目详情页应是“暗色创作流程”，不是后台表单。

规则：

- 步骤条使用玻璃胶囊。
- 内容区使用暗色玻璃卡片。
- 表格使用低亮暗色行，不使用浅灰表格。
- 新增、下载、确认类按钮使用细描边胶囊或低亮主按钮。
- 左侧 AI 创作协助是玻璃面板，不使用浅色聊天面板。

当前重点组件：

- `/frontend/src/app/project/[id]/page.tsx`
- `/frontend/src/components/project/StepNavigation.tsx`
- `/frontend/src/components/project/step1/Step1ScriptOutline.tsx`
- `/frontend/src/components/project/step1/AIChatPanel.tsx`
- `/frontend/src/components/project/step1/ScriptContent.tsx`
- `/frontend/src/components/project/step2/Step2Assets.tsx`
- `/frontend/src/components/project/step3/Step3Storyboard.tsx`
- `/frontend/src/components/project/step4/Step4Videos.tsx`

## 画布页

画布是高密度功能区，可以比首页更工具化，但必须保持同一套暗色玻璃语言。

规则：

- 左侧节点/工具栏使用悬浮胶囊。
- 画布全宽铺开，侧栏作为浮层，不挤压画布。
- 顶部工具栏保持低亮、轻量、半透明。
- 节点卡片使用 obsidian 风格暗色玻璃。
- 连接线、连接点、选区使用低亮青蓝。
- MiniMap 使用暗色玻璃，不使用亮色底。

### 画布连接线

连接线表达的是关系状态，不表达卡片类型。文本、图片、视频的类型色只留在节点图标、标签或小面积状态上，避免和关系状态混淆。

连接线状态：

- 默认线：`1px` 低亮灰蓝静态线，仅表达存在连接。
- 成功关联线：点击节点或选择节点后，仅一跳输入/输出关系出现极细青蓝柔光擦亮段。
- 失败默认线：如果目标节点生成失败，指向该节点的连接保持 `1px` 暗铜棕静态线，持续可见但不抢眼。
- 失败关联线：点击失败链路两端相关节点时，失败线使用暗铜棕柔光擦亮段，亮度低于成功关联线。
- 非关联线：即使存在失败，也保持默认低亮状态，不参与动效。

交互逻辑：

- 点击 A，若链路为 `A -> B`，只高亮 `A -> B`。
- 点击 B，若链路为 `A -> B -> C`，高亮 `A -> B` 和 `B -> C`。
- 点击 C，若链路为 `B -> C -> D`，高亮 `B -> C` 和 `C -> D`。
- 点击 D，仅高亮 `C -> D`。

禁止：

- 箭头
- 端点圆点
- 输入/输出点
- 实色短横线
- 硬边矩形光块
- 粗霓虹线
- 纯红失败线

当前实现：

- `/frontend/src/app/creative/[id]/page.tsx`
- `/frontend/src/app/creative/[id]/studio.css`
- `/frontend/src/components/studio/LeftPanel.tsx`
- `/frontend/src/components/studio/Toolbar.tsx`
- `/frontend/src/components/studio/StudioCanvas.tsx`
- `/frontend/src/components/studio/edges/DeletableEdge.tsx`
- `/frontend/src/components/studio/NodeGeneratePanel.tsx`
- `/frontend/src/components/studio/nodes/TextNode.tsx`
- `/frontend/src/components/studio/nodes/ImageNode.tsx`
- `/frontend/src/components/studio/nodes/VideoNode.tsx`

画布专用类：

- `studio-obsidian-panel`
- `studio-obsidian-node`
- `studio-obsidian-menu`
- `studio-glass-control`
- `studio-primary-action`

## 语义色

AGV 可以保留功能区分色，但必须低饱和、低亮度，并嵌入玻璃系统。

建议语义：

- 文本节点：青蓝，接近 `#7dd3fc`
- 图片节点：低饱和绿，接近 `#34d399`
- 视频节点：低饱和琥珀，接近 `#fbbf24`
- 成功状态：低亮绿
- 警告状态：低亮琥珀
- 错误状态：深酒红/玫瑰红，不使用刺眼纯红
- 主操作：青蓝玻璃按钮

使用方式：

- 图标可使用语义色。
- 背景只使用对应色的 `0.04-0.12` 透明度。
- 边框只使用对应色的 `0.12-0.24` 透明度。
- 错误状态必须可见，但不应盖过整个画布氛围。

避免：

- `bg-indigo-600`
- `from-indigo-500 to-purple-600`
- `bg-red-500/80`
- 大面积 `bg-white`
- 明亮 `text-indigo-600` 出现在暗色页面主界面

## 按钮规则

主按钮：

- 胶囊形态。
- 青蓝低亮背景。
- 轻微 glow。
- hover 时背景提高一档，不做强烈渐变。

次按钮：

- 透明或 `white/[0.055]`。
- 白色低透明文字。
- hover 增加边框和微弱青蓝背景。

工具按钮：

- 圆形优先。
- 使用 lucide icon。
- hover 轻微上浮或提高亮度。

不要在暗色页混用浅色 outline 按钮。

## 动效规则

动效应轻，不要喧宾夺主：

- hover 上浮：`-translate-y-0.5`
- hover glow：低亮青蓝阴影
- 生成中：细 shimmer 或呼吸光
- 页面入场：短 `fade-in-up`
- 画布连接：连接点轻微发光

避免：

- 大幅移动
- 高速循环动画
- 大面积闪烁
- 过强的霓虹边框

## 空状态

空状态可以极简，但不能像未完成页面。

建议：

- 保留背景网格/光晕。
- 提供一个低亮的状态文字或入口按钮。
- 主操作按钮仍使用青蓝玻璃。
- 不要让页面只剩空背景和高饱和紫色按钮。

## 后续开发约束

新增页面或组件时：

1. 先判断页面是否属于暗色创作流。
2. 暗色创作流优先使用 `agv-cinematic-page` 和 `agv-glass-panel`。
3. 侧栏优先使用悬浮胶囊。
4. 表单、表格、弹窗不要直接使用浅色组件。
5. 语义色只用于识别和状态，不作为大面积主题色。
6. 主操作统一青蓝玻璃按钮。
7. 如果出现不协调，优先检查是否有 `bg-white`、`bg-gray-50`、`text-gray-800`、`bg-indigo-600`、紫色渐变残留。

后续如果继续调整视觉，请优先维护本文档，使它和实际代码保持一致。
