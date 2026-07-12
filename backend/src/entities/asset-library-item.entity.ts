import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
} from 'typeorm';

export enum AssetLibraryItemType {
  IMAGE = 'image',
  VIDEO = 'video',
  AUDIO = 'audio',
  SCRIPT = 'script',
  STORYBOARD_SCRIPT = 'storyboard_script',
  PROMPT = 'prompt',
  CHARACTER = 'character',
  SCENE = 'scene',
  PROP = 'prop',
  CANVAS = 'canvas',
  DOCUMENT = 'document',
}

export enum AssetLibrarySource {
  UPLOAD = 'upload',
  CLIPBOARD = 'clipboard',
  GENERATED = 'generated',
  APPROVED_CANDIDATE = 'approved_candidate',
  CANVAS = 'canvas',
  PROJECT = 'project',
}

export enum AssetLibraryScope {
  PERSONAL = 'personal',
  TEAM = 'team',
  PROJECT = 'project',
}

export enum AssetLibraryStatus {
  ACTIVE = 'active',
  ARCHIVED = 'archived',
}

@Entity('asset_library_items')
export class AssetLibraryItem {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar', length: 255 })
  name: string;

  @Column({ type: 'enum', enum: AssetLibraryItemType })
  type: AssetLibraryItemType;

  @Column({ type: 'varchar', length: 120, nullable: true })
  subtype: string | null;

  @Column({ type: 'text', nullable: true })
  url: string | null;

  @Column({ type: 'text', nullable: true })
  content: string | null;

  @Column({ type: 'text', nullable: true })
  thumbnailUrl: string | null;

  @Column({ type: 'enum', enum: AssetLibrarySource })
  source: AssetLibrarySource;

  @Column({
    type: 'enum',
    enum: AssetLibraryScope,
    default: AssetLibraryScope.PERSONAL,
  })
  scope: AssetLibraryScope;

  @Column({
    type: 'enum',
    enum: AssetLibraryStatus,
    default: AssetLibraryStatus.ACTIVE,
  })
  status: AssetLibraryStatus;

  @Column({ type: 'varchar' })
  ownerUserId: string;

  @Column({ type: 'uuid', nullable: true })
  projectId: string | null;

  @Column({ type: 'uuid', nullable: true })
  teamProjectId: string | null;

  @Column({ type: 'uuid', nullable: true })
  canvasProjectId: string | null;

  @Column({ type: 'varchar', length: 120, nullable: true })
  sourceEntityType: string | null;

  @Column({ type: 'varchar', nullable: true })
  sourceEntityId: string | null;

  @Column({ type: 'jsonb', default: '[]' })
  tags: string[];

  @Column({ type: 'text', nullable: true })
  description: string | null;

  @Column({ type: 'jsonb', nullable: true })
  metadata: Record<string, unknown> | null;

  @Column({ type: 'timestamptz', nullable: true })
  archivedAt: Date | null;

  @Column({ type: 'varchar', nullable: true })
  archivedByUserId: string | null;

  @Column({ type: 'varchar', nullable: true })
  originalLocation: string | null;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
