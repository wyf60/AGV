import {
  BadRequestException,
  Injectable,
  NotFoundException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { Repository } from 'typeorm';
import {
  AssetCandidate,
  AssetCandidateStatus,
  AssetLibraryItem,
  AssetLibraryItemType,
  AssetLibraryScope,
  AssetLibrarySource,
  AssetLibraryStatus,
} from '../../entities';
import { FileService } from '../file/file.service';

export interface AssetRequester {
  userId: string;
}

export interface ListAssetsQuery {
  type?: AssetLibraryItemType;
  source?: AssetLibrarySource;
  scope?: AssetLibraryScope;
  projectId?: string;
  teamProjectId?: string;
  canvasProjectId?: string;
  keyword?: string;
}

export interface CreateAssetDto {
  name: string;
  type: AssetLibraryItemType;
  subtype?: string | null;
  url?: string | null;
  content?: string | null;
  thumbnailUrl?: string | null;
  source?: AssetLibrarySource;
  scope?: AssetLibraryScope;
  projectId?: string | null;
  teamProjectId?: string | null;
  canvasProjectId?: string | null;
  sourceEntityType?: string | null;
  sourceEntityId?: string | null;
  tags?: string[];
  description?: string | null;
  metadata?: Record<string, unknown> | null;
  originalLocation?: string | null;
}

export interface UpdateAssetDto {
  name?: string;
  subtype?: string | null;
  thumbnailUrl?: string | null;
  tags?: string[];
  description?: string | null;
  metadata?: Record<string, unknown> | null;
}

export interface ListAssetCandidatesQuery extends ListAssetsQuery {
  status?: AssetCandidateStatus;
}

export interface CreateAssetCandidateDto extends CreateAssetDto {
  prompt?: string | null;
  model?: string | null;
  generationParams?: Record<string, unknown> | null;
}

const ASSET_UPLOAD_RULES: Array<{
  label: string;
  type: AssetLibraryItemType;
  extensions: string[];
  mimePrefixes: string[];
  maxBytes: number;
}> = [
  {
    label: '图片',
    type: AssetLibraryItemType.IMAGE,
    extensions: ['jpg', 'jpeg', 'png', 'webp', 'gif'],
    mimePrefixes: ['image/'],
    maxBytes: 50 * 1024 * 1024,
  },
  {
    label: '视频',
    type: AssetLibraryItemType.VIDEO,
    extensions: ['mp4', 'webm', 'mov'],
    mimePrefixes: ['video/'],
    maxBytes: 1024 * 1024 * 1024,
  },
  {
    label: '音频',
    type: AssetLibraryItemType.AUDIO,
    extensions: ['mp3', 'wav', 'm4a', 'aac'],
    mimePrefixes: ['audio/'],
    maxBytes: 200 * 1024 * 1024,
  },
  {
    label: '文档/剧本',
    type: AssetLibraryItemType.DOCUMENT,
    extensions: ['pdf', 'doc', 'docx', 'txt', 'md'],
    mimePrefixes: [
      'application/pdf',
      'application/msword',
      'application/vnd.openxmlformats-officedocument.wordprocessingml.document',
      'text/plain',
      'text/markdown',
    ],
    maxBytes: 100 * 1024 * 1024,
  },
];

function getFileExtension(name = '') {
  const clean = name.split('?')[0] || '';
  const ext = clean.includes('.') ? clean.split('.').pop()?.toLowerCase() : '';
  return ext || '';
}

function formatBytes(bytes: number) {
  if (bytes >= 1024 * 1024 * 1024) return `${bytes / 1024 / 1024 / 1024}GB`;
  return `${bytes / 1024 / 1024}MB`;
}

@Injectable()
export class AssetsService {
  constructor(
    @InjectRepository(AssetLibraryItem)
    private readonly assetRepo: Repository<AssetLibraryItem>,
    @InjectRepository(AssetCandidate)
    private readonly candidateRepo: Repository<AssetCandidate>,
    private readonly fileService: FileService,
  ) {}

  async list(
    requester: AssetRequester,
    query: ListAssetsQuery,
  ): Promise<AssetLibraryItem[]> {
    const qb = this.assetRepo
      .createQueryBuilder('asset')
      .where('asset.status = :status', { status: AssetLibraryStatus.ACTIVE })
      .andWhere('asset.ownerUserId = :userId', { userId: requester.userId })
      .orderBy('asset.updatedAt', 'DESC');

    this.applyFilters(qb, query);
    return qb.getMany();
  }

  async listArchived(
    requester: AssetRequester,
    query: ListAssetsQuery,
  ): Promise<AssetLibraryItem[]> {
    const qb = this.assetRepo
      .createQueryBuilder('asset')
      .where('asset.status = :status', { status: AssetLibraryStatus.ARCHIVED })
      .andWhere('asset.ownerUserId = :userId', { userId: requester.userId })
      .orderBy('asset.archivedAt', 'DESC');

    this.applyFilters(qb, query);
    return qb.getMany();
  }

  async findOne(
    id: string,
    requester: AssetRequester,
  ): Promise<AssetLibraryItem> {
    const asset = await this.assetRepo.findOne({
      where: { id, ownerUserId: requester.userId },
    });
    if (!asset) throw new NotFoundException('资产不存在');
    return asset;
  }

  async create(
    requester: AssetRequester,
    data: CreateAssetDto,
  ): Promise<AssetLibraryItem> {
    const asset = this.assetRepo.create({
      name: data.name.trim(),
      type: data.type,
      subtype: data.subtype || null,
      url: data.url || null,
      content: data.content || null,
      thumbnailUrl: data.thumbnailUrl || data.url || null,
      source: data.source || AssetLibrarySource.UPLOAD,
      scope: data.scope || AssetLibraryScope.PERSONAL,
      status: AssetLibraryStatus.ACTIVE,
      ownerUserId: requester.userId,
      projectId: data.projectId || null,
      teamProjectId: data.teamProjectId || null,
      canvasProjectId: data.canvasProjectId || null,
      sourceEntityType: data.sourceEntityType || null,
      sourceEntityId: data.sourceEntityId || null,
      tags: data.tags || [],
      description: data.description || null,
      metadata: data.metadata || null,
      originalLocation: data.originalLocation || null,
    });
    return this.assetRepo.save(asset);
  }

  async upload(
    requester: AssetRequester,
    file: Express.Multer.File,
    data: Partial<CreateAssetDto>,
  ): Promise<AssetLibraryItem> {
    if (!file) throw new BadRequestException('请选择文件');
    const rule = this.getUploadRule(file);
    if (!rule) {
      throw new BadRequestException(
        '不支持的资产格式。图片支持 jpg/png/webp/gif，视频支持 mp4/webm/mov，音频支持 mp3/wav/m4a/aac，文档支持 pdf/doc/docx/txt/md',
      );
    }
    if (file.size > rule.maxBytes) {
      throw new BadRequestException(
        `${file.originalname} 超过${rule.label}限制（${formatBytes(rule.maxBytes)}）`,
      );
    }

    const key = await this.fileService.upload(
      file.buffer,
      file.originalname,
      `assets/${requester.userId}`,
      file.mimetype,
    );
    const url = this.fileService.getPublicUrl(key);
    const type = rule.type;

    return this.create(requester, {
      name: data.name || file.originalname,
      type,
      subtype: data.subtype || file.mimetype || null,
      url,
      thumbnailUrl: type === AssetLibraryItemType.IMAGE ? url : null,
      source: AssetLibrarySource.UPLOAD,
      scope: data.scope || AssetLibraryScope.PERSONAL,
      projectId: data.projectId || null,
      teamProjectId: data.teamProjectId || null,
      canvasProjectId: data.canvasProjectId || null,
      tags: data.tags || [],
      description: data.description || null,
      metadata: {
        ...(data.metadata || {}),
        key,
        originalName: file.originalname,
        mimetype: file.mimetype,
        size: file.size,
      },
      originalLocation: data.originalLocation || '资产库上传',
    });
  }

  async update(
    id: string,
    requester: AssetRequester,
    data: UpdateAssetDto,
  ): Promise<AssetLibraryItem> {
    const asset = await this.findOne(id, requester);
    if (data.name !== undefined) asset.name = data.name.trim();
    if (data.subtype !== undefined) asset.subtype = data.subtype;
    if (data.thumbnailUrl !== undefined) asset.thumbnailUrl = data.thumbnailUrl;
    if (data.tags !== undefined) asset.tags = data.tags;
    if (data.description !== undefined) asset.description = data.description;
    if (data.metadata !== undefined) asset.metadata = data.metadata;
    return this.assetRepo.save(asset);
  }

  async archive(
    id: string,
    requester: AssetRequester,
  ): Promise<AssetLibraryItem> {
    const asset = await this.findOne(id, requester);
    asset.status = AssetLibraryStatus.ARCHIVED;
    asset.archivedAt = new Date();
    asset.archivedByUserId = requester.userId;
    return this.assetRepo.save(asset);
  }

  async restore(
    id: string,
    requester: AssetRequester,
  ): Promise<AssetLibraryItem> {
    const asset = await this.findOne(id, requester);
    asset.status = AssetLibraryStatus.ACTIVE;
    asset.archivedAt = null;
    asset.archivedByUserId = null;
    return this.assetRepo.save(asset);
  }

  async listCandidates(
    requester: AssetRequester,
    query: ListAssetCandidatesQuery,
  ): Promise<AssetCandidate[]> {
    const qb = this.candidateRepo
      .createQueryBuilder('candidate')
      .where('candidate.ownerUserId = :userId', { userId: requester.userId })
      .orderBy('candidate.updatedAt', 'DESC');

    if (query.status) {
      qb.andWhere('candidate.status = :status', { status: query.status });
    }
    this.applyCandidateFilters(qb, query);
    return qb.getMany();
  }

  async createCandidate(
    requester: AssetRequester,
    data: CreateAssetCandidateDto,
  ): Promise<AssetCandidate> {
    if (data.sourceEntityType && data.sourceEntityId && data.url) {
      const existingPending = await this.candidateRepo.findOne({
        where: {
          ownerUserId: requester.userId,
          sourceEntityType: data.sourceEntityType,
          sourceEntityId: data.sourceEntityId,
          url: data.url,
          status: AssetCandidateStatus.PENDING,
        },
      });
      if (existingPending) return existingPending;
    }

    const candidate = this.candidateRepo.create({
      name: data.name.trim(),
      type: data.type,
      subtype: data.subtype || null,
      url: data.url || null,
      content: data.content || null,
      thumbnailUrl: data.thumbnailUrl || data.url || null,
      source: data.source || AssetLibrarySource.GENERATED,
      scope: data.scope || AssetLibraryScope.PROJECT,
      status: AssetCandidateStatus.PENDING,
      ownerUserId: requester.userId,
      projectId: data.projectId || null,
      teamProjectId: data.teamProjectId || null,
      canvasProjectId: data.canvasProjectId || null,
      sourceEntityType: data.sourceEntityType || null,
      sourceEntityId: data.sourceEntityId || null,
      prompt: data.prompt || null,
      model: data.model || null,
      generationParams: data.generationParams || null,
      tags: data.tags || [],
      description: data.description || null,
      metadata: data.metadata || null,
    });
    return this.candidateRepo.save(candidate);
  }

  async approveCandidate(
    id: string,
    requester: AssetRequester,
    reviewNote?: string | null,
  ): Promise<{ candidate: AssetCandidate; asset: AssetLibraryItem }> {
    const candidate = await this.findCandidate(id, requester);
    if (candidate.status !== AssetCandidateStatus.PENDING) {
      throw new BadRequestException('候选资产已经处理过');
    }

    const asset = await this.create(requester, {
      name: candidate.name,
      type: candidate.type,
      subtype: candidate.subtype,
      url: candidate.url,
      content: candidate.content,
      thumbnailUrl: candidate.thumbnailUrl,
      source: AssetLibrarySource.APPROVED_CANDIDATE,
      scope: candidate.scope,
      projectId: candidate.projectId,
      teamProjectId: candidate.teamProjectId,
      canvasProjectId: candidate.canvasProjectId,
      sourceEntityType: candidate.sourceEntityType,
      sourceEntityId: candidate.sourceEntityId,
      tags: candidate.tags,
      description: candidate.description,
      metadata: {
        ...(candidate.metadata || {}),
        candidateId: candidate.id,
        prompt: candidate.prompt,
        model: candidate.model,
        generationParams: candidate.generationParams,
      },
      originalLocation: '人工审核通过',
    });

    candidate.status = AssetCandidateStatus.APPROVED;
    candidate.approvedAssetId = asset.id;
    candidate.reviewedAt = new Date();
    candidate.reviewedByUserId = requester.userId;
    candidate.reviewNote = reviewNote || null;
    await this.candidateRepo.save(candidate);

    return { candidate, asset };
  }

  async rejectCandidate(
    id: string,
    requester: AssetRequester,
    reviewNote?: string | null,
  ): Promise<AssetCandidate> {
    const candidate = await this.findCandidate(id, requester);
    if (candidate.status !== AssetCandidateStatus.PENDING) {
      throw new BadRequestException('候选资产已经处理过');
    }

    candidate.status = AssetCandidateStatus.REJECTED;
    candidate.reviewedAt = new Date();
    candidate.reviewedByUserId = requester.userId;
    candidate.reviewNote = reviewNote || null;
    return this.candidateRepo.save(candidate);
  }

  private async findCandidate(
    id: string,
    requester: AssetRequester,
  ): Promise<AssetCandidate> {
    const candidate = await this.candidateRepo.findOne({
      where: { id, ownerUserId: requester.userId },
    });
    if (!candidate) throw new NotFoundException('候选资产不存在');
    return candidate;
  }

  private applyFilters(
    qb: ReturnType<Repository<AssetLibraryItem>['createQueryBuilder']>,
    query: ListAssetsQuery,
  ) {
    if (query.type) {
      qb.andWhere('asset.type = :type', { type: query.type });
    }
    if (query.source) {
      qb.andWhere('asset.source = :source', { source: query.source });
    }
    if (query.scope) {
      qb.andWhere('asset.scope = :scope', { scope: query.scope });
    }
    if (query.projectId) {
      qb.andWhere('asset.projectId = :projectId', {
        projectId: query.projectId,
      });
    }
    if (query.teamProjectId) {
      qb.andWhere('asset.teamProjectId = :teamProjectId', {
        teamProjectId: query.teamProjectId,
      });
    }
    if (query.canvasProjectId) {
      qb.andWhere('asset.canvasProjectId = :canvasProjectId', {
        canvasProjectId: query.canvasProjectId,
      });
    }
    if (query.keyword?.trim()) {
      qb.andWhere(
        '(asset.name ILIKE :keyword OR asset.description ILIKE :keyword OR asset.originalLocation ILIKE :keyword)',
        { keyword: `%${query.keyword.trim()}%` },
      );
    }
  }

  private applyCandidateFilters(
    qb: ReturnType<Repository<AssetCandidate>['createQueryBuilder']>,
    query: ListAssetCandidatesQuery,
  ) {
    if (query.type) {
      qb.andWhere('candidate.type = :type', { type: query.type });
    }
    if (query.source) {
      qb.andWhere('candidate.source = :source', { source: query.source });
    }
    if (query.scope) {
      qb.andWhere('candidate.scope = :scope', { scope: query.scope });
    }
    if (query.projectId) {
      qb.andWhere('candidate.projectId = :projectId', {
        projectId: query.projectId,
      });
    }
    if (query.teamProjectId) {
      qb.andWhere('candidate.teamProjectId = :teamProjectId', {
        teamProjectId: query.teamProjectId,
      });
    }
    if (query.canvasProjectId) {
      qb.andWhere('candidate.canvasProjectId = :canvasProjectId', {
        canvasProjectId: query.canvasProjectId,
      });
    }
    if (query.keyword?.trim()) {
      qb.andWhere(
        '(candidate.name ILIKE :keyword OR candidate.description ILIKE :keyword)',
        { keyword: `%${query.keyword.trim()}%` },
      );
    }
  }

  private inferType(mimetype = ''): AssetLibraryItemType {
    if (mimetype.startsWith('image/')) return AssetLibraryItemType.IMAGE;
    if (mimetype.startsWith('video/')) return AssetLibraryItemType.VIDEO;
    if (mimetype.startsWith('audio/')) return AssetLibraryItemType.AUDIO;
    return AssetLibraryItemType.DOCUMENT;
  }

  private getUploadRule(file: Express.Multer.File) {
    const extension = getFileExtension(file.originalname);
    return ASSET_UPLOAD_RULES.find((rule) => {
      const extMatch = rule.extensions.includes(extension);
      const mimeMatch = rule.mimePrefixes.some((prefix) =>
        prefix.endsWith('/')
          ? file.mimetype.startsWith(prefix)
          : file.mimetype === prefix,
      );
      return extMatch || mimeMatch;
    });
  }
}
