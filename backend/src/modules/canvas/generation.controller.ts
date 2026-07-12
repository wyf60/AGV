import { Controller, Post, Get, Body, Param, Query, UseGuards } from '@nestjs/common';
import { GenerationService, type GenerateRequest } from './generation.service';
import { OptionalJwtGuard } from '../auth/jwt-auth.guard';

@Controller('api/canvas')
@UseGuards(OptionalJwtGuard)
export class GenerationController {
  constructor(private readonly generationService: GenerationService) {}

  @Post('generate')
  async generate(@Body() body: GenerateRequest) {
    return this.generationService.generate(body);
  }

  @Post('poll-task')
  async pollTask(@Body('taskId') taskId: string) {
    return this.generationService.pollTask(taskId);
  }

  @Post('image/reverse-prompt')
  async reversePrompt(
    @Body('imageUrl') imageUrl: string,
    @Body('method') method?: 'gemini' | 'mj',
  ) {
    return this.generationService.reversePrompt(imageUrl, method || 'gemini');
  }

  @Post('image/upscale')
  async upscale(
    @Body('parentTaskId') parentTaskId: string,
    @Body('gridIndex') gridIndex: number,
  ) {
    return this.generationService.upscaleImage(parentTaskId, gridIndex);
  }

  @Post('image/blend')
  async blend(
    @Body('imageUrls') imageUrls: string[],
    @Body('aspectRatio') aspectRatio?: string,
  ) {
    return this.generationService.blendImages(imageUrls, aspectRatio);
  }

  @Post('image/remove-bg')
  async removeBg(
    @Body('imageUrl') imageUrl: string,
    @Body('provider') provider?: 'conan' | 'volcengine',
    @Body('scene') scene?: 'general' | 'human' | 'product',
  ) {
    return this.generationService.removeBackground(imageUrl, provider || 'conan', scene);
  }

  @Post('image/cutout')
  async cutout(
    @Body('imageUrl') imageUrl: string,
    @Body('clicks') clicks: [number, number, number][],
  ) {
    return this.generationService.cutoutByClicks(imageUrl, clicks);
  }

  @Post('image/cutout-preview')
  async cutoutPreview(
    @Body('imageUrl') imageUrl: string,
    @Body('clicks') clicks: [number, number, number][],
  ) {
    return this.generationService.cutoutPreview(imageUrl, clicks);
  }

  @Post('image/erase')
  async erase(
    @Body('imageUrl') imageUrl: string,
    @Body('mask') mask: string,
  ) {
    return this.generationService.eraseObject(imageUrl, mask);
  }

  @Post('image/super-res')
  async superRes(
    @Body('imageUrl') imageUrl: string,
    @Body('scale') scale?: number,
  ) {
    return this.generationService.superResolve(imageUrl, scale || 2);
  }

  @Post('video-edit')
  async submitVideoEdit(
    @Body('operation') operation: string,
    @Body('params') params: Record<string, any>,
  ) {
    return this.generationService.submitVideoEdit(operation, params || {});
  }

  @Get('video-edit/task')
  async pollVideoEdit(@Query('taskId') taskId: string) {
    return this.generationService.pollVideoEdit(taskId);
  }

  @Get('projects/:id/history')
  async getHistory(@Param('id') id: string) {
    return this.generationService.getHistory(id);
  }
}
