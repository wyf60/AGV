import {
  Controller,
  Get,
  Put,
  Param,
  NotFoundException,
  UseGuards,
} from '@nestjs/common';
import { LlmService } from './llm.service';
import { OptionalJwtGuard } from '../auth/jwt-auth.guard';

@UseGuards(OptionalJwtGuard)
@Controller('api/models')
export class ModelController {
  constructor(private readonly llm: LlmService) {}

  @Get()
  getModels() {
    return {
      models: this.llm.getAvailableModels(),
      active: this.llm.getActiveModel(),
    };
  }

  @Get('active')
  getActiveModel() {
    return this.llm.getActiveModel();
  }

  @Put(':modelId/activate')
  activateModel(@Param('modelId') modelId: string) {
    try {
      return this.llm.setActiveModel(modelId);
    } catch (err) {
      throw new NotFoundException(err.message);
    }
  }
}
