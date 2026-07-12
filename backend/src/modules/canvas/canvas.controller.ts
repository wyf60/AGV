import {
  Controller,
  Get,
  Post,
  Patch,
  Delete,
  Param,
  Body,
  Query,
  Req,
  UseGuards,
} from '@nestjs/common';
import { CanvasService } from './canvas.service';
import { OptionalJwtGuard } from '../auth/jwt-auth.guard';
import {
  CanvasFolderPermissions,
  CanvasFolderScope,
  CanvasFolderVisibility,
} from '../../entities';

const DEV_USER_ID = 'dev-user-00000000';

type CanvasRequest = {
  user?: {
    userId?: string;
    id?: string;
    sub?: string;
  };
};

type FolderBody = {
  name: string;
  scope?: CanvasFolderScope;
  parentId?: string | null;
  description?: string | null;
  coverUrl?: string | null;
  colorTag?: string | null;
  visibility?: CanvasFolderVisibility;
  permissions?: Partial<CanvasFolderPermissions> | null;
};

@Controller('api/canvas')
@UseGuards(OptionalJwtGuard)
export class CanvasController {
  constructor(private readonly canvasService: CanvasService) {}

  private getUserId(req: CanvasRequest): string {
    return req.user?.userId || req.user?.id || req.user?.sub || DEV_USER_ID;
  }

  // ── Folders ──

  @Get('folders')
  async listFolders(
    @Req() req: CanvasRequest,
    @Query('scope') scope?: CanvasFolderScope,
  ) {
    return this.canvasService.listFolders(this.getUserId(req), scope);
  }

  @Post('folders')
  async createFolder(@Req() req: CanvasRequest, @Body() body: FolderBody) {
    return this.canvasService.createFolder(this.getUserId(req), body);
  }

  @Patch('folders/:id')
  async renameFolder(
    @Req() req: CanvasRequest,
    @Param('id') id: string,
    @Body() body: Partial<FolderBody>,
  ) {
    return this.canvasService.renameFolder(id, this.getUserId(req), body);
  }

  @Delete('folders/:id')
  async deleteFolder(@Req() req: CanvasRequest, @Param('id') id: string) {
    await this.canvasService.deleteFolder(id, this.getUserId(req));
    return { success: true };
  }

  // ── Canvas Projects ──

  @Get('projects')
  async listProjects(
    @Req() req: CanvasRequest,
    @Query('folderId') folderId?: string,
    @Query('scope') scope?: CanvasFolderScope,
  ) {
    return this.canvasService.listProjects(
      this.getUserId(req),
      folderId,
      scope,
    );
  }

  @Post('projects')
  async createProject(
    @Req() req: CanvasRequest,
    @Body()
    body: {
      name: string;
      projectId?: string;
      scope?: CanvasFolderScope;
      folderId?: string;
    },
  ) {
    return this.canvasService.createProject(this.getUserId(req), body);
  }

  @Get('projects/:id')
  async getProject(@Req() req: CanvasRequest, @Param('id') id: string) {
    return this.canvasService.getProject(id, this.getUserId(req));
  }

  @Patch('projects/:id/save')
  async saveCanvas(
    @Req() req: CanvasRequest,
    @Param('id') id: string,
    @Body()
    body: {
      nodes: any[];
      edges: any[];
      viewport: { x: number; y: number; zoom: number };
      version: number;
    },
  ) {
    return this.canvasService.saveCanvas(id, this.getUserId(req), body);
  }

  @Patch('projects/:id')
  async updateProject(
    @Req() req: CanvasRequest,
    @Param('id') id: string,
    @Body() body: { name?: string; folderId?: string | null },
  ) {
    if (body.name !== undefined) {
      return this.canvasService.renameProject(
        id,
        this.getUserId(req),
        body.name,
      );
    }
    if (body.folderId !== undefined) {
      await this.canvasService.moveProject(
        id,
        this.getUserId(req),
        body.folderId,
      );
      return { success: true };
    }
    return { success: true };
  }

  @Delete('projects/:id')
  async deleteProject(@Req() req: CanvasRequest, @Param('id') id: string) {
    await this.canvasService.deleteProject(id, this.getUserId(req));
    return { success: true };
  }
}
