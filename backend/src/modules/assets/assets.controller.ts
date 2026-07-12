import {
  Body,
  BadRequestException,
  Controller,
  Get,
  Param,
  Patch,
  Post,
  Query,
  Req,
  UploadedFile,
  UseGuards,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  AssetCandidateStatus,
  AssetLibraryItemType,
  AssetLibraryScope,
  AssetLibrarySource,
} from '../../entities';
import { OptionalJwtGuard } from '../auth/jwt-auth.guard';
import { AssetsService } from './assets.service';
import type {
  AssetRequester,
  CreateAssetCandidateDto,
  CreateAssetDto,
  ListAssetCandidatesQuery,
  ListAssetsQuery,
  UpdateAssetDto,
} from './assets.service';

const DEV_USER_ID = 'dev-user-00000000';

type AssetRequest = {
  user?: {
    userId?: string;
    id?: string;
    sub?: string;
    email?: string;
  };
};

function getRequester(req: AssetRequest): AssetRequester {
  const userId =
    req.user?.userId || req.user?.id || req.user?.sub || DEV_USER_ID;
  return { userId };
}

function normalizeQuery(
  query: Record<string, string | undefined>,
): ListAssetsQuery {
  return {
    type: query.type as AssetLibraryItemType | undefined,
    source: query.source as AssetLibrarySource | undefined,
    scope: query.scope as AssetLibraryScope | undefined,
    projectId: query.projectId,
    teamProjectId: query.teamProjectId,
    canvasProjectId: query.canvasProjectId,
    keyword: query.keyword,
  };
}

function normalizeCandidateQuery(
  query: Record<string, string | undefined>,
): ListAssetCandidatesQuery {
  return {
    ...normalizeQuery(query),
    status: query.status as AssetCandidateStatus | undefined,
  };
}

function parseTags(value: unknown): string[] {
  if (Array.isArray(value)) return value.map(String).filter(Boolean);
  if (typeof value !== 'string' || !value.trim()) return [];
  try {
    const parsed: unknown = JSON.parse(value);
    if (Array.isArray(parsed)) return parsed.map(String).filter(Boolean);
  } catch {
    return value
      .split(',')
      .map((item) => item.trim())
      .filter(Boolean);
  }
  throw new BadRequestException('tags 格式不正确');
}

@UseGuards(OptionalJwtGuard)
@Controller('api/assets')
export class AssetsController {
  constructor(private readonly assetsService: AssetsService) {}

  @Get()
  async list(@Req() req: AssetRequest, @Query() query: Record<string, string>) {
    return this.assetsService.list(getRequester(req), normalizeQuery(query));
  }

  @Get('archived')
  async listArchived(
    @Req() req: AssetRequest,
    @Query() query: Record<string, string>,
  ) {
    return this.assetsService.listArchived(
      getRequester(req),
      normalizeQuery(query),
    );
  }

  @Get('candidates')
  async listCandidates(
    @Req() req: AssetRequest,
    @Query() query: Record<string, string>,
  ) {
    return this.assetsService.listCandidates(
      getRequester(req),
      normalizeCandidateQuery(query),
    );
  }

  @Get(':id')
  async findOne(@Req() req: AssetRequest, @Param('id') id: string) {
    return this.assetsService.findOne(id, getRequester(req));
  }

  @Post()
  async create(@Req() req: AssetRequest, @Body() body: CreateAssetDto) {
    return this.assetsService.create(getRequester(req), body);
  }

  @Post('candidates')
  async createCandidate(
    @Req() req: AssetRequest,
    @Body() body: CreateAssetCandidateDto,
  ) {
    return this.assetsService.createCandidate(getRequester(req), body);
  }

  @Post('upload')
  @UseInterceptors(
    FileInterceptor('file', { limits: { fileSize: 1024 * 1024 * 1024 } }),
  )
  async upload(
    @Req() req: AssetRequest,
    @UploadedFile() file: Express.Multer.File,
    @Body() body: Record<string, unknown>,
  ) {
    return this.assetsService.upload(getRequester(req), file, {
      name: typeof body.name === 'string' ? body.name : undefined,
      subtype: typeof body.subtype === 'string' ? body.subtype : undefined,
      scope: body.scope as CreateAssetDto['scope'],
      projectId:
        typeof body.projectId === 'string' ? body.projectId : undefined,
      teamProjectId:
        typeof body.teamProjectId === 'string' ? body.teamProjectId : undefined,
      canvasProjectId:
        typeof body.canvasProjectId === 'string'
          ? body.canvasProjectId
          : undefined,
      description:
        typeof body.description === 'string' ? body.description : undefined,
      tags: parseTags(body.tags),
      originalLocation:
        typeof body.originalLocation === 'string'
          ? body.originalLocation
          : undefined,
    });
  }

  @Patch(':id')
  async update(
    @Req() req: AssetRequest,
    @Param('id') id: string,
    @Body() body: UpdateAssetDto,
  ) {
    return this.assetsService.update(id, getRequester(req), body);
  }

  @Patch('candidates/:id/approve')
  async approveCandidate(
    @Req() req: AssetRequest,
    @Param('id') id: string,
    @Body() body: { reviewNote?: string | null },
  ) {
    return this.assetsService.approveCandidate(
      id,
      getRequester(req),
      body.reviewNote,
    );
  }

  @Patch('candidates/:id/reject')
  async rejectCandidate(
    @Req() req: AssetRequest,
    @Param('id') id: string,
    @Body() body: { reviewNote?: string | null },
  ) {
    return this.assetsService.rejectCandidate(
      id,
      getRequester(req),
      body.reviewNote,
    );
  }

  @Patch(':id/archive')
  async archive(@Req() req: AssetRequest, @Param('id') id: string) {
    return this.assetsService.archive(id, getRequester(req));
  }

  @Patch(':id/restore')
  async restore(@Req() req: AssetRequest, @Param('id') id: string) {
    return this.assetsService.restore(id, getRequester(req));
  }
}
