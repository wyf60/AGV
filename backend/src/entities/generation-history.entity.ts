import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  ManyToOne,
  JoinColumn,
} from 'typeorm';
import { CanvasProject } from './canvas-project.entity';

export enum GenerationMode {
  TEXT2TEXT = 'text2text',
  IMG2TEXT = 'img2text',
  TEXT2IMG = 'text2img',
  IMG2IMG = 'img2img',
  TEXT2VIDEO = 'text2video',
  IMG2VIDEO = 'img2video',
}

export enum GenerationStatus {
  PENDING = 'pending',
  RUNNING = 'running',
  COMPLETED = 'completed',
  FAILED = 'failed',
  CANCELLED = 'cancelled',
}

@Entity('generation_history')
export class GenerationHistory {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid' })
  canvasProjectId: string;

  @ManyToOne(() => CanvasProject, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'canvasProjectId' })
  canvasProject: CanvasProject;

  @Column({ type: 'varchar' })
  nodeId: string;

  @Column({ type: 'enum', enum: GenerationMode })
  mode: GenerationMode;

  @Column({ type: 'varchar' })
  model: string;

  @Column({ type: 'text', default: '' })
  prompt: string;

  @Column({ type: 'jsonb', nullable: true })
  params: Record<string, any> | null;

  @Column({
    type: 'enum',
    enum: GenerationStatus,
    default: GenerationStatus.PENDING,
  })
  status: GenerationStatus;

  @Column({ type: 'text', nullable: true })
  resultUrl: string | null;

  @Column({ type: 'text', nullable: true })
  resultText: string | null;

  @Column({ type: 'text', nullable: true })
  errorMessage: string | null;

  @Column({ type: 'int', nullable: true })
  durationMs: number | null;

  @CreateDateColumn()
  createdAt: Date;
}
