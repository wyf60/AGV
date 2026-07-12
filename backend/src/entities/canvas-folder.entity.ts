import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
} from 'typeorm';

export enum CanvasFolderScope {
  PERSONAL = 'personal',
  TEAM = 'team',
}

export enum CanvasFolderStatus {
  ACTIVE = 'active',
  ARCHIVED = 'archived',
}

export enum CanvasFolderVisibility {
  TEAM = 'team',
  PRIVATE = 'private',
}

export type CanvasFolderPermissionScope = 'team' | 'owner_admin';

export type CanvasFolderPermissions = {
  canCreateCanvas: CanvasFolderPermissionScope;
  canUploadAssets: CanvasFolderPermissionScope;
  canEditFolder: 'owner_admin';
  canArchiveFolder: 'owner_admin';
};

@Entity('canvas_folders')
export class CanvasFolder {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar', length: 255 })
  name: string;

  @Column({ type: 'text', nullable: true })
  description: string | null;

  @Column({ type: 'text', nullable: true })
  coverUrl: string | null;

  @Column({ type: 'varchar', length: 24, nullable: true })
  colorTag: string | null;

  @Column({
    type: 'enum',
    enum: CanvasFolderScope,
    default: CanvasFolderScope.PERSONAL,
  })
  scope: CanvasFolderScope;

  @Column({ type: 'uuid', nullable: true })
  parentId: string | null;

  @Column({ type: 'varchar' })
  userId: string;

  @Column({
    type: 'enum',
    enum: CanvasFolderVisibility,
    default: CanvasFolderVisibility.TEAM,
  })
  visibility: CanvasFolderVisibility;

  @Column({ type: 'jsonb', nullable: true })
  permissions: CanvasFolderPermissions | null;

  @Column({
    type: 'enum',
    enum: CanvasFolderStatus,
    default: CanvasFolderStatus.ACTIVE,
  })
  status: CanvasFolderStatus;

  @Column({ type: 'timestamp', nullable: true })
  archivedAt: Date | null;

  @Column({ type: 'varchar', nullable: true })
  archivedByUserId: string | null;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
