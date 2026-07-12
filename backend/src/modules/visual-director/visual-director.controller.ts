import {
  Controller,
  Get,
  Post,
  Delete,
  Param,
  Body,
  Query,
  HttpException,
  HttpStatus,
  UseGuards,
} from '@nestjs/common';
import { VisualDirectorService } from './visual-director.service';
import { ArtDeliverableType, DELIVERABLE_SPECS } from './visual-director.types';
import { OptionalJwtGuard } from '../auth/jwt-auth.guard';

@UseGuards(OptionalJwtGuard)
@Controller('api/visual-director')
export class VisualDirectorController {
  constructor(private readonly service: VisualDirectorService) {}

  @Get(':projectId/style-guide')
  async getStyleGuide(
    @Param('projectId') projectId: string,
    @Query('refresh') refresh?: string,
  ) {
    return this.service.synthesizeStyleGuide(projectId, refresh === 'true');
  }

  @Get(':projectId/analyze')
  async analyze(
    @Param('projectId') projectId: string,
    @Query('refresh') refresh?: string,
  ) {
    return this.service.analyzeAndSuggest(projectId, refresh === 'true');
  }

  @Get(':projectId/deliverables')
  async listDeliverables(
    @Param('projectId') projectId: string,
    @Query('category') category?: string,
  ) {
    return this.service.listDeliverables(projectId, category);
  }

  @Get('specs')
  getSpecs() {
    return DELIVERABLE_SPECS;
  }

  @Post(':projectId/deliverable-prompt')
  async getDeliverablePrompt(
    @Param('projectId') projectId: string,
    @Body() body: { type: ArtDeliverableType; params: Record<string, any> },
  ) {
    const styleGuide = await this.service.synthesizeStyleGuide(projectId);
    const prompt = this.service.buildDeliverablePrompt(
      body.type,
      body.params,
      styleGuide,
    );
    return { prompt, spec: body.type };
  }

  @Post(':projectId/generate')
  async generate(
    @Param('projectId') projectId: string,
    @Body() body: { type: ArtDeliverableType; params?: Record<string, any> },
  ) {
    try {
      const deliverable = await this.service.generateDeliverable(
        projectId,
        body.type,
        body.params || {},
      );
      return deliverable;
    } catch (err: any) {
      throw new HttpException(
        err.message || '生成失败',
        HttpStatus.BAD_REQUEST,
      );
    }
  }

  @Post('revise/:deliverableId')
  async revise(
    @Param('deliverableId') deliverableId: string,
    @Body() body: { revisionNotes: string },
  ) {
    try {
      return await this.service.reviseDeliverable(
        deliverableId,
        body.revisionNotes,
      );
    } catch (err: any) {
      throw new HttpException(
        err.message || '修订失败',
        HttpStatus.BAD_REQUEST,
      );
    }
  }

  @Post('cancel/:deliverableId')
  async cancel(@Param('deliverableId') deliverableId: string) {
    await this.service.cancelDeliverable(deliverableId);
    return { success: true };
  }

  @Post('regenerate/:deliverableId')
  async regenerate(@Param('deliverableId') deliverableId: string) {
    try {
      return await this.service.regenerateDeliverable(deliverableId);
    } catch (err: any) {
      throw new HttpException(
        err.message || '重新生成失败',
        HttpStatus.BAD_REQUEST,
      );
    }
  }

  @Delete('deliverable/:deliverableId')
  async deleteDeliverable(@Param('deliverableId') deliverableId: string) {
    await this.service.deleteDeliverable(deliverableId);
    return { success: true };
  }

  @Get(':projectId/qc')
  async qualityCheck(@Param('projectId') projectId: string) {
    return this.service.runQualityCheck(projectId);
  }
}
