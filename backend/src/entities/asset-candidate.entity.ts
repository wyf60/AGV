import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
} from 'typeorm';
import {
  AssetLibraryItemType,
  AssetLibraryScope,
  AssetLibrarySource,
} from './asset-library-item.entity';

export enum AssetCandidateStatus {
  PENDING = 'pending',
  APPROVED = 'approved',
  REJECTED = 'rejected',
}

@Entity('asset_candidates')
export class AssetCandidate {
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

  @Column({
    type: 'enum',
    enum: AssetLibrarySource,
    default: AssetLibrarySource.GENERATED,
  })
  source: AssetLibrarySource;

  @Column({
    type: 'enum',
    enum: AssetLibraryScope,
    default: AssetLibraryScope.PROJECT,
  })
  scope: AssetLibraryScope;

  @Column({
    type: 'enum',
    enum: AssetCandidateStatus,
    default: AssetCandidateStatus.PENDING,
  })
  status: AssetCandidateStatus;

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

  @Column({ type: 'text', nullable: true })
  prompt: string | null;

  @Column({ type: 'varchar', nullable: true })
  model: string | null;

  @Column({ type: 'jsonb', nullable: true })
  generationParams: Record<string, unknown> | null;

  @Column({ type: 'jsonb', default: '[]' })
  tags: string[];

  @Column({ type: 'text', nullable: true })
  description: string | null;

  @Column({ type: 'jsonb', nullable: true })
  metadata: Record<string, unknown> | null;

  @Column({ type: 'uuid', nullable: true })
  approvedAssetId: string | null;

  @Column({ type: 'timestamptz', nullable: true })
  reviewedAt: Date | null;

  @Column({ type: 'varchar', nullable: true })
  reviewedByUserId: string | null;

  @Column({ type: 'text', nullable: true })
  reviewNote: string | null;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
