import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  ManyToOne,
  CreateDateColumn,
} from 'typeorm';
import { Character } from './character.entity';

export enum AssetStatus {
  PENDING = 'pending',
  GENERATING = 'generating',
  COMPLETED = 'completed',
  FAILED = 'failed',
}

@Entity('character_appearances')
export class CharacterAppearance {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(() => Character, (char) => char.appearances, { onDelete: 'CASCADE' })
  character: Character;

  @Column()
  characterId: string;

  @Column()
  name: string;

  @Column({ default: '基础形象' })
  type: string;

  @Column({ type: 'text' })
  description: string;

  // AI 初次生成的描述快照，用户编辑后仍可恢复
  @Column({ type: 'text', nullable: true })
  originalDescription: string | null;

  @Column({ nullable: true })
  imageUrl: string;

  @Column({ nullable: true })
  sideImageUrl: string;

  @Column({ nullable: true })
  backImageUrl: string;

  @Column({ nullable: true })
  faceCloseupUrl: string;

  @Column({ nullable: true })
  characterSheetUrl: string;

  @Column({ type: 'jsonb', default: [] })
  referenceImages: string[];

  @Column({ type: 'jsonb', default: [] })
  episodeIds: string[];

  @Column({ type: 'uuid', nullable: true })
  parentId: string | null;

  @Column({ type: 'enum', enum: AssetStatus, default: AssetStatus.PENDING })
  status: AssetStatus;

  @Column({ type: 'text', nullable: true })
  errorMessage: string | null;

  @Column({ type: 'text', nullable: true })
  lastPrompt: string | null;

  @Column({ type: 'text', nullable: true })
  sheetDescription: string | null;

  @CreateDateColumn()
  createdAt: Date;
}
