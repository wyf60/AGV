import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  ManyToOne,
  CreateDateColumn,
} from 'typeorm';
import { Scene } from './scene.entity';
import { AssetStatus } from './character-appearance.entity';

@Entity('scene_assets')
export class SceneAsset {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(() => Scene, (scene) => scene.assets, { onDelete: 'CASCADE' })
  scene: Scene;

  @Column()
  sceneId: string;

  @Column()
  name: string;

  @Column({ nullable: true })
  imageUrl: string;

  @Column({ nullable: true })
  viewType: string;

  @Column({ type: 'text', nullable: true })
  description: string;

  @Column({ type: 'text', nullable: true })
  errorMessage: string;

  @Column({ type: 'text', nullable: true })
  lastPrompt: string;

  @Column({ type: 'varchar', nullable: true })
  parentAssetId: string | null;

  @Column({ type: 'jsonb', nullable: true })
  cropRegion: { x: number; y: number; width: number; height: number } | null;

  @Column({ type: 'jsonb', nullable: true })
  referenceImages: string[];

  @Column({ type: 'jsonb', default: [] })
  episodeIds: string[];

  @Column({ type: 'enum', enum: AssetStatus, default: AssetStatus.PENDING })
  status: AssetStatus;

  @CreateDateColumn()
  createdAt: Date;
}
