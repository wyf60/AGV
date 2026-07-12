import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  ManyToOne,
  CreateDateColumn,
} from 'typeorm';
import { Prop } from './prop.entity';
import { AssetStatus } from './character-appearance.entity';

@Entity('prop_assets')
export class PropAsset {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(() => Prop, (prop) => prop.assets, { onDelete: 'CASCADE' })
  prop: Prop;

  @Column()
  propId: string;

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

  @Column({ type: 'jsonb', nullable: true })
  referenceImages: string[];

  @Column({ type: 'jsonb', default: [] })
  episodeIds: string[];

  @Column({ type: 'enum', enum: AssetStatus, default: AssetStatus.PENDING })
  status: AssetStatus;

  @CreateDateColumn()
  createdAt: Date;
}
