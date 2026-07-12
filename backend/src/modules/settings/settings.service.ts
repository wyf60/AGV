import { Injectable, Logger, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import {
  ModelEntry,
  ModelProvider,
  ProviderProtocol,
  ProviderType,
} from '../../entities/model-provider.entity';

export class CreateProviderDto {
  name: string;
  baseUrl: string;
  apiKey: string;
  protocol?: ProviderProtocol;
  models?: ModelEntry[];
  capabilities?: ProviderType[];
  isActive?: boolean;
  sortOrder?: number;
  headers?: Record<string, string>;
  notes?: string;
}

export class UpdateProviderDto {
  name?: string;
  baseUrl?: string;
  apiKey?: string;
  protocol?: ProviderProtocol;
  models?: ModelEntry[];
  capabilities?: ProviderType[];
  isActive?: boolean;
  sortOrder?: number;
  headers?: Record<string, string>;
  notes?: string;
}

export interface ProviderTestResult {
  success: boolean;
  latencyMs: number;
  models?: string[];
  error?: string;
}

@Injectable()
export class SettingsService {
  private readonly logger = new Logger(SettingsService.name);
  private providerCache: ModelProvider[] = [];

  constructor(
    @InjectRepository(ModelProvider)
    private readonly providerRepo: Repository<ModelProvider>,
  ) {}

  async listProviders(): Promise<ModelProvider[]> {
    const providers = await this.providerRepo.find({
      order: { sortOrder: 'ASC', createdAt: 'ASC' },
    });
    this.providerCache = providers;
    return providers;
  }

  async getProvider(id: string): Promise<ModelProvider> {
    const p = await this.providerRepo.findOne({ where: { id } });
    if (!p) throw new NotFoundException(`Provider ${id} not found`);
    return p;
  }

  async createProvider(dto: CreateProviderDto): Promise<ModelProvider> {
    const provider = this.providerRepo.create({
      name: dto.name,
      baseUrl: dto.baseUrl.replace(/\/+$/, ''),
      apiKey: dto.apiKey,
      protocol: dto.protocol || ProviderProtocol.OPENAI,
      models: dto.models || [],
      capabilities: dto.capabilities || [ProviderType.IMAGE],
      isActive: dto.isActive ?? true,
      sortOrder: dto.sortOrder ?? 0,
      headers: dto.headers || null,
      notes: dto.notes || null,
    });
    const saved = await this.providerRepo.save(provider);
    await this.refreshProviderCache();
    this.logger.log(`Created provider: ${saved.name} (${saved.id})`);
    return saved;
  }

  async updateProvider(id: string, dto: UpdateProviderDto): Promise<ModelProvider> {
    const provider = await this.getProvider(id);
    if (dto.baseUrl) dto.baseUrl = dto.baseUrl.replace(/\/+$/, '');
    Object.assign(provider, dto);
    const saved = await this.providerRepo.save(provider);
    await this.refreshProviderCache();
    this.logger.log(`Updated provider: ${saved.name} (${saved.id})`);
    return saved;
  }

  async deleteProvider(id: string): Promise<void> {
    const provider = await this.getProvider(id);
    await this.providerRepo.remove(provider);
    await this.refreshProviderCache();
    this.logger.log(`Deleted provider: ${provider.name} (${id})`);
  }

  async testProvider(id: string): Promise<ProviderTestResult> {
    const provider = await this.getProvider(id);
    const start = Date.now();

    try {
      const res = await fetch(`${provider.baseUrl}/models`, {
        headers: {
          Authorization: `Bearer ${provider.apiKey}`,
          ...provider.headers,
        },
        signal: AbortSignal.timeout(10000),
      });

      const latencyMs = Date.now() - start;

      if (!res.ok) {
        const errText = await res.text().catch(() => '');
        return { success: false, latencyMs, error: `HTTP ${res.status}: ${errText.slice(0, 200)}` };
      }

      const data = await res.json().catch(() => ({}));
      const models = data.data?.map((m: any) => m.id) || [];

      return { success: true, latencyMs, models };
    } catch (err: any) {
      return { success: false, latencyMs: Date.now() - start, error: err.message };
    }
  }

  // ─── Used by ModelPlatformService to get runtime config ───

  getCachedProvider(
    protocol: ProviderProtocol,
    capability?: ProviderType,
  ): ModelProvider | null {
    return (
      this.providerCache.find(
        (provider) =>
          provider.isActive &&
          provider.protocol === protocol &&
          (!capability || provider.capabilities.includes(capability)),
      ) || null
    );
  }

  getCachedProviderByBaseUrl(baseUrl: string): ModelProvider | null {
    const normalized = baseUrl.replace(/\/+$/, '');
    return (
      this.providerCache.find(
        (provider) =>
          provider.isActive && provider.baseUrl.replace(/\/+$/, '') === normalized,
      ) || null
    );
  }

  async resolveProvider(
    modelId: string,
    capability: ProviderType,
    protocol = ProviderProtocol.OPENAI,
  ): Promise<{ provider: ModelProvider; resolvedModel: string } | null> {
    const providers = await this.getActiveProviders(protocol, capability);

    for (const provider of providers) {
      const match = provider.models.find(
        (model) => model.id === modelId || model.label === modelId,
      );
      if (match) return { provider, resolvedModel: match.id };
    }

    const fallback = providers[0];
    return fallback ? { provider: fallback, resolvedModel: modelId } : null;
  }

  async getActiveProviderForModel(modelId: string): Promise<{ provider: ModelProvider; resolvedModel: string } | null> {
    const providers = await this.getActiveProviders();

    for (const provider of providers) {
      const match = provider.models.find(
        (m) => m.id === modelId || m.label === modelId,
      );
      if (match) {
        return { provider, resolvedModel: match.id };
      }
    }

    return null;
  }

  async getActiveProvidersByCapability(type: ProviderType): Promise<ModelProvider[]> {
    const all = await this.getActiveProviders();
    return all.filter((p) => p.capabilities.includes(type));
  }

  private async getActiveProviders(
    protocol?: ProviderProtocol,
    capability?: ProviderType,
  ): Promise<ModelProvider[]> {
    const all = await this.providerRepo.find({
      where: { isActive: true },
      order: { sortOrder: 'ASC' },
    });
    this.providerCache = all;
    return all.filter(
      (provider) =>
        (!protocol || provider.protocol === protocol) &&
        (!capability || provider.capabilities.includes(capability)),
    );
  }

  private async refreshProviderCache(): Promise<void> {
    this.providerCache = await this.providerRepo.find({
      order: { sortOrder: 'ASC', createdAt: 'ASC' },
    });
  }

  async getAllActiveModels(): Promise<Array<ModelEntry & { providerId: string; providerName: string }>> {
    const providers = await this.providerRepo.find({
      where: { isActive: true },
      order: { sortOrder: 'ASC' },
    });

    const result: Array<ModelEntry & { providerId: string; providerName: string }> = [];
    for (const p of providers) {
      for (const m of p.models) {
        result.push({ ...m, providerId: p.id, providerName: p.name });
      }
    }
    return result;
  }

  async seedDefaultProviders(): Promise<void> {
    const count = await this.providerRepo.count();
    if (count > 0) {
      await this.refreshProviderCache();
      return;
    }

    this.logger.log('Seeding default model providers...');

    const unifiedBaseUrl = process.env.MODEL_API_BASE_URL || '';
    const unifiedApiKey = process.env.MODEL_API_KEY || '';
    const baseUrl =
      process.env.LLM_BASE_URL || process.env.DEEPSEEK_BASE_URL || '';
    const canvasKey = process.env.CANVAS_MODEL_API_KEY || '';
    const llmKey =
      process.env.LLM_API_KEY || process.env.DEEPSEEK_API_KEY || '';
    const modaiKey = process.env.MODAI_API_KEY || '';
    const modaiBaseUrl = process.env.MODAI_BASE_URL || '';

    // 1. Unified OpenAI-compatible provider (preferred personal config)
    if (unifiedBaseUrl && unifiedApiKey) {
      await this.createProvider({
        name: '默认模型接口',
        baseUrl: unifiedBaseUrl,
        apiKey: unifiedApiKey,
        protocol: ProviderProtocol.OPENAI,
        capabilities: [
          ProviderType.LLM,
          ProviderType.IMAGE,
          ProviderType.VIDEO,
        ],
        models: [],
        sortOrder: 0,
        notes: '由统一环境变量首次导入，可在设置页继续维护模型列表',
      });
    }

    // 2. Legacy canvas generation config (migration only)
    if (baseUrl && canvasKey) {
      await this.createProvider({
        name: 'Model 平台 · 画布生成',
        baseUrl,
        apiKey: canvasKey,
        protocol: ProviderProtocol.OPENAI,
        capabilities: [ProviderType.IMAGE, ProviderType.VIDEO],
        models: [
          { id: 'gpt-image-2', label: 'GPT Image 2', type: ProviderType.IMAGE, isDefault: true },
          { id: 'gemini-3-pro-image', label: 'Gemini 3 Pro', type: ProviderType.IMAGE },
          { id: 'gemini-3.1-flash-image', label: 'Gemini 3.1 Flash', type: ProviderType.IMAGE },
          { id: 'doubao-seedance-2-0-260128', label: 'Seedance 2.0', type: ProviderType.VIDEO, isDefault: true },
          { id: 'doubao-seedance-2-0-fast-260128', label: 'Seedance 2.0 Fast', type: ProviderType.VIDEO },
        ],
        sortOrder: 0,
        notes: '画布创意空间使用，生成图片和视频',
      });
    }

    // 3. Legacy LLM config (migration only)
    if (baseUrl && llmKey) {
      await this.createProvider({
        name: 'Model 平台 · 推理模型',
        baseUrl,
        apiKey: llmKey,
        protocol: ProviderProtocol.OPENAI,
        capabilities: [ProviderType.LLM],
        models: [
          { id: 'claude-opus-4-7', label: 'Claude Opus 4.7', type: ProviderType.LLM, isDefault: true },
          { id: 'claude-sonnet-4-6', label: 'Claude Sonnet 4.6', type: ProviderType.LLM },
          { id: 'deepseek-v4-pro', label: 'DeepSeek V4 Pro', type: ProviderType.LLM },
          { id: 'deepseek-v4-flash', label: 'DeepSeek V4 Flash', type: ProviderType.LLM },
          { id: 'gpt-5.5', label: 'GPT 5.5', type: ProviderType.LLM },
          { id: 'gpt-5.4', label: 'GPT 5.4', type: ProviderType.LLM },
        ],
        sortOrder: 1,
        notes: '剧本解析、角色分析、推理任务使用',
      });
    }

    // 4. Legacy aggregated media config (migration only)
    if (modaiBaseUrl && modaiKey) {
      await this.createProvider({
        name: '魔袋平台',
        baseUrl: modaiBaseUrl,
        apiKey: modaiKey,
        protocol: ProviderProtocol.MODAI,
        capabilities: [ProviderType.IMAGE, ProviderType.VIDEO, ProviderType.TTS, ProviderType.MUSIC, ProviderType.SFX],
        models: [
          { id: 'gpt-image', label: 'GPT Image (魔袋)', type: ProviderType.IMAGE, isDefault: true },
          { id: 'doubao-image', label: '豆包生图', type: ProviderType.IMAGE },
          { id: 'gemini-image', label: 'Gemini 生图', type: ProviderType.IMAGE },
          { id: 'midjourney', label: 'Midjourney', type: ProviderType.IMAGE },
          { id: 'seedance-1.5', label: 'Seedance 1.5', type: ProviderType.VIDEO },
          { id: 'veo', label: 'Veo 视频', type: ProviderType.VIDEO },
          { id: 'doubao-tts', label: '豆包 TTS', type: ProviderType.TTS, isDefault: true },
          { id: 'minimax-tts', label: 'MiniMax TTS', type: ProviderType.TTS },
          { id: 'mimo-tts', label: 'Mimo TTS', type: ProviderType.TTS },
          { id: 'suno-music', label: 'Suno 音乐', type: ProviderType.MUSIC },
          { id: 'sfx', label: '音效生成', type: ProviderType.SFX },
        ],
        sortOrder: 2,
        notes: '魔袋一站式 AI 平台，含生图/视频/语音/音乐/音效',
      });
    }

    await this.refreshProviderCache();
    this.logger.log('Default providers seeded');
  }
}
