import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  ManyToOne,
  OneToMany,
  CreateDateColumn,
} from 'typeorm';
import { Project } from './project.entity';
import { PropAsset } from './prop-asset.entity';

@Entity('props')
export class Prop {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(() => Project, (project) => project.props, { onDelete: 'CASCADE' })
  project: Project;

  @Column()
  projectId: string;

  @Column()
  name: string;

  @Column({ type: 'text' })
  description: string;

  // AI 初次生成的描述快照，用户编辑后仍可恢复
  @Column({ type: 'text', nullable: true })
  originalDescription: string | null;

  @Column({ default: '场景道具' })
  category: string; // '角色配饰' | '场景道具' | '共用道具'

  @Column({ type: 'jsonb', default: [] })
  relatedCharacterIds: string[];

  @Column({ type: 'boolean', default: false })
  archived: boolean;

  @Column({ type: 'jsonb', default: [] })
  episodeIds: string[];

  @Column({ type: 'varchar', nullable: true })
  sourceSheetCropUrl: string | null;

  @Column({ type: 'varchar', nullable: true })
  canonicalImageUrl: string | null;

  @OneToMany(() => PropAsset, (asset) => asset.prop, { cascade: true })
  assets: PropAsset[];

  @CreateDateColumn()
  createdAt: Date;
}
