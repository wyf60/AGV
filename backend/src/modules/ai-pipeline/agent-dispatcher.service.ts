import { Injectable, Logger, Inject, forwardRef } from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import {
  PendingAction,
  Character,
  Scene,
  Prop,
  Project,
  CharacterAppearance,
} from '../../entities';
import { getToolByName } from './agent-tools';
import type { AIPipelineService } from './ai-pipeline.service';

@Injectable()
export class AgentActionDispatcher {
  private readonly logger = new Logger(AgentActionDispatcher.name);

  constructor(
    @InjectRepository(PendingAction) private readonly actionRepo: Repository<PendingAction>,
    @InjectRepository(Character) private readonly characterRepo: Repository<Character>,
    @InjectRepository(Scene) private readonly sceneRepo: Repository<Scene>,
    @InjectRepository(Prop) private readonly propRepo: Repository<Prop>,
    @InjectRepository(Project) private readonly projectRepo: Repository<Project>,
    @InjectRepository(CharacterAppearance) private readonly appearanceRepo: Repository<CharacterAppearance>,
    @Inject(forwardRef(() => require('./ai-pipeline.service').AIPipelineService))
    private readonly pipelineService: AIPipelineService,
  ) {}

  async createPendingActions(
    projectId: string,
    userId: string,
    toolCalls: Array<{ name: string; arguments: Record<string, any> }>,
    llmReply: string,
  ): Promise<PendingAction[]> {
    const actions: PendingAction[] = [];

    for (const call of toolCalls) {
      const schema = getToolByName(call.name);
      const riskLevel = schema?.riskLevel ?? 'high';
      const description = this.getActionDescription(call.name, call.arguments);

      const action = this.actionRepo.create({
        projectId,
        userId,
        toolName: call.name,
        parameters: call.arguments,
        riskLevel,
        status: riskLevel === 'low' ? 'approved' : 'pending',
        description,
        llmReplyText: llmReply,
      });

      actions.push(await this.actionRepo.save(action));
    }

    return actions;
  }

  async executeAction(actionId: string): Promise<{ success: boolean; message: string }> {
    const action = await this.actionRepo.findOneOrFail({ where: { id: actionId } });

    if (action.status !== 'approved') {
      return { success: false, message: `操作状态为 ${action.status}，无法执行` };
    }

    try {
      const result = await this.routeAction(action);
      action.status = 'executed';
      await this.actionRepo.save(action);
      return result;
    } catch (err) {
      this.logger.error(`执行操作 ${action.toolName} 失败: ${err.message}`, err.stack);
      return { success: false, message: err.message };
    }
  }

  async rejectAction(actionId: string): Promise<void> {
    const action = await this.actionRepo.findOneOrFail({ where: { id: actionId } });
    action.status = 'rejected';
    await this.actionRepo.save(action);
  }

  getActionDescription(toolName: string, params: Record<string, any>): string {
    const map: Record<string, () => string> = {
      updateCharacterDescription: () => `修改角色「${params.characterName}」的描述`,
      updateSceneDescription: () => `修改场景「${params.sceneName}」的描述`,
      updatePropDescription: () => `修改道具「${params.propName}」的描述`,
      addCharacter: () => `添加新角色「${params.name}」(${params.type})`,
      addScene: () => `添加新场景「${params.name}」`,
      addProp: () => `添加新道具「${params.name}」`,
      removeCharacter: () => `删除角色「${params.characterName}」`,
      updateAppearanceDescription: () => `修改角色「${params.characterName}」的外观描述`,
      regenerateImage: () => `重新生成${params.assetType}「${params.assetName}」的图片`,
      updatePropCategory: () => `修改道具「${params.propName}」的分类为「${params.newCategory}」`,
      linkPropToCharacters: () => `更新道具「${params.propName}」的关联角色`,
      updateSceneConditions: () => `修改场景「${params.sceneName}」的环境条件`,
      updateScript: () => `修改剧本内容`,
      reStructurize: () => `重新结构化分析剧本`,
      confirmAndProceed: () => `确认当前阶段，进入${params.nextStep}`,
      adjustVisualStyle: () => `调整项目视觉风格`,
      regenerateBatch: () => `批量重新生成${params.assetType}图片`,
      switchImageModel: () => `切换「${params.assetName}」的生图模型为${params.newModel}`,
      updateShotDescription: () => `修改分镜「${params.shotLabel}」的描述`,
      regenerateShotImage: () => `重新生成分镜「${params.shotLabel}」的图片`,
      adjustShotCamera: () => `调整分镜「${params.shotLabel}」的镜头参数`,
      reorderShots: () => `重排分镜顺序`,
      splitShot: () => `拆分分镜「${params.shotLabel}」`,
      mergeShots: () => `合并分镜`,
    };

    const fn = map[toolName];
    return fn ? fn() : `执行操作 ${toolName}`;
  }

  private async routeAction(
    action: PendingAction,
  ): Promise<{ success: boolean; message: string }> {
    const { toolName, parameters: p, projectId, userId } = action;

    switch (toolName) {
      case 'updateCharacterDescription': {
        const char = await this.characterRepo.findOneOrFail({
          where: { projectId, name: p.characterName },
        });
        char.description = p.newDescription;
        await this.characterRepo.save(char);
        return { success: true, message: `角色「${p.characterName}」描述已更新` };
      }

      case 'updateSceneDescription': {
        const scene = await this.sceneRepo.findOneOrFail({
          where: { projectId, name: p.sceneName },
        });
        scene.description = p.newDescription;
        await this.sceneRepo.save(scene);
        return { success: true, message: `场景「${p.sceneName}」描述已更新` };
      }

      case 'updatePropDescription': {
        const prop = await this.propRepo.findOneOrFail({
          where: { projectId, name: p.propName },
        });
        prop.description = p.newDescription;
        await this.propRepo.save(prop);
        return { success: true, message: `道具「${p.propName}」描述已更新` };
      }

      case 'addCharacter': {
        const char = this.characterRepo.create({
          projectId,
          name: p.name,
          type: p.type,
          description: p.description,
        });
        await this.characterRepo.save(char);
        return { success: true, message: `角色「${p.name}」已创建` };
      }

      case 'addScene': {
        const scene = this.sceneRepo.create({
          projectId,
          name: p.name,
          description: p.description,
        });
        await this.sceneRepo.save(scene);
        return { success: true, message: `场景「${p.name}」已创建` };
      }

      case 'addProp': {
        const prop = this.propRepo.create({
          projectId,
          name: p.name,
          description: p.description,
          category: p.category || '场景道具',
        });
        await this.propRepo.save(prop);
        return { success: true, message: `道具「${p.name}」已创建` };
      }

      case 'removeCharacter': {
        const char = await this.characterRepo.findOneOrFail({
          where: { projectId, name: p.characterName },
        });
        char.archived = true;
        await this.characterRepo.save(char);
        return { success: true, message: `角色「${p.characterName}」已归档` };
      }

      case 'updateAppearanceDescription': {
        const char = await this.characterRepo.findOneOrFail({
          where: { projectId, name: p.characterName },
        });
        const where: any = { characterId: char.id };
        if (p.appearanceName) where.name = p.appearanceName;
        const appearance = await this.appearanceRepo.findOneOrFail({ where });
        appearance.description = p.newDescription;
        await this.appearanceRepo.save(appearance);
        return { success: true, message: `角色「${p.characterName}」外观描述已更新` };
      }

      case 'regenerateImage': {
        const assetId = await this.resolveAssetId(projectId, p.assetType, p.assetName);
        await this.pipelineService.regenerateSingleAsset(
          projectId,
          userId,
          p.assetType,
          assetId,
          p.imageModel,
          undefined,
          p.customPrompt,
        );
        return { success: true, message: `${p.assetType}「${p.assetName}」图片重新生成已触发` };
      }

      case 'updatePropCategory': {
        const prop = await this.propRepo.findOneOrFail({
          where: { projectId, name: p.propName },
        });
        prop.category = p.newCategory;
        await this.propRepo.save(prop);
        return { success: true, message: `道具「${p.propName}」分类已更新为「${p.newCategory}」` };
      }

      case 'linkPropToCharacters': {
        const prop = await this.propRepo.findOneOrFail({
          where: { projectId, name: p.propName },
        });
        const charIds: string[] = [];
        for (const cName of p.characterNames) {
          const c = await this.characterRepo.findOneOrFail({
            where: { projectId, name: cName },
          });
          charIds.push(c.id);
        }
        prop.relatedCharacterIds = charIds;
        await this.propRepo.save(prop);
        return { success: true, message: `道具「${p.propName}」关联角色已更新` };
      }

      case 'updateSceneConditions': {
        const scene = await this.sceneRepo.findOneOrFail({
          where: { projectId, name: p.sceneName },
        });
        if (p.timeOfDay !== undefined) scene.timeOfDay = p.timeOfDay;
        if (p.weather !== undefined) scene.weather = p.weather;
        if (p.crowdLevel !== undefined) scene.crowdLevel = p.crowdLevel;
        await this.sceneRepo.save(scene);
        return { success: true, message: `场景「${p.sceneName}」环境条件已更新` };
      }

      case 'updateScript': {
        await this.pipelineService.confirmRevision(projectId, userId);
        return { success: true, message: '剧本修改已应用' };
      }

      case 'reStructurize': {
        await this.pipelineService.diffStructurize(projectId);
        return { success: true, message: '结构化分析已完成' };
      }

      case 'confirmAndProceed': {
        return { success: true, message: `已确认进入${p.nextStep}` };
      }

      case 'adjustVisualStyle': {
        const project = await this.projectRepo.findOneOrFail({
          where: { id: projectId },
        });
        project.visualStyle = p.newStyleId;
        await this.projectRepo.save(project);
        return { success: true, message: `视觉风格已调整为「${p.newStyleId}」` };
      }

      case 'updateShotDescription':
      case 'regenerateShotImage':
      case 'adjustShotCamera':
      case 'reorderShots':
      case 'splitShot':
      case 'mergeShots':
      case 'regenerateBatch':
      case 'switchImageModel':
        return { success: false, message: '功能开发中' };

      default:
        return { success: false, message: `未知操作: ${toolName}` };
    }
  }

  private async resolveAssetId(
    projectId: string,
    assetType: string,
    assetName: string,
  ): Promise<string> {
    switch (assetType) {
      case 'character-appearance': {
        const char = await this.characterRepo.findOneOrFail({
          where: { projectId, name: assetName },
          relations: ['appearances'],
        });
        if (!char.appearances?.length) {
          throw new Error(`角色「${assetName}」没有外观记录`);
        }
        return char.appearances[0].id;
      }
      case 'scene': {
        const scene = await this.sceneRepo.findOneOrFail({
          where: { projectId, name: assetName },
        });
        return scene.id;
      }
      case 'prop': {
        const prop = await this.propRepo.findOneOrFail({
          where: { projectId, name: assetName },
        });
        return prop.id;
      }
      default:
        throw new Error(`未知资产类型: ${assetType}`);
    }
  }
}
