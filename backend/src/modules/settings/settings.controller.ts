import {
  Controller,
  Get,
  Post,
  Put,
  Delete,
  Body,
  Param,
  UseGuards,
} from '@nestjs/common';
import {
  SettingsService,
  CreateProviderDto,
  UpdateProviderDto,
} from './settings.service';
import { OptionalJwtGuard } from '../auth/jwt-auth.guard';

@UseGuards(OptionalJwtGuard)
@Controller('api/settings')
export class SettingsController {
  constructor(private readonly settingsService: SettingsService) {}

  @Get('model-providers')
  async listProviders() {
    const providers = await this.settingsService.listProviders();
    return providers.map((p) => ({
      ...p,
      apiKey: this.maskKey(p.apiKey),
      apiKeyRaw: undefined,
    }));
  }

  @Get('model-providers/:id')
  async getProvider(@Param('id') id: string) {
    const p = await this.settingsService.getProvider(id);
    return { ...p, apiKey: this.maskKey(p.apiKey) };
  }

  @Post('model-providers')
  async createProvider(@Body() dto: CreateProviderDto) {
    const p = await this.settingsService.createProvider(dto);
    return { ...p, apiKey: this.maskKey(p.apiKey) };
  }

  @Put('model-providers/:id')
  async updateProvider(
    @Param('id') id: string,
    @Body() dto: UpdateProviderDto,
  ) {
    const p = await this.settingsService.updateProvider(id, dto);
    return { ...p, apiKey: this.maskKey(p.apiKey) };
  }

  @Delete('model-providers/:id')
  async deleteProvider(@Param('id') id: string) {
    await this.settingsService.deleteProvider(id);
    return { success: true };
  }

  @Post('model-providers/:id/test')
  async testProvider(@Param('id') id: string) {
    return this.settingsService.testProvider(id);
  }

  @Get('models/active')
  async getActiveModels() {
    return this.settingsService.getAllActiveModels();
  }

  private maskKey(key: string): string {
    if (!key || key.length < 10) return '***';
    return key.slice(0, 8) + '***' + key.slice(-4);
  }
}
