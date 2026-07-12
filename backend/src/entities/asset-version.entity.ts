import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  ManyToOne,
  JoinColumn,
} from 'typeorm';
import { AssetLibraryItem } from './asset-library-item.entity';

@Entity('asset_versions')
export class AssetVersion {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid' })
  assetId: string;

  @ManyToOne(() => AssetLibraryItem, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'assetId' })
  asset: AssetLibraryItem;

  @Column({ type: 'int' })
  version: number;

  @Column({ type: 'text', nullable: true })
  url: string | null;

  @Column({ type: 'text', nullable: true })
  content: string | null;

  @Column({ type: 'text', nullable: true })
  thumbnailUrl: string | null;

  @Column({ type: 'text', nullable: true })
  changeNote: string | null;

  @Column({ type: 'varchar' })
  createdByUserId: string;

  @Column({ type: 'jsonb', nullable: true })
  metadata: Record<string, unknown> | null;

  @CreateDateColumn()
  createdAt: Date;
}
