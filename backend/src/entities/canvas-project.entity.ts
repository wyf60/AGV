import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  ManyToOne,
  JoinColumn,
} from 'typeorm';
import { Project } from './project.entity';
import { CanvasFolderScope } from './canvas-folder.entity';

@Entity('canvas_projects')
export class CanvasProject {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar', length: 255 })
  name: string;

  @Column({ type: 'uuid', nullable: true })
  projectId: string | null;

  @ManyToOne(() => Project, { nullable: true, onDelete: 'SET NULL' })
  @JoinColumn({ name: 'projectId' })
  project: Project;

  @Column({ type: 'varchar' })
  userId: string;

  @Column({
    type: 'enum',
    enum: CanvasFolderScope,
    default: CanvasFolderScope.PERSONAL,
  })
  scope: CanvasFolderScope;

  @Column({ type: 'uuid', nullable: true })
  folderId: string | null;

  @Column({ type: 'jsonb', default: '[]' })
  nodes: any[];

  @Column({ type: 'jsonb', default: '[]' })
  edges: any[];

  @Column({ type: 'jsonb', default: '{"x":0,"y":0,"zoom":1}' })
  viewport: { x: number; y: number; zoom: number };

  @Column({ type: 'int', default: 1 })
  version: number;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
