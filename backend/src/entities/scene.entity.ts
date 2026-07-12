import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  ManyToOne,
  OneToMany,
  CreateDateColumn,
} from 'typeorm';
import { Project } from './project.entity';
import { Location } from './location.entity';
import { SceneAsset } from './scene-asset.entity';

@Entity('scenes')
export class Scene {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(() => Project, (project) => project.scenes, { onDelete: 'CASCADE' })
  project: Project;

  @Column()
  projectId: string;

  @ManyToOne(() => Location, (loc) => loc.scenes, { nullable: true, onDelete: 'SET NULL' })
  location: Location;

  @Column({ type: 'uuid', nullable: true })
  locationId: string | null;

  @Column()
  name: string;

  @Column({ type: 'text' })
  description: string;

  // AI 初次生成的描述快照，用户编辑后仍可恢复
  @Column({ type: 'text', nullable: true })
  originalDescription: string | null;

  @Column({ type: 'text', nullable: true })
  instanceDescription: string | null;

  @Column({ type: 'varchar', nullable: true })
  timeOfDay: string | null;

  @Column({ type: 'varchar', nullable: true })
  weather: string | null;

  @Column({ type: 'varchar', nullable: true })
  crowdLevel: string | null;

  @Column({ type: 'boolean', default: false })
  archived: boolean;

  @Column({ type: 'jsonb', default: [] })
  episodeIds: string[];

  @OneToMany(() => SceneAsset, (asset) => asset.scene, { cascade: true })
  assets: SceneAsset[];

  @CreateDateColumn()
  createdAt: Date;
}
