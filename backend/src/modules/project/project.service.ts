import { Injectable, NotFoundException } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { Project, ProjectStatus, Episode, Location, SceneAsset, PropAsset, CharacterAppearance, VisualStylePreset } from '../../entities';
import { CreateProjectDto, UpdateProjectDto } from './project.dto';
import { ComplexityEvaluator } from '../content-definition/complexity-evaluator';
import {
  ContentDefinition,
  buildContentDefFromLegacy,
} from '../content-definition/content-definition.types';

@Injectable()
export class ProjectService {
  constructor(
    @InjectRepository(Project)
    private readonly projectRepo: Repository<Project>,
    @InjectRepository(Episode)
    private readonly episodeRepo: Repository<Episode>,
    @InjectRepository(SceneAsset)
    private readonly sceneAssetRepo: Repository<SceneAsset>,
    @InjectRepository(PropAsset)
    private readonly propAssetRepo: Repository<PropAsset>,
    @InjectRepository(CharacterAppearance)
    private readonly appearanceRepo: Repository<CharacterAppearance>,
    @InjectRepository(Location)
    private readonly locationRepo: Repository<Location>,
    @InjectRepository(VisualStylePreset)
    private readonly stylePresetRepo: Repository<VisualStylePreset>,
    private readonly complexityEvaluator: ComplexityEvaluator,
  ) {}

  async create(userId: string, dto: CreateProjectDto): Promise<Project> {
    // 1. 合并 contentDef：优先用 dto.contentDef，否则从旧字段构造，再用 dto 覆盖
    //    这样老前端不传 contentDef 也能正常工作
    const legacyDef = buildContentDefFromLegacy({
      aspectRatio: dto.aspectRatio,
      episodeDuration: dto.episodeDuration,
      episodeCount: dto.episodeCount,
      userPrompt: dto.userPrompt,
    });
    const contentDef: ContentDefinition = {
      ...legacyDef,
      ...(dto.contentDef || {}),
    };

    // 2. 计算复杂度
    const profile = this.complexityEvaluator.evaluate(contentDef);

    // 3. 推断用户描述：rawUserDescription 优先，否则用 userPrompt
    const rawUserDescription = dto.rawUserDescription ?? dto.userPrompt ?? null;

    const project = this.projectRepo.create({
      userId,
      name: dto.name,
      visualStyle: dto.visualStyle,
      aspectRatio: dto.aspectRatio,
      episodeDuration: dto.episodeDuration,
      episodeCount: dto.episodeCount,
      userPrompt: dto.userPrompt,
      scriptEngine: dto.scriptEngine || 'auto',
      status: ProjectStatus.DRAFT,
      rawUserDescription,
      contentDef,
      complexityScore: profile.score,
      intakeAnalysis: dto.intakeAnalysis ?? null,
    });
    return this.projectRepo.save(project);
  }

  async findAllByUser(userId: string): Promise<Project[]> {
    const projects = await this.projectRepo
      .createQueryBuilder('p')
      .leftJoinAndSelect('p.characters', 'char')
      .leftJoin('p.episodes', 'ep')
      .addSelect(['ep.id', 'ep.number', 'ep.title', 'ep.status', 'ep.duration'])
      .where('p.userId = :userId', { userId })
      .orderBy('p.updatedAt', 'DESC')
      .getMany();
    return projects;
  }

  async findOne(id: string, includeStoryboard = false): Promise<Project> {
    const [project, episodes] = await Promise.all([
      this.projectRepo.findOne({
        where: { id },
        relations: [
          'characters',
          'characters.appearances',
          'scenes',
          'scenes.assets',
          'scenes.location',
          'locations',
          'props',
          'props.assets',
        ],
      }),
      (() => {
        const qb = this.episodeRepo
          .createQueryBuilder('ep')
          .select([
            'ep.id', 'ep.projectId', 'ep.number', 'ep.title',
            'ep.characterIds', 'ep.sceneIds', 'ep.propIds',
            'ep.scriptContent', 'ep.originalScriptContent',
            'ep.structuredContent',
            'ep.videoUrl', 'ep.duration', 'ep.status', 'ep.createdAt',
          ])
          .where('ep.projectId = :id', { id })
          .orderBy('ep.number', 'ASC');

        if (includeStoryboard) {
          qb.leftJoinAndSelect('ep.storyboard', 'storyboard');
          qb.addOrderBy('storyboard.order', 'ASC');
          qb.addOrderBy('storyboard.createdAt', 'ASC'); // 同 order 的两条按创建时间稳定排序
        }
        return qb.getMany();
      })(),
    ]);

    if (!project) throw new NotFoundException('项目不存在');
    project.episodes = episodes;

    // Attach display name for custom visual styles (UUID-based)
    if (project.visualStyle?.match(/^[0-9a-f]{8}-/)) {
      const preset = await this.stylePresetRepo.findOne({
        where: { id: project.visualStyle },
        select: ['id', 'name'],
      });
      (project as any).visualStyleName = preset?.name || null;
    }

    // Auto-fix stuck assets: if imageUrl exists but status is still 'generating', mark as completed
    this.fixStuckAssets(project).catch(() => {});

    return project;
  }

  private async fixStuckAssets(project: Project) {
    const fixes: Promise<any>[] = [];
    for (const scene of project.scenes || []) {
      for (const a of scene.assets || []) {
        if (a.status === 'generating' && a.imageUrl) {
          fixes.push(this.sceneAssetRepo.update(a.id, { status: 'completed' } as any));
          a.status = 'completed' as any;
        }
      }
    }
    for (const prop of project.props || []) {
      for (const a of prop.assets || []) {
        if (a.status === 'generating' && a.imageUrl) {
          fixes.push(this.propAssetRepo.update(a.id, { status: 'completed' } as any));
          a.status = 'completed' as any;
        }
      }
    }
    for (const char of project.characters || []) {
      for (const a of char.appearances || []) {
        if (a.status === 'generating' && a.imageUrl) {
          fixes.push(this.appearanceRepo.update(a.id, { status: 'completed' } as any));
          a.status = 'completed' as any;
        }
      }
    }
    if (fixes.length > 0) await Promise.all(fixes);
  }

  async update(id: string, dto: UpdateProjectDto): Promise<Project> {
    // 如果更新涉及 contentDef，重算复杂度
    // TypeORM 的 DeepPartial 对 Record<string, unknown> 类型不友好，这里用 any 绕过
    const patch: any = { ...dto };
    if (dto.contentDef) {
      const profile = this.complexityEvaluator.evaluate(dto.contentDef);
      patch.complexityScore = profile.score;
    }
    await this.projectRepo.update(id, patch);
    return this.findOne(id);
  }

  async updateStatus(id: string, status: ProjectStatus): Promise<void> {
    await this.projectRepo.update(id, { status });
  }

  async delete(id: string): Promise<void> {
    await this.projectRepo.delete(id);
  }
}
