import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
} from 'typeorm';

export enum ProviderType {
  IMAGE = 'image',
  VIDEO = 'video',
  TEXT = 'text',
  LLM = 'llm',
  TTS = 'tts',
  MUSIC = 'music',
  SFX = 'sfx',
}

export enum ProviderProtocol {
  OPENAI = 'openai',
  MODAI = 'modai',
}

@Entity('model_provider')
export class ModelProvider {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'varchar', length: 100 })
  name: string;

  @Column({ type: 'varchar', length: 500 })
  baseUrl: string;

  @Column({ type: 'varchar', length: 500 })
  apiKey: string;

  @Column({
    type: 'enum',
    enum: ProviderProtocol,
    default: ProviderProtocol.OPENAI,
  })
  protocol: ProviderProtocol;

  @Column({ type: 'jsonb', default: [] })
  models: ModelEntry[];

  @Column({ type: 'enum', enum: ProviderType, array: true, default: [ProviderType.IMAGE] })
  capabilities: ProviderType[];

  @Column({ type: 'boolean', default: true })
  isActive: boolean;

  @Column({ type: 'int', default: 0 })
  sortOrder: number;

  @Column({ type: 'jsonb', nullable: true })
  headers: Record<string, string> | null;

  @Column({ type: 'text', nullable: true })
  notes: string | null;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}

export interface ModelEntry {
  id: string;
  label: string;
  type: ProviderType;
  isDefault?: boolean;
  params?: Record<string, any>;
}
