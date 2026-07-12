import {
  Controller,
  Get,
  Post,
  Put,
  Patch,
  Delete,
  Body,
  Param,
  Query,
  Inject,
  forwardRef,
  UseGuards,
  Req,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import { ProjectService } from './project.service';
import { AIPipelineService } from '../ai-pipeline/ai-pipeline.service';
import { CreateProjectDto, UpdateProjectDto } from './project.dto';
import { Character, CharacterAppearance, Scene, Location, SceneAsset, Prop, PropAsset, StoryboardShot, Episode, CharacterType } from '../../entities';
import { OptionalJwtGuard } from '../auth/jwt-auth.guard';

const DEV_USER_ID = 'dev-user-00000000';

function getUserId(req: any): string {
  return req.user?.userId || DEV_USER_ID;
}

@UseGuards(OptionalJwtGuard)
@Controller('api/projects')
export class ProjectController {
  constructor(
    private readonly projectService: ProjectService,
    @Inject(forwardRef(() => AIPipelineService))
    private readonly pipelineService: AIPipelineService,
    @InjectRepository(Character)
    private readonly characterRepo: Repository<Character>,
    @InjectRepository(CharacterAppearance)
    private readonly appearanceRepo: Repository<CharacterAppearance>,
    @InjectRepository(Scene)
    private readonly sceneRepo: Repository<Scene>,
    @InjectRepository(Location)
    private readonly locationRepo: Repository<Location>,
    @InjectRepository(SceneAsset)
    private readonly sceneAssetRepo: Repository<SceneAsset>,
    @InjectRepository(Prop)
    private readonly propRepo: Repository<Prop>,
    @InjectRepository(PropAsset)
    private readonly propAssetRepo: Repository<PropAsset>,
    @InjectRepository(StoryboardShot)
    private readonly shotRepo: Repository<StoryboardShot>,
    @InjectRepository(Episode)
    private readonly episodeRepo: Repository<Episode>,
  ) {}

  @Post()
  async create(@Body() dto: CreateProjectDto, @Req() req: any) {
    return this.projectService.create(getUserId(req), dto);
  }

  @Get()
  async findAll(@Req() req: any) {
    return this.projectService.findAllByUser(getUserId(req));
  }

  @Get(':id')
  async findOne(@Param('id') id: string, @Query('storyboard') storyboard?: string) {
    return this.projectService.findOne(id, storyboard === 'true');
  }

  @Put(':id')
  async update(@Param('id') id: string, @Body() dto: UpdateProjectDto) {
    return this.projectService.update(id, dto);
  }

  @Patch(':id/characters/:charId/voice')
  async updateCharacterVoice(
    @Param('charId') charId: string,
    @Body() body: { type: string; voiceId: string; voiceName: string; gender: string; tags: string[]; provider?: string },
  ) {
    await this.characterRepo.update(charId, { voiceConfig: body as any });
    return { success: true };
  }

  @Post(':id/characters')
  async createCharacter(
    @Param('id') projectId: string,
    @Body() body: { name?: string; type?: CharacterType; description?: string },
  ) {
    const name = (body.name || '').trim();
    if (!name) return { success: false, error: '角色名称不能为空' };
    const character = await this.characterRepo.save(this.characterRepo.create({
      projectId,
      name,
      type: body.type || CharacterType.SUPPORTING,
      description: (body.description || '').trim(),
      originalDescription: null,
    }));
    return { success: true, character };
  }

  @Patch(':id/characters/:charId')
  async updateCharacter(
    @Param('charId') charId: string,
    @Body() body: { name?: string; type?: CharacterType; description?: string },
  ) {
    const updates: Record<string, any> = {};
    if (body.name !== undefined) updates.name = body.name.trim();
    if (body.type !== undefined) updates.type = body.type;
    if (body.description !== undefined) updates.description = body.description;
    if (Object.keys(updates).length > 0) {
      await this.characterRepo.update(charId, updates);
    }
    return { success: true };
  }

  @Delete(':id/characters/:charId')
  async deleteCharacter(@Param('id') projectId: string, @Param('charId') charId: string) {
    await this.characterRepo.delete(charId);
    const episodes = await this.episodeRepo.find({ where: { projectId } });
    for (const ep of episodes) {
      if (ep.characterIds?.includes(charId)) {
        ep.characterIds = ep.characterIds.filter((id) => id !== charId);
        await this.episodeRepo.save(ep);
      }
    }
    return { success: true };
  }

  @Patch(':id/appearances/:appId')
  async updateAppearance(
    @Param('appId') appId: string,
    @Body() body: { description?: string; imageUrl?: string; status?: string; referenceImages?: string[]; sheetDescription?: string },
  ) {
    const update: Record<string, any> = {};
    if (body.description !== undefined) update.description = body.description;
    if (body.imageUrl !== undefined) update.imageUrl = body.imageUrl;
    if (body.status !== undefined) update.status = body.status;
    if (body.referenceImages !== undefined) update.referenceImages = body.referenceImages;
    if (body.sheetDescription !== undefined) update.sheetDescription = body.sheetDescription;
    if (Object.keys(update).length > 0) {
      await this.appearanceRepo.update(appId, update);
    }
    return { success: true };
  }

  @Post(':id/appearances/:appId/restore-description')
  async restoreAppearanceDescription(@Param('appId') appId: string) {
    const app = await this.appearanceRepo.findOne({ where: { id: appId } });
    if (!app) return { success: false, error: '形象不存在' };
    if (!app.originalDescription) return { success: false, error: '没有可恢复的初始描述' };
    await this.appearanceRepo.update(appId, { description: app.originalDescription });
    return { success: true, description: app.originalDescription };
  }

  @Patch(':id/scenes/:sceneId')
  async updateScene(
    @Param('sceneId') sceneId: string,
    @Body() body: { name?: string; description?: string },
  ) {
    const updates: Record<string, any> = {};
    if (body.name !== undefined) updates.name = body.name.trim();
    if (body.description !== undefined) {
      updates.description = body.description;
    }
    if (Object.keys(updates).length > 0) {
      await this.sceneRepo.update(sceneId, updates);
    }
    return { success: true };
  }

  @Post(':id/scenes')
  async createScene(
    @Param('id') projectId: string,
    @Body() body: { name?: string; description?: string },
  ) {
    const name = (body.name || '').trim();
    if (!name) return { success: false, error: '场景名称不能为空' };
    const scene = await this.sceneRepo.save(this.sceneRepo.create({
      projectId,
      name,
      description: (body.description || '').trim(),
      originalDescription: null,
      episodeIds: [],
    }));
    return { success: true, scene };
  }

  @Delete(':id/scenes/:sceneId')
  async deleteScene(@Param('id') projectId: string, @Param('sceneId') sceneId: string) {
    await this.sceneRepo.delete(sceneId);
    const episodes = await this.episodeRepo.find({ where: { projectId } });
    for (const ep of episodes) {
      if (ep.sceneIds?.includes(sceneId)) {
        ep.sceneIds = ep.sceneIds.filter((id) => id !== sceneId);
        await this.episodeRepo.save(ep);
      }
    }
    return { success: true };
  }

  @Post(':id/scenes/:sceneId/restore-description')
  async restoreSceneDescription(@Param('sceneId') sceneId: string) {
    const scene = await this.sceneRepo.findOne({ where: { id: sceneId } });
    if (!scene) return { success: false, error: '场景不存在' };
    if (!scene.originalDescription) return { success: false, error: '没有可恢复的初始描述' };
    await this.sceneRepo.update(sceneId, { description: scene.originalDescription });
    return { success: true, description: scene.originalDescription };
  }

  /**
   * 批量保存全景图拆分出的视角面（前端 three.js 渲染并上传后调用）
   * - 旧的同 viewType 切片会先被清掉，避免重复
   * - 每张面用规范 viewType: 'pano-slice-{azimuth}'
   */
  @Post(':id/scenes/:sceneId/panorama-slices')
  async savePanoramaSlices(
    @Param('sceneId') sceneId: string,
    @Body() body: {
      slices: Array<{
        imageUrl: string;
        azimuth: number;
        elevation: number;
        fov: number;
      }>;
      panoramaAssetId?: string;  // 来自哪张全景图
      replace?: boolean;          // true = 先删除旧的所有 pano-slice-* 再保存
    },
  ) {
    if (!Array.isArray(body.slices) || body.slices.length === 0) {
      return { success: false, error: '没有可保存的切片' };
    }

    // 替换模式：先清掉旧的所有 pano-slice-*
    if (body.replace) {
      const oldSlices = await this.sceneAssetRepo.find({ where: { sceneId } });
      const toDelete = oldSlices.filter((a) => a.viewType?.startsWith('pano-slice-'));
      if (toDelete.length > 0) {
        await this.sceneAssetRepo.delete(toDelete.map((a) => a.id));
      }
    }

    // 批量创建
    const created: any[] = [];
    for (const slice of body.slices) {
      const azNorm = ((slice.azimuth % 360) + 360) % 360;
      const viewType = `pano-slice-${Math.round(azNorm)}`;
      const name = `${Math.round(azNorm)}°`;

      // 同 viewType 已存在则更新
      const existing = await this.sceneAssetRepo.findOne({ where: { sceneId, viewType } });
      if (existing) {
        await this.sceneAssetRepo.update(existing.id, {
          imageUrl: slice.imageUrl,
          name,
          status: 'completed' as any,
          parentAssetId: body.panoramaAssetId || null,
          description: `从全景图截取，方位角 ${Math.round(azNorm)}°，俯仰 ${Math.round(slice.elevation)}°，视野 ${Math.round(slice.fov)}°`,
        } as any);
        created.push({ id: existing.id, viewType, azimuth: azNorm });
      } else {
        const entity = this.sceneAssetRepo.create({
          sceneId,
          name,
          imageUrl: slice.imageUrl,
          viewType,
          parentAssetId: body.panoramaAssetId || null,
          description: `从全景图截取，方位角 ${Math.round(azNorm)}°，俯仰 ${Math.round(slice.elevation)}°，视野 ${Math.round(slice.fov)}°`,
          status: 'completed' as any,
        } as any);
        const saved: any = await this.sceneAssetRepo.save(entity);
        created.push({ id: saved.id, viewType, azimuth: azNorm });
      }
    }

    return { success: true, count: created.length, slices: created };
  }

  @Patch(':id/scene-assets/:assetId')
  async updateSceneAsset(
    @Param('assetId') assetId: string,
    @Body() body: { description?: string; viewType?: string; referenceImages?: string[]; imageUrl?: string; status?: string },
  ) {
    const updates: any = {};
    if (body.description !== undefined) updates.description = body.description;
    if (body.viewType !== undefined) updates.viewType = body.viewType;
    if (body.referenceImages !== undefined) updates.referenceImages = body.referenceImages;
    if (body.imageUrl !== undefined) updates.imageUrl = body.imageUrl;
    if (body.status !== undefined) updates.status = body.status;
    if (Object.keys(updates).length > 0) {
      await this.sceneAssetRepo.update(assetId, updates);
    }
    return { success: true };
  }

  @Delete(':id/scene-assets/:assetId')
  async deleteSceneAsset(@Param('assetId') assetId: string) {
    await this.sceneAssetRepo.delete(assetId);
    return { success: true };
  }

  @Patch(':id/props/:propId')
  async updateProp(
    @Param('propId') propId: string,
    @Body() body: { name?: string; description?: string; category?: string; relatedCharacterIds?: string[] },
  ) {
    const updates: Record<string, any> = {};
    if (body.name !== undefined) updates.name = body.name.trim();
    if (body.description !== undefined) {
      updates.description = body.description;
    }
    if (body.category !== undefined) {
      updates.category = body.category;
    }
    if (body.relatedCharacterIds !== undefined) {
      updates.relatedCharacterIds = body.relatedCharacterIds;
    }
    if (Object.keys(updates).length > 0) {
      await this.propRepo.update(propId, updates);
    }
    return { success: true };
  }

  @Post(':id/props')
  async createProp(
    @Param('id') projectId: string,
    @Body() body: { name?: string; description?: string; category?: string },
  ) {
    const name = (body.name || '').trim();
    if (!name) return { success: false, error: '道具名称不能为空' };
    const prop = await this.propRepo.save(this.propRepo.create({
      projectId,
      name,
      description: (body.description || '').trim(),
      originalDescription: null,
      category: body.category || '场景道具',
      relatedCharacterIds: [],
      episodeIds: [],
    }));
    return { success: true, prop };
  }

  @Delete(':id/props/:propId')
  async deleteProp(@Param('id') projectId: string, @Param('propId') propId: string) {
    await this.propRepo.delete(propId);
    const episodes = await this.episodeRepo.find({ where: { projectId } });
    for (const ep of episodes) {
      if (ep.propIds?.includes(propId)) {
        ep.propIds = ep.propIds.filter((id) => id !== propId);
        await this.episodeRepo.save(ep);
      }
    }
    return { success: true };
  }

  @Post(':id/props/:propId/restore-description')
  async restorePropDescription(@Param('propId') propId: string) {
    const prop = await this.propRepo.findOne({ where: { id: propId } });
    if (!prop) return { success: false, error: '道具不存在' };
    if (!prop.originalDescription) return { success: false, error: '没有可恢复的初始描述' };
    await this.propRepo.update(propId, { description: prop.originalDescription });
    return { success: true, description: prop.originalDescription };
  }

  @Patch(':id/prop-assets/:assetId')
  async updatePropAsset(
    @Param('assetId') assetId: string,
    @Body() body: { description?: string; viewType?: string; referenceImages?: string[]; imageUrl?: string; status?: string },
  ) {
    const updates: any = {};
    if (body.description !== undefined) updates.description = body.description;
    if (body.viewType !== undefined) updates.viewType = body.viewType;
    if (body.referenceImages !== undefined) updates.referenceImages = body.referenceImages;
    if (body.imageUrl !== undefined) updates.imageUrl = body.imageUrl;
    if (body.status !== undefined) updates.status = body.status;
    if (Object.keys(updates).length > 0) {
      await this.propAssetRepo.update(assetId, updates);
    }
    return { success: true };
  }

  @Patch(':id/shots/:shotId')
  async updateShot(
    @Param('shotId') shotId: string,
    @Body() body: {
      description?: string;
      referenceImages?: string[];
      shotType?: string;
      cameraMovement?: string;
      colorMood?: string;
      cameraSetup?: any;
      characterOverlays?: any[];
      backgroundCropUrl?: string | null;
    },
  ) {
    const updates: any = {};
    if (body.description !== undefined) updates.description = body.description;
    if (body.referenceImages !== undefined) updates.referenceImages = body.referenceImages;
    if (body.shotType !== undefined) updates.shotType = body.shotType;
    if (body.cameraMovement !== undefined) updates.cameraMovement = body.cameraMovement;
    if (body.colorMood !== undefined) updates.colorMood = body.colorMood;
    if (body.cameraSetup !== undefined) updates.cameraSetup = body.cameraSetup;
    if (body.characterOverlays !== undefined) updates.characterOverlays = body.characterOverlays;
    if (body.backgroundCropUrl !== undefined) updates.backgroundCropUrl = body.backgroundCropUrl;
    if (Object.keys(updates).length > 0) {
      await this.shotRepo.update(shotId, updates);
    }
    return { success: true };
  }

  @Patch(':id/episodes/:episodeId/script')
  async updateEpisodeScript(
    @Param('episodeId') episodeId: string,
    @Body() body: { scriptContent?: string; title?: string },
  ) {
    const updates: Record<string, any> = {};
    if (body.scriptContent !== undefined) updates.scriptContent = body.scriptContent;
    if (body.title !== undefined) updates.title = body.title.trim();
    if (Object.keys(updates).length > 0) {
      await this.episodeRepo.update(episodeId, updates);
    }
    return { success: true };
  }

  // ── Location 端点 ──

  @Get(':id/locations')
  async getLocations(@Param('id') id: string) {
    return this.locationRepo.find({ where: { projectId: id }, relations: ['scenes', 'scenes.assets'] });
  }

  @Patch(':id/locations/:locationId')
  async updateLocation(
    @Param('locationId') locationId: string,
    @Body() body: { fixedDescription?: string; canonicalImageUrl?: string; locationType?: string },
  ) {
    const updates: any = {};
    if (body.fixedDescription !== undefined) updates.fixedDescription = body.fixedDescription;
    if (body.canonicalImageUrl !== undefined) updates.canonicalImageUrl = body.canonicalImageUrl;
    if (body.locationType !== undefined) updates.locationType = body.locationType;
    if (Object.keys(updates).length > 0) {
      await this.locationRepo.update(locationId, updates);
    }
    return { success: true };
  }

  // ── Prop sheet crop 端点 ──

  @Post(':id/props/:propId/sheet-crop')
  async updatePropSheetCrop(
    @Param('propId') propId: string,
    @Body() body: { sourceSheetCropUrl: string },
  ) {
    await this.propRepo.update(propId, { sourceSheetCropUrl: body.sourceSheetCropUrl });
    return { success: true };
  }

  @Delete(':id')
  async delete(@Param('id') id: string) {
    this.pipelineService.cancelPipeline(id);
    await this.projectService.delete(id);
    return { success: true };
  }
}
