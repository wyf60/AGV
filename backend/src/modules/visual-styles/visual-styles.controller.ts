import {
  Controller,
  Get,
  Post,
  Delete,
  Body,
  Param,
  UseGuards,
  Req,
} from '@nestjs/common';
import { VisualStylesService } from './visual-styles.service';
import { OptionalJwtGuard } from '../auth/jwt-auth.guard';

const DEV_USER_ID = 'dev-user-00000000';

function getUserId(req: any): string {
  return req.user?.userId || DEV_USER_ID;
}

@UseGuards(OptionalJwtGuard)
@Controller('api/visual-styles')
export class VisualStylesController {
  constructor(private readonly service: VisualStylesService) {}

  @Post('analyze')
  async analyze(@Body() body: { imageUrls: string[]; mode?: 'semantic' | 'img2prompt' | 'gemini-reverse' | 'gemini-direct' | 'mj-describe' }) {
    const mode = body.mode || 'semantic';
    if (mode === 'mj-describe') {
      return this.service.analyzeImagesMJDescribe(body.imageUrls);
    }
    if (mode === 'gemini-reverse') {
      return this.service.analyzeImagesGeminiReverse(body.imageUrls);
    }
    if (mode === 'gemini-direct') {
      return this.service.analyzeImagesGeminiDirect(body.imageUrls);
    }
    if (mode === 'img2prompt') {
      return this.service.analyzeImagesImg2Prompt(body.imageUrls);
    }
    return this.service.analyzeImages(body.imageUrls);
  }

  @Get()
  async findAll(@Req() req: any) {
    return this.service.findAllByUser(getUserId(req));
  }

  @Post()
  async create(
    @Req() req: any,
    @Body() body: {
      name: string;
      description?: string;
      thumbnailUrl?: string;
      referenceImageUrls: string[];
      styleGuide?: Record<string, any>;
    },
  ) {
    return this.service.create(getUserId(req), body);
  }

  @Post(':id/generate-anchor')
  async generateAnchor(@Param('id') id: string, @Req() req: any) {
    return this.service.generateAnchorImage(id, getUserId(req));
  }

  @Post(':id/anchor')
  async updateAnchor(
    @Param('id') id: string,
    @Req() req: any,
    @Body() body: { anchorImageUrl: string },
  ) {
    const preset = await this.service.updateAnchorImage(id, getUserId(req), body.anchorImageUrl);
    return { success: true, anchorImageUrl: preset.anchorImageUrl };
  }

  @Delete(':id')
  async delete(@Param('id') id: string, @Req() req: any) {
    const deleted = await this.service.delete(id, getUserId(req));
    return { success: deleted };
  }
}
