import { Injectable, Logger } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { VisualStylePreset } from '../../entities/visual-style-preset.entity';
import { LlmService } from '../ai-api/llm.service';
import { ModaiService } from '../ai-api/modai.service';

export interface StyleAnalysisResult {
  name: string;
  description: string;
  thumbnailUrl: string;
  styleGuide: {
    palette: string[];
    lightingLanguage: string;
    materialPreference: string;
    eraConstraints: string[];
    cameraStyle: string;
    referenceKeywords: string[];
    tone: string;
  };
}

@Injectable()
export class VisualStylesService {
  private readonly logger = new Logger(VisualStylesService.name);

  constructor(
    @InjectRepository(VisualStylePreset)
    private readonly presetRepo: Repository<VisualStylePreset>,
    private readonly llm: LlmService,
    private readonly modai: ModaiService,
  ) {}

  async analyzeImages(imageUrls: string[]): Promise<StyleAnalysisResult> {
    this.logger.log(`Analyzing ${imageUrls.length} images for visual style...`);

    const result = await this.llm.chatVision(imageUrls, STYLE_ANALYSIS_PROMPT, {
      model: 'gpt-5.4',
      maxTokens: 2048,
      jsonMode: true,
    });

    try {
      const parsed = JSON.parse(result);
      return {
        name: parsed.name || '自定义风格',
        description: parsed.description || '',
        thumbnailUrl: imageUrls[0],
        styleGuide: {
          palette: parsed.palette || [],
          lightingLanguage: parsed.lightingLanguage || '',
          materialPreference: parsed.materialPreference || '',
          eraConstraints: parsed.eraConstraints || [],
          cameraStyle: parsed.cameraStyle || '',
          referenceKeywords: parsed.referenceKeywords || [],
          tone: parsed.tone || '',
        },
      };
    } catch (err) {
      this.logger.error(`Failed to parse vision analysis result: ${err.message}`);
      return {
        name: '自定义风格',
        description: '分析失败，请重试',
        thumbnailUrl: imageUrls[0],
        styleGuide: {
          palette: [],
          lightingLanguage: '',
          materialPreference: '',
          eraConstraints: [],
          cameraStyle: '',
          referenceKeywords: [],
          tone: '',
        },
      };
    }
  }

  async analyzeImagesImg2Prompt(imageUrls: string[]): Promise<StyleAnalysisResult> {
    this.logger.log(`Analyzing ${imageUrls.length} images via img2prompt mode...`);

    const result = await this.llm.chatVision(imageUrls, IMG2PROMPT_ANALYSIS_PROMPT, {
      model: 'gpt-5.4',
      maxTokens: 3000,
      jsonMode: true,
    });

    try {
      const parsed = JSON.parse(result);
      return {
        name: parsed.name || '自定义风格',
        description: parsed.description || '',
        thumbnailUrl: imageUrls[0],
        styleGuide: {
          palette: parsed.palette || [],
          lightingLanguage: parsed.lightingLanguage || '',
          materialPreference: parsed.materialPreference || '',
          eraConstraints: parsed.eraConstraints || [],
          cameraStyle: parsed.cameraStyle || '',
          referenceKeywords: parsed.referenceKeywords || [],
          tone: parsed.tone || '',
        },
      };
    } catch (err) {
      this.logger.error(`Failed to parse img2prompt result: ${err.message}`);
      return {
        name: '自定义风格',
        description: '分析失败，请重试',
        thumbnailUrl: imageUrls[0],
        styleGuide: {
          palette: [],
          lightingLanguage: '',
          materialPreference: '',
          eraConstraints: [],
          cameraStyle: '',
          referenceKeywords: [],
          tone: '',
        },
      };
    }
  }

  async analyzeImagesGeminiReverse(imageUrls: string[]): Promise<StyleAnalysisResult> {
    this.logger.log(`Analyzing ${imageUrls.length} images via Gemini reversePrompt + synthesis...`);

    // Step 1: 并行调用 Gemini reversePrompt 对每张图反推
    const reverseResults = await Promise.all(
      imageUrls.map(async (url, i) => {
        try {
          const prompt = await this.modai.reversePrompt(url);
          this.logger.log(`[Gemini reverse] Image ${i + 1}: ${prompt.slice(0, 80)}...`);
          return prompt;
        } catch (err) {
          this.logger.warn(`[Gemini reverse] Image ${i + 1} failed: ${err.message}`);
          return '';
        }
      }),
    );

    const validResults = reverseResults.filter(r => r.length > 0);
    if (validResults.length === 0) {
      this.logger.error('All Gemini reversePrompt calls failed, falling back to img2prompt');
      return this.analyzeImagesImg2Prompt(imageUrls);
    }

    // Step 2: 用高级模型汇总分析
    const promptsText = validResults.map((r, i) => `图片${i + 1}的反推词: ${r}`).join('\n\n');
    const synthesisPrompt = GEMINI_SYNTHESIS_PROMPT.replace('{{REVERSE_PROMPTS}}', promptsText);

    let result: string;
    try {
      result = await this.llm.chat('artist', [{
        role: 'user', content: synthesisPrompt,
      }], { model: 'gpt-5.5', maxTokens: 2000, jsonMode: true });
    } catch (err) {
      this.logger.warn(`GPT-5.5 synthesis failed, fallback to Opus: ${err.message}`);
      result = await this.llm.chat('artist', [{
        role: 'user', content: synthesisPrompt,
      }], { model: 'claude-opus-4-7', maxTokens: 2000, jsonMode: true });
    }

    // Step 3: 解析 JSON 返回
    try {
      const parsed = JSON.parse(result);
      return {
        name: parsed.name || '自定义风格',
        description: parsed.description || '',
        thumbnailUrl: imageUrls[0],
        styleGuide: {
          palette: parsed.palette || [],
          lightingLanguage: parsed.lightingLanguage || '',
          materialPreference: parsed.materialPreference || '',
          eraConstraints: parsed.eraConstraints || [],
          cameraStyle: parsed.cameraStyle || '',
          referenceKeywords: parsed.referenceKeywords || [],
          tone: parsed.tone || '',
        },
      };
    } catch (err) {
      this.logger.error(`Failed to parse Gemini synthesis result: ${err.message}`);
      return {
        name: '自定义风格',
        description: '分析失败，请重试',
        thumbnailUrl: imageUrls[0],
        styleGuide: {
          palette: [],
          lightingLanguage: '',
          materialPreference: '',
          eraConstraints: [],
          cameraStyle: '',
          referenceKeywords: [],
          tone: '',
        },
      };
    }
  }

  async analyzeImagesMJDescribe(imageUrls: string[]): Promise<StyleAnalysisResult> {
    this.logger.log(`Analyzing ${imageUrls.length} images via MJ Describe + synthesis...`);

    const reverseResults = await Promise.all(
      imageUrls.map(async (url, i) => {
        try {
          const { taskId } = await this.modai.describeMJ(url);
          const result = await this.modai.waitForTask(
            () => this.modai.pollMJTask(taskId),
            { intervalMs: 8000, timeoutMs: 300_000 },
          );
          const promptText = result.join(' | ');
          this.logger.log(`[MJ describe] Image ${i + 1}: ${promptText.slice(0, 80)}...`);
          return promptText;
        } catch (err) {
          this.logger.warn(`[MJ describe] Image ${i + 1} failed: ${err.message}`);
          return '';
        }
      }),
    );

    const validResults = reverseResults.filter(r => r.length > 0);
    if (validResults.length === 0) {
      this.logger.error('All MJ Describe calls failed, falling back to gemini-reverse');
      return this.analyzeImagesGeminiReverse(imageUrls);
    }

    const promptsText = validResults.map((r, i) => `图片${i + 1}的MJ反推词: ${r}`).join('\n\n');
    const synthesisPrompt = GEMINI_SYNTHESIS_PROMPT.replace('{{REVERSE_PROMPTS}}', promptsText);

    let result: string;
    try {
      result = await this.llm.chat('artist', [{
        role: 'user', content: synthesisPrompt,
      }], { model: 'gpt-5.5', maxTokens: 2000, jsonMode: true });
    } catch (err) {
      this.logger.warn(`GPT-5.5 synthesis failed, fallback to Opus: ${err.message}`);
      result = await this.llm.chat('artist', [{
        role: 'user', content: synthesisPrompt,
      }], { model: 'claude-opus-4-7', maxTokens: 2000, jsonMode: true });
    }

    try {
      const parsed = JSON.parse(result);
      return {
        name: parsed.name || '自定义风格',
        description: parsed.description || '',
        thumbnailUrl: imageUrls[0],
        styleGuide: {
          palette: parsed.palette || [],
          lightingLanguage: parsed.lightingLanguage || '',
          materialPreference: parsed.materialPreference || '',
          eraConstraints: parsed.eraConstraints || [],
          cameraStyle: parsed.cameraStyle || '',
          referenceKeywords: parsed.referenceKeywords || [],
          tone: parsed.tone || '',
        },
      };
    } catch (err) {
      this.logger.error(`Failed to parse MJ describe synthesis result: ${err.message}`);
      return {
        name: '自定义风格',
        description: '分析失败，请重试',
        thumbnailUrl: imageUrls[0],
        styleGuide: {
          palette: [],
          lightingLanguage: '',
          materialPreference: '',
          eraConstraints: [],
          cameraStyle: '',
          referenceKeywords: [],
          tone: '',
        },
      };
    }
  }

  async analyzeImagesGeminiDirect(imageUrls: string[]): Promise<StyleAnalysisResult> {
    this.logger.log(`Analyzing ${imageUrls.length} images via Gemini reversePrompt (direct, zh)...`);

    const reverseResults = await Promise.all(
      imageUrls.map(async (url, i) => {
        try {
          const prompt = await this.modai.reversePrompt(url, { language: 'zh' });
          this.logger.log(`[Gemini direct] Image ${i + 1}: ${prompt.slice(0, 80)}...`);
          return prompt;
        } catch (err) {
          this.logger.warn(`[Gemini direct] Image ${i + 1} failed: ${err.message}`);
          return '';
        }
      }),
    );

    const validResults = reverseResults.filter(r => r.length > 0);
    if (validResults.length === 0) {
      return {
        name: '自定义风格',
        description: '所有图片反推失败，请重试',
        thumbnailUrl: imageUrls[0],
        styleGuide: { palette: [], lightingLanguage: '', materialPreference: '', eraConstraints: [], cameraStyle: '', referenceKeywords: [], tone: '' },
      };
    }

    // 快速翻译为中文
    const translatePrompt = `将以下AI图片反推词翻译为中文，保持专业术语准确性（如 cel-shading=赛璐璐渲染，rim light=轮廓光）。多张图片的描述用 | 分隔输出。只输出翻译结果，不要任何解释或前缀。\n\n${validResults.join('\n---\n')}`;
    let translated: string;
    try {
      translated = await this.llm.chat('artist', [{ role: 'user', content: translatePrompt }], {
        model: 'deepseek-v4-flash', maxTokens: 1500, temperature: 0.2,
      });
    } catch (err) {
      this.logger.warn(`Translation failed, using raw text: ${err.message}`);
      translated = validResults.join(' | ');
    }

    const keywords = this.extractKeywordsFromPrompts([translated]);
    const shortName = this.inferStyleName(validResults.join(' '));

    return {
      name: shortName,
      description: translated.trim(),
      thumbnailUrl: imageUrls[0],
      styleGuide: {
        palette: [],
        lightingLanguage: '',
        materialPreference: '',
        eraConstraints: [],
        cameraStyle: '',
        referenceKeywords: keywords,
        tone: '',
      },
    };
  }

  private extractKeywordsFromPrompts(prompts: string[]): string[] {
    const allText = prompts.join(' ');
    const segments = allText.split(/[,;|·]+/).map(s => s.trim()).filter(s => s.length > 2 && s.length < 40);
    const unique = [...new Set(segments)];
    return unique.slice(0, 30);
  }

  private inferStyleName(text: string): string {
    const lower = text.toLowerCase();
    if (lower.includes('cel-shad') || lower.includes('cel shad') || lower.includes('toon')) return '三维三渲二';
    if (lower.includes('anime') || lower.includes('2d')) return '2D动漫';
    if (lower.includes('watercolor')) return '水彩';
    if (lower.includes('pixel')) return '像素';
    if (lower.includes('photorealistic') || lower.includes('photo-realistic')) return '写实摄影';
    if (lower.includes('3d render') || lower.includes('unreal') || lower.includes('octane')) return '3D写实';
    if (lower.includes('oil paint')) return '油画';
    if (lower.includes('cyberpunk') || lower.includes('neon')) return '赛博朋克';
    if (lower.includes('fantasy') || lower.includes('magical')) return '奇幻';
    return '自定义风格';
  }

  async findAllByUser(userId: string): Promise<VisualStylePreset[]> {
    return this.presetRepo.find({
      where: { userId },
      order: { createdAt: 'DESC' },
    });
  }

  async create(
    userId: string,
    data: {
      name: string;
      description?: string;
      thumbnailUrl?: string;
      referenceImageUrls: string[];
      styleGuide?: Record<string, any>;
    },
  ): Promise<VisualStylePreset> {
    const preset = new VisualStylePreset();
    preset.userId = userId;
    preset.name = data.name;
    preset.description = data.description || undefined;
    preset.thumbnailUrl = data.thumbnailUrl || data.referenceImageUrls[0] || undefined;
    preset.referenceImageUrls = data.referenceImageUrls;
    preset.styleGuide = data.styleGuide || null;
    return this.presetRepo.save(preset);
  }

  async generateAnchorImage(id: string, userId: string): Promise<{ anchorImageUrl: string }> {
    const preset = await this.presetRepo.findOne({ where: { id, userId } });
    if (!preset) throw new Error('风格预设不存在');
    if (!preset.referenceImageUrls?.length || preset.referenceImageUrls.length < 2) {
      throw new Error('需要至少 2 张参考图才能生成风格锚图');
    }

    const images = preset.referenceImageUrls.slice(0, 5);
    this.logger.log(`[Anchor] Starting MJ Blend with ${images.length} images for preset ${id}`);

    const { taskId } = await this.modai.blendImagesMJ(images, { ar: '1:1' });
    const blendResult = await this.modai.waitForTask(
      () => this.modai.pollMJTask(taskId),
      { intervalMs: 10000, timeoutMs: 600_000 },
    );

    if (!blendResult.length) throw new Error('MJ Blend 未返回结果');
    const blendedUrl = blendResult[0];
    this.logger.log(`[Anchor] Blend complete: ${blendedUrl.slice(0, 80)}`);

    preset.anchorImageUrl = blendedUrl;
    preset.thumbnailUrl = preset.thumbnailUrl || blendedUrl;
    await this.presetRepo.save(preset);

    return { anchorImageUrl: blendedUrl };
  }

  async updateAnchorImage(id: string, userId: string, anchorImageUrl: string): Promise<VisualStylePreset> {
    const preset = await this.presetRepo.findOne({ where: { id, userId } });
    if (!preset) throw new Error('风格预设不存在');
    preset.anchorImageUrl = anchorImageUrl;
    return this.presetRepo.save(preset);
  }

  async delete(id: string, userId: string): Promise<boolean> {
    const result = await this.presetRepo.delete({ id, userId });
    return (result.affected || 0) > 0;
  }
}

const STYLE_ANALYSIS_PROMPT = `你是专业的视觉艺术总监。请仔细观察这些参考图片，分析它们的共同视觉特征。

注意：
- 重点关注色调、光影、材质质感、构图风格、时代/地域特征
- 如果图片风格差异大，提取最显著的共同点
- 风格名称要简洁有辨识度（2-4个中文字）

请输出以下 JSON 格式：
{
  "name": "2-4字中文风格名",
  "description": "50-100字视觉特征描述，用于指导后续所有生图保持一致风格",
  "palette": ["主色调1", "主色调2", "主色调3"],
  "lightingLanguage": "光影风格描述",
  "materialPreference": "材质质感倾向",
  "eraConstraints": ["时代或地域约束"],
  "cameraStyle": "镜头/构图风格",
  "referenceKeywords": ["英文关键词1", "英文关键词2", "英文关键词3"],
  "tone": "整体情绪氛围"
}`;

const IMG2PROMPT_ANALYSIS_PROMPT = `你是专业的AI绘画提示词工程师（Prompt Engineer）。请对这些参考图片进行反推，提取生成这些图片所需的完整提示词。

任务步骤：
1. 对每张图片，反推出生成它的完整提示词（包含主体、场景、光影、质感、风格、构图、色调等要素）
2. 从所有图片的提示词中，提取公共的风格关键词和视觉特征
3. 汇总为一个统一的风格描述

注意：
- 所有输出均使用中文
- referenceKeywords 应尽量详细完整（15-30个中文关键词/短语），覆盖风格、质感、光影、构图等维度
- description 应以「生图提示词」的角度描述风格，后续可直接拼接到生图 prompt 中使用
- name 为简短中文风格名（2-4字）

请输出以下 JSON 格式：
{
  "name": "2-4字中文风格名",
  "description": "80-150字中文风格提示词描述，可直接用于生图prompt的style部分",
  "palette": ["主色调1", "主色调2", "主色调3"],
  "lightingLanguage": "中文光影描述（如：柔和漫射光、黄金时刻暖光）",
  "materialPreference": "中文材质质感（如：油画笔触质感、照片级皮肤细节）",
  "eraConstraints": ["时代或地域风格约束"],
  "cameraStyle": "中文构图/镜头风格（如：浅景深虚化、广角电影感构图）",
  "referenceKeywords": ["关键词1", "关键词2", "...（15-30个中文关键词/短语）"],
  "tone": "中文情绪氛围描述"
}`;

const GEMINI_SYNTHESIS_PROMPT = `你是顶级视觉风格分析师。以下是对多张参考图片通过 AI 反推得到的生成提示词（英文），请从中提炼出这些图片共同的视觉风格特征。

═══ 各图片的反推词 ═══
{{REVERSE_PROMPTS}}

═══ 你的任务 ═══
1. 分析所有反推词中反复出现的视觉要素（渲染风格、光影手法、材质质感、色调偏好、构图规律等）
2. 提炼出一个统一的、可复用的风格定义
3. 重点区分："三维真实""三维三渲二（Cel-Shaded）""2D动漫""水彩""像素"等容易混淆的风格

注意：
- 所有输出均使用中文
- description 应该精确描述这些图片的共同渲染/绘制风格，后续会直接作为生图的 style 指导
- referenceKeywords 要尽量详细（15-30个中文关键词/短语），既包含英文原始关键词的中文翻译，也包含你总结出的风格特征
- 如果反推词中明确提到 cel-shading / toon shading / anime rendering 等，name 中应准确反映
- name 为简短中文风格名（2-6字），要精准不含糊

请输出以下 JSON 格式：
{
  "name": "2-6字中文风格名（如：三维三渲二、赛璐璐动画、写实CG）",
  "description": "80-150字中文风格描述，精确定义渲染方式和视觉特征，可直接用于指导生图",
  "palette": ["主色调1", "主色调2", "主色调3"],
  "lightingLanguage": "光影风格（如：硬边卡通阴影、柔和体积光）",
  "materialPreference": "材质质感（如：扁平色块+描边、次表面散射皮肤）",
  "eraConstraints": ["时代或地域约束"],
  "cameraStyle": "构图/镜头风格",
  "referenceKeywords": ["关键词1", "关键词2", "...（15-30个）"],
  "tone": "情绪氛围"
}`;
