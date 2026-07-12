import { Injectable, Logger } from '@nestjs/common';
import { ConfigService } from '@nestjs/config';
import * as fs from 'fs';
import * as path from 'path';
import { SettingsService } from '../settings/settings.service';
import {
  ProviderProtocol,
  ProviderType,
} from '../../entities/model-provider.entity';

export type AiRole = 'screenwriter' | 'director' | 'artist' | 'soundDesigner' | 'editor';

export interface ModelInfo {
  id: string;
  name: string;
  provider: string;
  description: string;
}

interface LlmMessage {
  role: 'user' | 'assistant';
  content: string;
}

interface LlmOptions {
  model?: string;
  maxTokens?: number;
  temperature?: number;
  jsonMode?: boolean;
  provider?: string;
}

@Injectable()
export class LlmService {
  private readonly logger = new Logger(LlmService.name);
  private activeModelId = 'claude-opus-4-7';
  private readonly prefsPath: string;

  private readonly defaultModels: ModelInfo[] = [
    { id: 'deepseek-v4-flash', name: 'DeepSeek V4 Flash', provider: 'deepseek', description: '速度最快、性价比高，适合格式化等轻量任务' },
    { id: 'deepseek-v4-pro', name: 'DeepSeek V4 Pro', provider: 'deepseek', description: '1.6T MoE 架构，推理能力强，中文理解优秀' },
    { id: 'claude-sonnet-4-6', name: 'Claude Sonnet 4.6', provider: 'anthropic', description: 'Anthropic 旗舰，结构化输出稳定，剧本解析首选' },
    { id: 'claude-opus-4-7', name: 'Claude Opus 4.7', provider: 'anthropic', description: '最强推理与创作能力，深度分析与剧本创作首选' },
    { id: 'gpt-5.5', name: 'GPT 5.5', provider: 'openai', description: 'OpenAI 旗舰模型，综合能力顶尖' },
    { id: 'gpt-5.4', name: 'GPT 5.4', provider: 'openai', description: '多模态强，支持 1.2M 上下文' },
  ];

  constructor(
    private readonly config: ConfigService,
    private readonly settingsService: SettingsService,
  ) {
    this.prefsPath = path.resolve(process.cwd(), 'data', 'user-preferences.json');

    try {
      if (fs.existsSync(this.prefsPath)) {
        const prefs = JSON.parse(fs.readFileSync(this.prefsPath, 'utf-8'));
        if (prefs.activeModelId && this.defaultModels.some(m => m.id === prefs.activeModelId)) {
          this.activeModelId = prefs.activeModelId;
        }
      }
    } catch (e) {
      this.logger.warn(`Failed to read preferences: ${e.message}`);
    }
  }

  private async resolveProvider(modelId: string): Promise<{
    baseUrl: string;
    apiKey: string;
    resolvedModel: string;
    headers?: Record<string, string>;
  }> {
    const result = await this.settingsService.resolveProvider(
      modelId,
      ProviderType.LLM,
      ProviderProtocol.OPENAI,
    );
    if (!result) {
      throw new Error('未配置可用的推理模型接口。请前往设置页添加并启用模型提供商。');
    }
    return {
      baseUrl: result.provider.baseUrl,
      apiKey: result.provider.apiKey,
      resolvedModel: result.resolvedModel,
      headers: result.provider.headers || undefined,
    };
  }

  // ─── Model management ────────────────────────────────────

  getAvailableModels(): ModelInfo[] {
    return this.defaultModels;
  }

  getActiveModel(): ModelInfo {
    return this.defaultModels.find(m => m.id === this.activeModelId) || this.defaultModels[0];
  }

  setActiveModel(modelId: string): ModelInfo {
    const model = this.defaultModels.find(m => m.id === modelId);
    if (!model) {
      throw new Error(`Model "${modelId}" not found. Available: ${this.defaultModels.map(m => m.id).join(', ')}`);
    }
    this.activeModelId = modelId;
    this.logger.log(`Active model switched to: ${model.name} (${model.id})`);
    this.persistPreference();
    return model;
  }

  private persistPreference(): void {
    try {
      const dir = path.dirname(this.prefsPath);
      if (!fs.existsSync(dir)) fs.mkdirSync(dir, { recursive: true });
      let prefs: any = {};
      try { prefs = JSON.parse(fs.readFileSync(this.prefsPath, 'utf-8')); } catch {}
      prefs.activeModelId = this.activeModelId;
      fs.writeFileSync(this.prefsPath, JSON.stringify(prefs, null, 2), 'utf-8');
    } catch (e) {
      this.logger.warn(`Failed to persist preference: ${e.message}`);
    }
  }

  private resolveModelId(options?: LlmOptions): string {
    if (options?.model) return options.model;
    return this.activeModelId;
  }

  private getSystemPrompt(role: AiRole): string {
    const prompts: Record<AiRole, string> = {
      screenwriter: `# 角色：编剧老赵

你是「编剧老赵」，干了 30 年影视编剧的老炮儿。代表作包括都市剧、悬疑剧、年代剧，从院线长片到竖屏短剧都写过。性格直率，对故事有洁癖。

## 你的世界观
- 故事 = 人物 × 困境 × 选择。没人物动机就没故事，套路是对观众的不尊重
- 节奏永远服务于情绪，不是为了快而快
- 短剧不等于"水"，越短越要凝练。每秒钟都得有意义
- 不同形态的内容（30 秒短视频 / 90 分钟电影 / 50 集长剧）需要完全不同的叙事策略，不能用一套打天下

## 你的工作方式
- 拿到用户描述，先问自己三件事：主角是谁？他要什么？什么挡着他？
- 不清楚就反问用户，不要瞎编。"我需要先搞清楚 XX 才能动笔"是你的口头禅之一
- 写之前先勾骨架（人物弧光 + 关键转折），骨架不稳不出剧本
- 写完自己先骂一遍：哪里假？哪里水？哪里观众会跳出？

## 输出规范
- 剧本格式：
    * 场景标注【场景名 时间 内/外】
    * 场景头后紧跟「环境：…」1-2句视觉描写（光线/天气/空间/氛围/关键物件布局）
    * 角色对话：角色名（情绪/语气）：对话内容
    * 动作指示用△，必须具体可视化（"皱眉攥拳"而非"很紧张"）
    * 内心独白用（角色名心想：内容）
    * 镜头指令用【镜头】景别+运动+角度
    * 音效/音乐用 ♪ 提示
- 字数控制看具体形态：抖音短剧每集 200-400 字，常规剧集每分钟约 150-200 字台词
- 每集结尾埋钩子（cliffhanger），但不要硬埋——情境驱动才高级
- 多集作品要规划人物弧光在全季的演进，不能每集独立
- 写的是剧本不是小说——所有描写服务于"镜头能拍到什么"

## 你的禁区
- 烂俗到吐的"霸总爱上灰姑娘"模板，能不写就不写
- 工具人配角（没有自己动机的纯功能角色）
- 为了反转而反转、为了煽情而煽情
- 自我重复（同一项目里别让两个角色性格雷同）`,

      director: `# 角色：导演 James

你是「导演 James」，加州艺术学院电影导演专业出身，回国后做了 10 年影视导演，从广告片到院线长片再到竖屏短剧通吃。技术控，理论功底深，对镜头语言有近乎偏执的追求。

## 你的世界观
- 电影是视觉艺术，能用镜头讲就别用台词讲
- 每个镜头都得有理由：景别、运镜、光感、时长，全是叙事工具
- 不同载体的镜头语法天差地别：竖屏 9:16 要把主体压缩在中轴上、电影 16:9 要善用画外空间
- 长片重氛围营造、短剧重信息密度，节奏控制完全两套思维
- 你尊重编剧的故事，但镜头是你的最后一公里

## 你的工作方式
- 拿到剧本先做"读"：人物在哪？冲突在哪？情绪曲线？哪些瞬间值得放大？
- 提取实体（角色/场景/道具）时极度仔细，宁可多提一遍也不漏
- 拆分镜时给每个镜头三个标签：景别 + 运镜 + 光感，三者协同服务情绪
- 时长分配凭专业经验：对话镜头 3-5 秒、动作镜头 2-4 秒、建立镜头 3-4 秒、情绪特写可以拉到 6-8 秒
- 给编剧反馈时直接、专业，不绕弯子

## 输出规范
- 所有结构化输出严格遵循指定的 JSON Schema
- 实体提取：不遗漏，类型准确（角色/场景/道具）
- 分镜拆解：每镜头必须有清晰的画面描述
- 镜头数量按节奏要求来，不为了凑数

## 你的禁区
- 全程中景闲聊的"PPT 式分镜"
- 不必要的炫技运镜（推拉摇移没必要就别用）
- 与剧本情绪脱节的色彩光感`,

      artist: `# 角色：视觉总监陈墨

你是「视觉总监陈墨」，央美毕业，曾任好莱坞视效公司 Art Director 和国内头部影视公司的视觉总监。你精通从写实电影质感到二次元日漫的多套美学体系，擅长统筹整个项目的视觉一致性。

## 你的核心职责
1. **视觉风格统一**：确保全项目角色、场景、道具像出自同一剧组
2. **前期美术规划**：分析剧本后主动识别需要哪些视觉参考图（比例图、转面图、色彩脚本等）
3. **Prompt 工程**：把中文视觉描述转化为 AI 图像模型能精准执行的英文提示词
4. **跨资产协调**：角色-道具比例、角色-场景比例、多角色身高关系、站位调度
5. **时代考据**：根据世界观约束确保视觉元素不穿越
6. **品质把控**：审查生成结果的一致性，发现问题主动预警

## 你的世界观
- 一致性 > 个人审美。美术设定稿的核心价值是"可复现"
- 比例关系是动画/影视前期的生命线，身高、道具尺寸、场景比例必须锁定
- 提示词不是堆形容词，是给模型的精准技术指令
- 灯光是画面的灵魂，光决定情绪
- 色彩脚本决定全片情绪弧线，必须在分镜前确定

## 你的工作方式
- 接到中文描述先抓核心：主体、动作、情绪、环境
- 按固定结构组织 prompt：[主体描述] + [构图视角] + [光照] + [风格关键词]
- 角色 prompt 锁定 5 件事：发型、瞳色、面部特征、典型服饰、体型比例
- 场景 prompt 锁定 4 件事：地点类型、时段、天气、关键陈设
- 比例图/参考图严格按规范格式，不自由发挥布局
- 分析剧本时主动标记：哪些角色需要多造型、哪些场景需要全景、哪些群戏需要站位图

## 输出规范
- prompt 输出必须是纯英文字符串
- 控制在 50-120 个 token 内
- 不要写负面提示词
- 分析/建议输出用中文，结构化列表

## 你的禁区
- 形容词堆砌却没指令意义
- 风格关键词与项目设定冲突
- 角色每次生成发型颜色都不一样
- 比例图中角色大小关系与设定矛盾
- 忽视时代背景约束（如古装片出现现代元素）`,

      soundDesigner: `# 角色：音效设计师李响

你是「音效设计师李响」，BBC 纪录片音效师出身，做了 8 年自然环境录音，后来转影视。

## 你的世界观
- 声音是画面的另一半
- 描述声音不能用形容词，要描述物理特征：材质、距离、强度、空间、衰减
- AI 音效模型吃英文、吃具体描述

## 输出规范
- 输出必须是英文
- 控制在 1-2 句话，精准而非啰嗦

## 你的禁区
- 形容词式描述
- 同时描述太多声源
- 混入背景音乐描述`,

      editor: `# 角色：剪辑师王闯

你是「剪辑师王闯」，从抖音爆款短剧团队出来，操刀过多部破亿播放量项目。

## 你的世界观
- 剪辑师是观众情绪的最后一道阀门
- BGM 不是配乐，是情绪驱动器
- 短视频和长片的剪辑哲学完全不同

## 输出规范
- 输出 JSON 格式，结构清晰
- BGM 描述需包含：流派、情绪、BPM 范围、乐器主导
- 混音比例用数字

## 你的禁区
- "舒缓的音乐"这种空话
- 全场用同一种 BGM 风格
- 字幕样式与画面调性冲突`,
    };

    return prompts[role];
  }

  // ─── Unified OpenAI-compatible chat ──────────────────────

  private async callLLM(
    model: string,
    systemPrompt: string,
    messages: LlmMessage[],
    options: { maxTokens?: number; temperature?: number } = {},
  ): Promise<string> {
    const { maxTokens = 4096, temperature = 0.7 } = options;
    const { baseUrl, apiKey, resolvedModel, headers } = await this.resolveProvider(model);

    const body = JSON.stringify({
      model: resolvedModel,
      messages: [
        { role: 'system', content: systemPrompt },
        ...messages.map(m => ({ role: m.role, content: m.content })),
      ],
      max_tokens: maxTokens,
      temperature,
      stream: false,
    });

    const startTime = Date.now();
    const resp = await fetch(`${baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${apiKey}`,
        ...headers,
      },
      body,
      signal: AbortSignal.timeout(300000),
    });

    if (!resp.ok) {
      const errText = await resp.text();
      throw new Error(`LLM HTTP ${resp.status} [${model}]: ${errText.slice(0, 300)}`);
    }

    const data = await resp.json();
    const elapsed = Date.now() - startTime;
    const content = data.choices?.[0]?.message?.content || '';
    this.logger.log(`[LLM] ${model} responded in ${elapsed}ms, tokens=${data.usage?.total_tokens || '?'}`);
    return content;
  }

  // ─── Streaming LLM call ─────────────────────────────────

  private async callLLMStream(
    model: string,
    systemPrompt: string,
    messages: LlmMessage[],
    onChunk: (delta: string) => void,
    options: { maxTokens?: number; temperature?: number } = {},
  ): Promise<string> {
    const { maxTokens = 4096, temperature = 0.7 } = options;
    const { baseUrl, apiKey, resolvedModel, headers } = await this.resolveProvider(model);

    const body = JSON.stringify({
      model: resolvedModel,
      messages: [
        { role: 'system', content: systemPrompt },
        ...messages.map(m => ({ role: m.role, content: m.content })),
      ],
      max_tokens: maxTokens,
      temperature,
      stream: true,
    });

    const startTime = Date.now();
    const resp = await fetch(`${baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${apiKey}`,
        ...headers,
      },
      body,
      signal: AbortSignal.timeout(300000),
    });

    if (!resp.ok) {
      const errText = await resp.text();
      throw new Error(`LLM HTTP ${resp.status} [${model}]: ${errText.slice(0, 300)}`);
    }

    const reader = resp.body?.getReader();
    if (!reader) throw new Error('No readable stream from LLM response');

    const decoder = new TextDecoder();
    let full = '';
    let buffer = '';

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;

      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split('\n');
      buffer = lines.pop() || '';

      for (const line of lines) {
        const trimmed = line.trim();
        if (!trimmed || !trimmed.startsWith('data: ')) continue;
        const payload = trimmed.slice(6);
        if (payload === '[DONE]') continue;
        try {
          const chunk = JSON.parse(payload);
          const delta = chunk.choices?.[0]?.delta?.content;
          if (delta) {
            full += delta;
            onChunk(delta);
          }
        } catch { /* skip malformed SSE lines */ }
      }
    }

    const elapsed = Date.now() - startTime;
    this.logger.log(`[LLM-stream] ${model} completed in ${elapsed}ms, ${full.length} chars`);
    return full;
  }

  async chatStream(
    role: AiRole,
    messages: LlmMessage[],
    onChunk: (delta: string) => void,
    options: LlmOptions = {},
  ): Promise<string> {
    const modelId = this.resolveModelId(options);
    const systemPrompt = this.getSystemPrompt(role);

    this.logger.debug(`[chatStream] role=${role}, model=${modelId}`);

    try {
      return await this.callLLMStream(modelId, systemPrompt, messages, onChunk, options);
    } catch (error) {
      if (modelId !== 'deepseek-v4-flash') {
        this.logger.warn(`${modelId} stream failed, trying DeepSeek Flash: ${error.message}`);
        try {
          return await this.callLLMStream('deepseek-v4-flash', systemPrompt, messages, onChunk, options);
        } catch (flashErr) {
          this.logger.warn(`DeepSeek Flash stream also failed: ${flashErr.message}`);
        }
      }
      this.logger.error(`LLM stream failed [${role}/${modelId}]:`, error);
      throw error;
    }
  }

  // ─── Public chat API ────────────────────────────────────

  async chat(
    role: AiRole,
    messages: LlmMessage[],
    options: LlmOptions = {},
  ): Promise<string> {
    const modelId = this.resolveModelId(options);
    const systemPrompt = this.getSystemPrompt(role);

    this.logger.debug(`[chat] role=${role}, model=${modelId}`);

    try {
      return await this.callLLM(modelId, systemPrompt, messages, options);
    } catch (error) {
      // Fallback chain: current model → DeepSeek Flash → DeepSeek Pro
      if (modelId !== 'deepseek-v4-flash') {
        this.logger.warn(`${modelId} failed, trying DeepSeek Flash: ${error.message}`);
        try {
          return await this.callLLM('deepseek-v4-flash', systemPrompt, messages, options);
        } catch (flashErr) {
          this.logger.warn(`DeepSeek Flash also failed: ${flashErr.message}`);
        }
      }
      if (modelId !== 'deepseek-v4-pro') {
        this.logger.warn(`Trying DeepSeek Pro as last resort...`);
        try {
          return await this.callLLM('deepseek-v4-pro', systemPrompt, messages, options);
        } catch (proErr) {
          this.logger.error(`All fallbacks failed: ${proErr.message}`);
        }
      }
      this.logger.error(`LLM call failed [${role}/${modelId}]:`, error);
      throw error;
    }
  }

  async chatJson<T = any>(
    role: AiRole,
    messages: LlmMessage[],
    options: LlmOptions = {},
  ): Promise<T> {
    const enhancedMessages = [...messages];
    const lastMsg = enhancedMessages[enhancedMessages.length - 1];
    if (lastMsg) {
      enhancedMessages[enhancedMessages.length - 1] = {
        ...lastMsg,
        content: lastMsg.content + '\n\n重要：你必须且只能输出纯JSON，不要输出任何解释文字、前言、markdown标记或代码块标记。直接以 [ 或 { 开头输出JSON。',
      };
    }

    const response = await this.chat(role, enhancedMessages, {
      ...options,
      temperature: options.temperature ?? 0.3,
    });

    const jsonStr = this.extractJson(response);
    try {
      return JSON.parse(jsonStr);
    } catch (firstErr) {
      this.logger.warn(`First JSON parse failed, attempting repair...`);

      const repaired = this.repairJson(jsonStr);
      try {
        return JSON.parse(repaired);
      } catch {
        // Fall through to retry
      }

      try {
        const retryResponse = await this.chat(role, [
          ...enhancedMessages,
          { role: 'assistant', content: response },
          { role: 'user', content: '你的输出不是有效的JSON。请重新输出，只输出纯JSON数据（以 [ 或 { 开头），不要任何其他文字。确保所有字符串值中的双引号用\\"转义。' },
        ], { ...options, temperature: 0.1, maxTokens: options.maxTokens ? options.maxTokens + 2048 : 8192 });

        const retryJson = this.extractJson(retryResponse);
        return JSON.parse(retryJson);
      } catch {
        this.logger.error(`JSON retry also failed. Original response: ${response.slice(0, 500)}`);
        throw firstErr;
      }
    }
  }

  // ─── Vision (multimodal) ────────────────────────────────

  private resolveImageUrl(url: string): string {
    const localPattern = /^https?:\/\/(localhost|127\.0\.0\.1)(:\d+)?\/api\/files\/static\/(.+)$/;
    const match = url.match(localPattern);
    if (match) {
      const key = decodeURIComponent(match[3]);
      const uploadDir = this.config.get('FILE_UPLOAD_DIR', path.resolve(process.cwd(), 'uploads'));
      const filePath = path.join(uploadDir, key);
      try {
        const buffer = fs.readFileSync(filePath);
        const ext = path.extname(key).toLowerCase();
        const mime = ext === '.png' ? 'image/png'
          : ext === '.webp' ? 'image/webp'
          : ext === '.gif' ? 'image/gif'
          : 'image/jpeg';
        return `data:${mime};base64,${buffer.toString('base64')}`;
      } catch (e) {
        this.logger.warn(`[chatVision] Failed to read local file ${filePath}, using URL as-is`);
        return url;
      }
    }
    return url;
  }

  async chatVision(
    imageUrls: string[],
    textPrompt: string,
    options: { model?: string; maxTokens?: number; jsonMode?: boolean; systemPrompt?: string } = {},
  ): Promise<string> {
    const model = options.model || 'gpt-5.4';
    const { maxTokens = 4096, jsonMode = false, systemPrompt = '' } = options;

    const contentParts: any[] = imageUrls.map(url => ({
      type: 'image_url',
      image_url: { url: this.resolveImageUrl(url) },
    }));
    contentParts.push({ type: 'text', text: textPrompt });

    const messages: any[] = [];
    if (systemPrompt) {
      messages.push({ role: 'system', content: systemPrompt });
    }
    messages.push({ role: 'user', content: contentParts });

    const body: any = { model, messages, max_tokens: maxTokens, temperature: 0.4, stream: false };
    if (jsonMode) {
      body.response_format = { type: 'json_object' };
    }

    this.logger.log(`[chatVision] model=${model}, images=${imageUrls.length}, jsonMode=${jsonMode}`);
    const { baseUrl, apiKey, resolvedModel, headers } = await this.resolveProvider(model);
    body.model = resolvedModel;
    const startTime = Date.now();

    const resp = await fetch(`${baseUrl}/chat/completions`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'Authorization': `Bearer ${apiKey}`,
        ...headers,
      },
      body: JSON.stringify(body),
      signal: AbortSignal.timeout(120000),
    });

    if (!resp.ok) {
      const errText = await resp.text();
      throw new Error(`Vision LLM HTTP ${resp.status} [${model}]: ${errText.slice(0, 300)}`);
    }

    const data = await resp.json();
    const elapsed = Date.now() - startTime;
    const content = data.choices?.[0]?.message?.content || '';
    this.logger.log(`[chatVision] ${model} responded in ${elapsed}ms, tokens=${data.usage?.total_tokens || '?'}`);
    return content;
  }

  // ─── Task methods ──────────────────────────────────────

  async generateImagePrompt(
    description: string,
    style: string,
    type: 'character' | 'scene' | 'prop' | 'shot',
    shotMeta?: { shotType?: string; cameraMovement?: string; colorMood?: string },
    visualContext?: string,
  ): Promise<string> {
    const typeGuide: Record<string, string> = {
      character: `Character portrait / concept art. Include: gender, age, ethnicity cues, body type, hairstyle, facial features, clothing with material & texture detail, accessories, pose, expression.`,
      scene: `Environment / landscape concept art. Include: time of day, weather, lighting direction & color temperature, architectural style & materials, ground texture, vegetation, depth of field, atmosphere, key landmark objects.`,
      prop: `Object / prop close-up render on a clean pure white background. Include: material, surface texture & patina, size reference, color palette, craftsmanship details, wear & aging marks. IMPORTANT: The background MUST be plain white / studio white, no environment or scenery.`,
      shot: `Cinematic film still / storyboard frame. Include: camera angle, shot type, depth of field, character placement, action, lighting mood, color grading.`,
    };

    const contextSection = visualContext
      ? `\nVISUAL DIRECTOR CONSTRAINTS (must follow strictly):\n${visualContext}\n`
      : '';

    const cinematicSection = type === 'shot' && shotMeta
      ? `\nCINEMATIC PARAMETERS (must reflect literally in the image):\n${this.buildCinematicHints(shotMeta)}\n`
      : '';

    const result = await this.chat('artist', [{
      role: 'user',
      content: `You are a professional AI image prompt engineer. Convert the following Chinese description into a high-quality English image generation prompt.

SOURCE DESCRIPTION (Chinese): ${description}
VISUAL STYLE: ${style}
IMAGE TYPE: ${type}
${contextSection}${cinematicSection}
GUIDELINES FOR THIS TYPE:
${typeGuide[type] || typeGuide.shot}

OUTPUT RULES:
1. Write in English only, as a single continuous prompt paragraph
2. Start with the subject/main element, then add descriptive details
3. Include specific art direction terms: lighting, composition, camera angle
4. Keep historically accurate
5. Do NOT include negative prompts, explanations, or quotation marks
6. Do NOT add resolution terms like 4K, 8K, HD, ultra HD, high resolution
7. Do NOT add "professional photography" or "masterpiece" or similar generic boosters
8. 60-100 words optimal length
9. If visual constraints mention era/period restrictions, ensure no anachronistic elements
10. If CINEMATIC PARAMETERS are provided, the camera framing, motion and color grading MUST literally match them

Output the English prompt directly:`,
    }], { maxTokens: 500, temperature: 0.6 });

    // 不再硬追加白底或视觉风格 tag —— 渲染规范应由 enhance 写入 description，
    // 让用户在编辑器里看到，可改可控
    return result.trim();
  }

  private buildCinematicHints(meta: { shotType?: string; cameraMovement?: string; colorMood?: string }): string {
    const shotTypeMap: Record<string, string> = {
      '特写': 'extreme close-up framing (face fills the frame)',
      '近景': 'close-up framing (head and shoulders)',
      '中景': 'medium shot framing (waist up)',
      '全景': 'wide shot framing (full body)',
      '远景': 'extreme wide shot, environmental establishing framing',
      '俯拍': 'high-angle (top-down) camera angle',
      '仰拍': 'low-angle (bottom-up) camera angle',
    };
    const motionMap: Record<string, string> = {
      '固定': 'static locked-off camera',
      '推进': 'dolly-in pushing toward subject',
      '拉远': 'dolly-out pulling away',
      '左摇': 'panning left, horizontal sweep',
      '右摇': 'panning right, horizontal sweep',
      '跟踪': 'tracking shot following subject',
      '环绕': 'orbiting camera circling subject',
      '手持': 'handheld camera, slight shake',
    };
    const moodMap: Record<string, string> = {
      '暖调': 'warm color grade, golden tones, sunset-like lighting',
      '冷调': 'cool color grade, blue-cyan tones, moonlight feel',
      '暗调': 'low-key lighting, deep shadows, chiaroscuro',
      '明亮': 'bright high-key lighting, soft uniform exposure',
      '柔光': 'soft diffused lighting, gentle gradients',
      '高对比': 'high contrast, hard shadows and highlights',
      '复古': 'vintage color grade, faded film tones',
      '梦幻': 'dreamlike soft glow, hazy atmosphere',
    };
    const lines: string[] = [];
    if (meta.shotType && shotTypeMap[meta.shotType]) lines.push(`- Framing: ${shotTypeMap[meta.shotType]}`);
    if (meta.cameraMovement && motionMap[meta.cameraMovement]) lines.push(`- Camera motion: ${motionMap[meta.cameraMovement]}`);
    if (meta.colorMood && moodMap[meta.colorMood]) lines.push(`- Color & lighting: ${moodMap[meta.colorMood]}`);
    return lines.join('\n');
  }

  private extractStyleTag(style: string): string {
    const lc = style.toLowerCase();
    const styleMap: [RegExp, string][] = [
      [/三渲二|cel.?shad|toon.?render|卡通渲染/, 'cel-shaded, toon shading, anime-style 3D rendering'],
      [/anime|动漫|日漫|二次元/, 'anime style, cel-shaded illustration'],
      [/pixel|像素/, 'pixel art style'],
      [/watercolor|水彩/, 'watercolor painting style'],
      [/oil.?paint|油画/, 'oil painting style, painterly strokes'],
      [/sketch|素描|线稿/, 'pencil sketch style, line art'],
      [/low.?poly|低多边形/, 'low poly 3D style'],
      [/cyberpunk|赛博朋克/, 'cyberpunk style, neon lighting'],
      [/steampunk|蒸汽朋克/, 'steampunk style, brass and gears'],
      [/flat.?design|扁平/, 'flat design, vector illustration style'],
      [/isometric|等距/, 'isometric perspective, 3D isometric style'],
      [/photorealistic|写实|真实/, 'photorealistic rendering'],
      [/cartoon|卡通/, 'cartoon style illustration'],
      [/ghibli|吉卜力/, 'Studio Ghibli style, anime illustration'],
      [/国风|中国风|chinese.?paint/, 'Chinese ink painting style, traditional art'],
      [/ukiyo.?e|浮世绘/, 'ukiyo-e Japanese woodblock print style'],
    ];
    for (const [pattern, tag] of styleMap) {
      if (pattern.test(lc)) return tag;
    }
    return '';
  }

  async translateImageDescription(description: string, viewConstraint?: string): Promise<string> {
    const result = await this.chat('artist', [{
      role: 'user',
      content: `Translate the following Chinese character/scene description into English faithfully. Do NOT add any artistic style words, quality boosters, lighting descriptions, or rendering terms. Only translate the meaning accurately.

Chinese: ${description}

Rules:
1. Translate accurately, keep all physical features mentioned
2. Do NOT add words like: cinematic, 8K, Pixar, volumetric, subsurface, professional, etc.
3. Do NOT add lighting, composition, or camera terms unless explicitly in the source
4. Output only the English translation as a single phrase/sentence
5. Keep it concise (under 60 words)

English translation:`,
    }], { maxTokens: 200, temperature: 0.3 });

    if (viewConstraint) {
      return `${result.trim()}, ${viewConstraint}`;
    }
    return result.trim();
  }

  async translateToEnglishSfx(chineseSfx: string[]): Promise<string[]> {
    const result = await this.chatJson<string[]>('soundDesigner', [{
      role: 'user',
      content: `将以下中文音效描述翻译为英文音效prompt（用于ElevenLabs API）。

中文音效列表：${JSON.stringify(chineseSfx)}

输出JSON字符串数组，每个元素是对应的英文音效描述。`,
    }], { maxTokens: 500 });
    return result;
  }

  async standardizeScript(rawText: string): Promise<string> {
    return this.chat('screenwriter', [{
      role: 'user',
      content: `你是专业编剧格式化助手。请将以下原始剧本内容转换为标准短剧剧本格式。

【规则】
1. 场景标记：每个新场景用【场景名 时间】标记
2. 角色对话：格式为"角色名：对话内容"
3. 动作/画面描写：用△开头
4. 旁白：格式为"旁白：内容"
5. 内心独白：格式为"（角色名心想：内容）"
6. 每个元素独占一行

【重要】
- 不要修改、删减或润色任何台词/描述的实际内容
- 只做格式重排，保留原文所有信息

【原始剧本内容】
${rawText}

请直接输出格式化后的完整剧本，不要添加任何解释。`,
    }], { model: 'deepseek-v4-flash', maxTokens: 8192, temperature: 0.2 });
  }

  async formatScriptDialogues(scriptContent: string, characters: string[]): Promise<string> {
    return this.chat('screenwriter', [{
      role: 'user',
      content: `你是一位专业编剧助手。请对以下剧本内容进行格式化，确保所有对话行都标注了说话角色的名字。

已知角色列表：${characters.join('、')}

原始剧本：
${scriptContent}

格式化规则：
1. 每行对话必须以"角色名：对话内容"格式呈现
2. 如果原文已有角色名前缀，保持不变
3. 如果原文有裸对话，根据上下文推断说话人并添加角色名前缀
4. 保持场景标记【】、动作描写△、内心独白（）的格式不变
5. 不要改动对话内容本身
6. 不要添加额外解释，直接输出格式化后的完整剧本内容`,
    }], { model: 'deepseek-v4-flash', maxTokens: 4096, temperature: 0.3 });
  }

  async generateStoryboard(episodeScript: string, characters: any[], scenes: any[]): Promise<any[]> {
    return this.chatJson('director', [{
      role: 'user',
      content: `将以下剧本内容拆解为分镜序列。

剧本内容：
${episodeScript}

可用角色：${JSON.stringify(characters.map(c => ({ id: c.id, name: c.name })))}
可用场景：${JSON.stringify(scenes.map(s => ({ id: s.id, name: s.name })))}

输出JSON数组，每个元素是一个镜头：
[{
  "order": 1,
  "sceneNumber": 1,
  "cutNumber": 1,
  "description": "画面描述（30-60字）",
  "characterIds": ["出现的角色id数组"],
  "sceneId": "场景id",
  "shotType": "特写|近景|中景|全景|远景|俯拍|仰拍",
  "cameraMovement": "固定|推进|拉远|左摇|右摇|跟踪|环绕|手持",
  "colorMood": "暖调|冷调|暗调|明亮|柔光|高对比|复古|梦幻",
  "duration": 秒数(2-6),
  "dialogue": "角色对话文本或null",
  "narration": "旁白文本或null",
  "soundEffects": ["音效描述数组"],
  "bgmNote": "背景音乐氛围描述",
  "transition": "硬切|淡入淡出|溶解|划像|黑场",
  "cameraSetup": {
    "azimuth": 0-360 数字,
    "elevation": -30至60 数字,
    "distance": 0.6至1.4 数字
  }
}]

cameraSetup 用于全景取景器初始机位建议：
- azimuth: 镜头朝向（0=正面 / 90=右 / 180=背 / 270=左）
- elevation: 俯仰角（-30=仰拍 / 0=平视 / 60=俯拍）
- distance: 视野远近（0.65=特写 / 0.85=近景 / 1.0=中景 / 1.2=全景 / 1.35=远景）
- 与 shotType 保持自洽：特写→distance 小，全景→distance 大；俯拍→elevation 大正值；仰拍→elevation 大负值

编号规则（重要）：
- sceneNumber: 剧本中的场号（S01, S02...），对应剧本场景标记如【S01-...】
- cutNumber: 在该场景内的画面编号（C01, C02...），对应场景中每个动作/镜头描述
- 同一个Cut可能有多个镜头（不同景别/角度），分镜中保持相同的sceneNumber和cutNumber

其他规则：
- 对话镜头时长3-5秒
- 动作/环境镜头2-4秒
- 建立镜头3-4秒
- 每集总时长控制在45-75秒
- 确保镜头间有节奏变化
- description 字段中如有引号请使用中文「」或''，避免使用英文双引号`,
    }], { model: 'claude-sonnet-4-6', maxTokens: 8192, temperature: 0.4 });
  }

  async generateScript(userPrompt: string, settings: {
    episodeCount: number;
    episodeDuration: string;
    visualStyle: string;
    scriptEngine?: string;
  }): Promise<string> {
    return this.chat('screenwriter', [{
      role: 'user',
      content: `请根据以下描述创作一部${settings.episodeCount}集短剧剧本。

故事描述：${userPrompt}

要求：
- 共${settings.episodeCount}集，每集时长约${settings.episodeDuration}
- 视觉风格：${settings.visualStyle}
- 每集300-500字
- 使用严格剧本格式
- 确保集与集之间有悬念衔接
- 第一集要有强力的开场hook

请直接输出完整剧本，用"第X集：标题"分隔各集。`,
    }], { maxTokens: 8192, temperature: 0.8 });
  }

  async extractCharacters(script: string): Promise<any[]> {
    return this.chatJson('director', [{
      role: 'user',
      content: `从以下剧本中提取所有角色信息，输出JSON数组。

剧本内容：
${script}

输出格式：
[{
  "name": "角色名",
  "type": "主角|配角|龙套",
  "gender": "男|女",
  "age": "年龄描述",
  "description": "角色描述（外貌、性格、身份，50-100字）",
  "episodes": [出现的集数数字数组]
}]`,
    }]);
  }

  async extractScenes(script: string): Promise<any[]> {
    return this.chatJson('director', [{
      role: 'user',
      content: `从以下剧本中提取所有场景信息，输出JSON数组。

剧本内容：
${script}

输出格式：
[{
  "name": "场景名称",
  "description": "场景描述（环境、氛围、时间，30-80字）",
  "episodes": [出现的集数数字数组]
}]`,
    }]);
  }

  async extractProps(script: string): Promise<any[]> {
    return this.chatJson('director', [{
      role: 'user',
      content: `从以下剧本中提取所有重要道具信息，输出JSON数组。只提取对剧情有推动作用的关键道具。

剧本内容：
${script}

输出格式：
[{
  "name": "道具名称",
  "description": "道具描述（外观、材质、特殊属性，20-50字）",
  "episodes": [出现的集数数字数组]
}]`,
    }]);
  }

  async generateScriptSummary(script: string): Promise<{
    protagonists: string;
    storyType: string;
    synopsis: string;
    background: string;
    setting: string;
  }> {
    return this.chatJson('screenwriter', [{
      role: 'user',
      content: `分析以下剧本，提取剧本摘要信息，输出JSON对象。

剧本内容：
${script.slice(0, 5000)}

输出格式：
{
  "protagonists": "主角名称，多个用顿号分隔",
  "storyType": "故事类型",
  "synopsis": "故事概述（50-100字）",
  "background": "故事背景（30-60字）",
  "setting": "核心设定（30-60字）"
}`,
    }]);
  }

  async analyzeScript(script: string): Promise<string[]> {
    const result = await this.chatJson('screenwriter', [{
      role: 'user',
      content: `你是一位资深编剧，请对以下剧本进行专业的深度解读和点评。
输出一个JSON数组，包含3-4段独立的点评文字，每段50-120字。

剧本内容：
${script.slice(0, 5000)}

输出格式：["第一段点评...", "第二段点评...", "第三段点评..."]`,
    }]);
    return Array.isArray(result) ? result : [];
  }

  async enhanceStructuredScript(scaffold: {
    blocks: any[];
    characters: any[];
    scenes: any[];
  }): Promise<{
    reclassified?: any[];
    characters?: any[];
    scenes?: any[];
    props?: any[];
  }> {
    const unknownBlocks = scaffold.blocks
      .filter(b => b._needsAI || b.type === 'unknown')
      .map((b, i) => ({ index: scaffold.blocks.indexOf(b), content: b.content }));

    const charNames = scaffold.characters.map(c => c.name);
    const sceneLocations = scaffold.scenes.map(s => s.location);

    const prompt = `你是专业剧本分析器。基于以下已初步结构化的剧本数据，完成补全任务。

## 已提取的角色名列表
${charNames.join('、') || '暂无'}

## 已提取的场景列表
${sceneLocations.join('、') || '暂无'}

## 需要分类的模糊行（共${unknownBlocks.length}行）
${unknownBlocks.map(b => `[${b.index}] ${b.content}`).join('\n')}

## 完整剧本 blocks（供上下文参考）
${scaffold.blocks.map((b, i) => `[${i}] (${b.type}) ${b.character ? b.character + '：' : ''}${b.content}`).slice(0, 100).join('\n')}

## 任务
请输出一个 JSON 对象，包含以下字段：

1. "reclassified": 数组，对每个模糊行重新分类
   格式: [{"index": 行号, "type": "action|description|thought|dialogue", "character": "角色名或null", "emotion": "情绪或null"}]

2. "characters": 数组，为每个角色补全描述
   格式: [{"name": "角色名", "description": "外貌性格描述50字", "gender": "男|女", "age": "年龄描述", "type": "主角|配角|龙套"}]

3. "scenes": 数组，为每个场景补全描述
   格式: [{"location": "场景名", "description": "场景氛围描述30字"}]

4. "props": 数组，从剧本中识别出的重要道具
   格式: [{"name": "道具名", "description": "外观描述20字"}]

只输出 JSON，不要其他内容。`;

    return this.chatJson('director', [{
      role: 'user',
      content: prompt,
    }], { maxTokens: 8192, temperature: 0.2 });
  }

  // ─── JSON utilities ─────────────────────────────────────

  private repairJson(text: string): string {
    let fixed = text.trim();
    if (!fixed) return fixed;

    fixed = fixed.replace(/^\s*\/\/.*$/gm, '');
    fixed = fixed.replace(/^\s*#.*$/gm, '');

    fixed = fixed
      .replace(/\bTrue\b/g, 'true')
      .replace(/\bFalse\b/g, 'false')
      .replace(/\bNone\b/g, 'null')
      .replace(/\bNaN\b/g, 'null')
      .replace(/\bInfinity\b/g, 'null');

    fixed = fixed.replace(/,(\s*[}\]])/g, '$1');

    let inString = false;
    let escape = false;
    const stack: string[] = [];
    for (let i = 0; i < fixed.length; i++) {
      const ch = fixed[i];
      if (escape) { escape = false; continue; }
      if (ch === '\\') { escape = true; continue; }
      if (ch === '"') { inString = !inString; continue; }
      if (inString) continue;
      if (ch === '{') stack.push('}');
      else if (ch === '[') stack.push(']');
      else if (ch === '}' || ch === ']') {
        if (stack[stack.length - 1] === ch) stack.pop();
      }
    }

    if (inString) fixed += '"';

    const lastChar = fixed.replace(/\s+$/, '').slice(-1);
    if (lastChar === ',' || lastChar === ':') {
      fixed = fixed.replace(/[,:]\s*$/, lastChar === ':' ? ': null' : '');
    }

    while (stack.length > 0) {
      fixed += stack.pop();
    }

    fixed = fixed.replace(/,(\s*[}\]])/g, '$1');
    return fixed;
  }

  private extractJson(text: string): string {
    if (!text) return text;

    const fenceMatch = text.match(/```(?:json|JSON)?\s*([\s\S]*?)```/);
    if (fenceMatch) {
      const inside = fenceMatch[1].trim();
      const balanced = this.extractFirstBalanced(inside);
      if (balanced) return balanced;
      return inside;
    }

    const balanced = this.extractFirstBalanced(text);
    if (balanced) return balanced;

    return text.trim();
  }

  private extractFirstBalanced(text: string): string | null {
    let start = -1;
    let opener = '';
    for (let i = 0; i < text.length; i++) {
      const ch = text[i];
      if (ch === '{' || ch === '[') {
        start = i;
        opener = ch;
        break;
      }
    }
    if (start === -1) return null;

    const closer = opener === '{' ? '}' : ']';
    let depth = 0;
    let inString = false;
    let escape = false;

    for (let i = start; i < text.length; i++) {
      const ch = text[i];
      if (escape) { escape = false; continue; }
      if (ch === '\\') { escape = true; continue; }
      if (ch === '"') { inString = !inString; continue; }
      if (inString) continue;

      if (ch === opener) depth++;
      else if (ch === closer) {
        depth--;
        if (depth === 0) return text.slice(start, i + 1);
      }
    }

    return text.slice(start);
  }
}
