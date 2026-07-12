import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  ManyToOne,
  OneToMany,
  CreateDateColumn,
} from 'typeorm';
import { Project } from './project.entity';
import { StoryboardShot } from './storyboard-shot.entity';
import { AssetStatus } from './character-appearance.entity';

@Entity('episodes')
export class Episode {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(() => Project, (project) => project.episodes, { onDelete: 'CASCADE' })
  project: Project;

  @Column()
  projectId: string;

  @Column()
  number: number;

  @Column()
  title: string;

  @Column({ type: 'jsonb', default: [] })
  characterIds: string[];

  @Column({ type: 'jsonb', default: [] })
  sceneIds: string[];

  @Column({ type: 'jsonb', default: [] })
  propIds: string[];

  @Column({ type: 'text', nullable: true })
  scriptContent: string;

  @Column({ type: 'text', nullable: true })
  originalScriptContent: string;

  @Column({ type: 'jsonb', nullable: true })
  structuredContent: {
    blocks: Array<{
      type: string;
      content: string;
      character?: string;
      emotion?: string;
      location?: string;
      time?: string | null;
      setting?: string | null;
      sceneNumber?: number;
      cutNumber?: number;
      _needsAI?: boolean;
    }>;
    characters: Array<{
      name: string;
      description: string | null;
      appearsIn: number[];
      _needsAI: boolean;
    }>;
    scenes: Array<{
      location: string;
      time: string | null;
      setting: string | null;
      description: string | null;
      _needsAI: boolean;
    }>;
  };

  @Column({ nullable: true })
  videoUrl: string;

  @Column({ type: 'float', default: 0 })
  duration: number;

  @Column({ type: 'enum', enum: AssetStatus, default: AssetStatus.PENDING })
  status: AssetStatus;

  @OneToMany(() => StoryboardShot, (shot) => shot.episode, { cascade: true })
  storyboard: StoryboardShot[];

  @CreateDateColumn()
  createdAt: Date;
}
