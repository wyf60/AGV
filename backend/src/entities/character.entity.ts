import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  ManyToOne,
  OneToMany,
  CreateDateColumn,
} from 'typeorm';
import { Project } from './project.entity';
import { CharacterAppearance } from './character-appearance.entity';

export enum CharacterType {
  PROTAGONIST = '主角',
  SUPPORTING = '配角',
  EXTRA = '龙套',
}

@Entity('characters')
export class Character {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(() => Project, (project) => project.characters, { onDelete: 'CASCADE' })
  project: Project;

  @Column()
  projectId: string;

  @Column()
  name: string;

  @Column({ type: 'enum', enum: CharacterType, default: CharacterType.SUPPORTING })
  type: CharacterType;

  @Column({ type: 'text' })
  description: string;

  // AI 初次生成的描述快照，用户编辑后仍可恢复
  @Column({ type: 'text', nullable: true })
  originalDescription: string | null;

  @Column({ type: 'jsonb', nullable: true })
  voiceConfig: {
    type: 'public' | 'cloned' | 'custom';
    voiceId: string;
    voiceName: string;
    gender: '男' | '女';
    tags: string[];
    provider?: string;
  } | null;

  @Column({ type: 'boolean', default: false })
  archived: boolean;

  @OneToMany(() => CharacterAppearance, (app) => app.character, { cascade: true })
  appearances: CharacterAppearance[];

  @CreateDateColumn()
  createdAt: Date;
}
