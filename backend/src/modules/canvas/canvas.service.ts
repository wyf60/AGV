import {
  Injectable,
  NotFoundException,
  ConflictException,
} from '@nestjs/common';
import { InjectRepository } from '@nestjs/typeorm';
import { FindOptionsWhere, IsNull, Repository } from 'typeorm';
import { CanvasProject } from '../../entities/canvas-project.entity';
import {
  CanvasFolder,
  CanvasFolderPermissions,
  CanvasFolderScope,
  CanvasFolderStatus,
  CanvasFolderVisibility,
} from '../../entities/canvas-folder.entity';

type FolderInput = {
  name: string;
  scope?: CanvasFolderScope;
  parentId?: string | null;
  description?: string | null;
  coverUrl?: string | null;
  colorTag?: string | null;
  visibility?: CanvasFolderVisibility;
  permissions?: Partial<CanvasFolderPermissions> | null;
};

type FolderUpdateInput = Partial<FolderInput>;

const DEFAULT_FOLDER_PERMISSIONS: CanvasFolderPermissions = {
  canCreateCanvas: 'team',
  canUploadAssets: 'team',
  canEditFolder: 'owner_admin',
  canArchiveFolder: 'owner_admin',
};

@Injectable()
export class CanvasService {
  constructor(
    @InjectRepository(CanvasProject)
    private readonly canvasRepo: Repository<CanvasProject>,
    @InjectRepository(CanvasFolder)
    private readonly folderRepo: Repository<CanvasFolder>,
  ) {}

  // ── Folders ──

  async listFolders(
    userId: string,
    scope: CanvasFolderScope = CanvasFolderScope.PERSONAL,
  ): Promise<CanvasFolder[]> {
    const where: FindOptionsWhere<CanvasFolder> = {
      scope,
      status: CanvasFolderStatus.ACTIVE,
    };
    if (scope === CanvasFolderScope.PERSONAL) {
      where.userId = userId;
    }
    return this.folderRepo.find({
      where,
      order: { createdAt: 'DESC' },
    });
  }

  async createFolder(
    userId: string,
    data: string | FolderInput,
  ): Promise<CanvasFolder> {
    const input = typeof data === 'string' ? { name: data } : data;
    const name = input.name?.trim();
    if (!name) throw new NotFoundException('Folder name is required');
    const scope = this.normalizeScope(input.scope);
    const parentId = input.parentId || null;
    if (parentId) {
      await this.ensureFolderAccess(parentId, userId, scope);
    }
    const folder = this.folderRepo.create({
      userId,
      name,
      description: input.description?.trim() || null,
      coverUrl: input.coverUrl || null,
      colorTag: this.normalizeColorTag(input.colorTag),
      scope,
      parentId,
      visibility: this.normalizeVisibility(input.visibility),
      permissions: this.normalizePermissions(input.permissions),
      status: CanvasFolderStatus.ACTIVE,
      archivedAt: null,
      archivedByUserId: null,
    });
    return this.folderRepo.save(folder);
  }

  async renameFolder(
    id: string,
    userId: string,
    data: string | FolderUpdateInput,
  ): Promise<CanvasFolder> {
    const folder = await this.getManagedFolder(id, userId);
    const input = typeof data === 'string' ? { name: data } : data;
    if (input.name !== undefined) {
      const name = input.name.trim();
      if (!name) throw new NotFoundException('Folder name is required');
      folder.name = name;
    }
    if (input.description !== undefined) {
      folder.description = input.description?.trim() || null;
    }
    if (input.coverUrl !== undefined) {
      folder.coverUrl = input.coverUrl || null;
    }
    if (input.colorTag !== undefined) {
      folder.colorTag = this.normalizeColorTag(input.colorTag);
    }
    if (input.parentId !== undefined) {
      const parentId = input.parentId || null;
      if (parentId === folder.id) throw new ConflictException('Folder cannot contain itself');
      if (parentId) {
        await this.ensureFolderAccess(parentId, userId, folder.scope);
        await this.ensureFolderIsNotDescendant(parentId, folder.id);
      }
      folder.parentId = parentId;
    }
    if (input.visibility !== undefined) {
      folder.visibility = this.normalizeVisibility(input.visibility);
    }
    if (input.permissions !== undefined) {
      folder.permissions = this.normalizePermissions(input.permissions);
    }
    return this.folderRepo.save(folder);
  }

  async deleteFolder(id: string, userId: string): Promise<void> {
    const folder = await this.getManagedFolder(id, userId);
    await this.canvasRepo.update(
      { folderId: id, scope: folder.scope },
      { folderId: folder.parentId },
    );
    await this.folderRepo.update(
      { parentId: id, scope: folder.scope },
      { parentId: folder.parentId },
    );
    await this.folderRepo.remove(folder);
  }

  // ── Canvas Projects ──

  async listProjects(
    userId: string,
    folderId?: string | null,
    scope: CanvasFolderScope = CanvasFolderScope.PERSONAL,
  ): Promise<CanvasProject[]> {
    const where: FindOptionsWhere<CanvasProject> = {
      scope,
    };
    if (scope === CanvasFolderScope.PERSONAL) where.userId = userId;
    if (folderId !== undefined) {
      where.folderId = folderId || IsNull();
    }
    return this.canvasRepo.find({
      where,
      order: { updatedAt: 'DESC' },
      select: [
        'id',
        'name',
        'projectId',
        'scope',
        'folderId',
        'nodes',
        'edges',
        'viewport',
        'version',
        'createdAt',
        'updatedAt',
      ],
    });
  }

  async getProject(id: string, userId: string): Promise<CanvasProject> {
    return this.getAccessibleProject(id, userId);
  }

  async createProject(
    userId: string,
    data: {
      name: string;
      projectId?: string;
      scope?: CanvasFolderScope;
      folderId?: string;
    },
  ): Promise<CanvasProject> {
    let scope = this.normalizeScope(data.scope);
    if (data.folderId) {
      const folder = await this.ensureFolderAccess(data.folderId, userId, scope);
      scope = folder.scope;
    }
    const project = this.canvasRepo.create({
      userId,
      name: data.name,
      projectId: data.projectId || null,
      scope,
      folderId: data.folderId || null,
      nodes: [],
      edges: [],
      viewport: { x: 0, y: 0, zoom: 1 },
      version: 1,
    });
    return this.canvasRepo.save(project);
  }

  async saveCanvas(
    id: string,
    userId: string,
    data: {
      nodes: any[];
      edges: any[];
      viewport: { x: number; y: number; zoom: number };
      version: number;
    },
  ): Promise<CanvasProject> {
    const project = await this.getAccessibleProject(id, userId);
    if (!project) throw new NotFoundException('Canvas project not found');

    if (project.version !== data.version) {
      throw new ConflictException(
        `Version conflict: expected ${data.version}, current ${project.version}. Please refresh.`,
      );
    }

    project.nodes = data.nodes;
    project.edges = data.edges;
    project.viewport = data.viewport;
    project.version = project.version + 1;

    return this.canvasRepo.save(project);
  }

  async renameProject(
    id: string,
    userId: string,
    name: string,
  ): Promise<CanvasProject> {
    const project = await this.getAccessibleProject(id, userId);
    project.name = name;
    return this.canvasRepo.save(project);
  }

  async moveProject(
    id: string,
    userId: string,
    folderId: string | null,
  ): Promise<void> {
    const project = await this.getAccessibleProject(id, userId);
    if (folderId) {
      const folder = await this.ensureFolderAccess(folderId, userId, project.scope);
      project.scope = folder.scope;
    }
    project.folderId = folderId;
    await this.canvasRepo.save(project);
  }

  async deleteProject(id: string, userId: string): Promise<void> {
    const project = await this.getAccessibleProject(id, userId);
    await this.canvasRepo.remove(project);
  }

  private normalizeScope(scope?: CanvasFolderScope): CanvasFolderScope {
    if (scope && Object.values(CanvasFolderScope).includes(scope)) return scope;
    return CanvasFolderScope.PERSONAL;
  }

  private normalizeVisibility(
    visibility?: CanvasFolderVisibility,
  ): CanvasFolderVisibility {
    if (visibility && Object.values(CanvasFolderVisibility).includes(visibility)) {
      return visibility;
    }
    return CanvasFolderVisibility.TEAM;
  }

  private normalizePermissions(
    permissions?: Partial<CanvasFolderPermissions> | null,
  ): CanvasFolderPermissions {
    if (!permissions) return DEFAULT_FOLDER_PERMISSIONS;
    return {
      canCreateCanvas:
        permissions.canCreateCanvas === 'owner_admin' ? 'owner_admin' : 'team',
      canUploadAssets:
        permissions.canUploadAssets === 'owner_admin' ? 'owner_admin' : 'team',
      canEditFolder: 'owner_admin',
      canArchiveFolder: 'owner_admin',
    };
  }

  private normalizeColorTag(colorTag?: string | null): string | null {
    if (!colorTag) return null;
    const normalized = colorTag.trim().toLowerCase();
    const allowedTags = new Set([
      'red',
      'orange',
      'yellow',
      'green',
      'blue',
      'purple',
      'cyan',
      'gray',
    ]);
    return allowedTags.has(normalized) ? normalized : null;
  }

  private async ensureFolderAccess(
    id: string,
    userId: string,
    scope?: CanvasFolderScope,
  ): Promise<CanvasFolder> {
    const folder = await this.folderRepo.findOne({ where: { id } });
    if (!folder || folder.status !== CanvasFolderStatus.ACTIVE) {
      throw new NotFoundException('Folder not found');
    }
    if (scope && folder.scope !== scope) {
      throw new ConflictException('Folder scope mismatch');
    }
    if (folder.scope === CanvasFolderScope.PERSONAL && folder.userId !== userId) {
      throw new NotFoundException('Folder not found');
    }
    return folder;
  }

  private async getManagedFolder(
    id: string,
    userId: string,
  ): Promise<CanvasFolder> {
    const folder = await this.ensureFolderAccess(id, userId);
    if (folder.scope === CanvasFolderScope.TEAM && folder.userId !== userId) {
      throw new ConflictException('Only creator can manage this team folder');
    }
    return folder;
  }

  private async ensureFolderIsNotDescendant(
    candidateParentId: string,
    folderId: string,
  ): Promise<void> {
    let currentId: string | null = candidateParentId;
    const visited = new Set<string>();
    while (currentId) {
      if (currentId === folderId) {
        throw new ConflictException('Folder cannot move into its child folder');
      }
      if (visited.has(currentId)) return;
      visited.add(currentId);
      const current = await this.folderRepo.findOne({
        where: { id: currentId },
        select: ['id', 'parentId'],
      });
      currentId = current?.parentId || null;
    }
  }

  private async getAccessibleProject(
    id: string,
    userId: string,
  ): Promise<CanvasProject> {
    const project = await this.canvasRepo.findOne({ where: { id } });
    if (!project) throw new NotFoundException('Canvas project not found');
    if (project.scope === CanvasFolderScope.PERSONAL && project.userId !== userId) {
      throw new NotFoundException('Canvas project not found');
    }
    return project;
  }
}
