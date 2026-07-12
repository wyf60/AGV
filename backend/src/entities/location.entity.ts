import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  ManyToOne,
  OneToMany,
  CreateDateColumn,
} from 'typeorm';
import { Project } from './project.entity';
import { Scene } from './scene.entity';

@Entity('locations')
export class Location {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(() => Project, (project) => project.locations, { onDelete: 'CASCADE' })
  project: Project;

  @Column()
  projectId: string;

  @Column()
  name: string;

  @Column({ type: 'varchar', nullable: true })
  locationType: string | null;

  @Column({ type: 'text', nullable: true })
  fixedDescription: string | null;

  @Column({ type: 'text', nullable: true })
  originalFixedDescription: string | null;

  @Column({ type: 'varchar', nullable: true })
  canonicalImageUrl: string | null;

  @Column({ type: 'varchar', nullable: true })
  birdEyeUrl: string | null;

  @OneToMany(() => Scene, (scene) => scene.location, { cascade: true })
  scenes: Scene[];

  @CreateDateColumn()
  createdAt: Date;
}
