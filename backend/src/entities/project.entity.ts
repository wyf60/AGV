import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  OneToMany,
} from 'typeorm';
import { Character } from './character.entity';
import { Scene } from './scene.entity';
import { Location } from './location.entity';
import { Prop } from './prop.entity';
import { Episode } from './episode.entity';
import type { ContentDefinition } from '../modules/content-definition/content-definition.types';

export enum ProjectStatus {
  DRAFT = 'draft',
  SCRIPT_READY = 'script_ready',
  ASSETS_READY = 'assets_ready',
  STORYBOARD_READY = 'storyboard_ready',
  VIDEO_READY = 'video_ready',
  COMPLETED = 'completed',
}

// VisualStyle 不再用枚举限制，允许前端自由扩展风格
export type VisualStyle = string;

export enum AspectRatio {
  PORTRAIT = '9:16',
  LANDSCAPE = '16:9',
}

@Entity('projects')
export class Project {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column()
  userId: string;

  @Column()
  name: string;

  @Column({ type: 'enum', enum: ProjectStatus, default: ProjectStatus.DRAFT })
  status: ProjectStatus;

  @Column({ default: 1 })
  currentStep: number;

  @Column({ type: 'varchar', length: 50, default: '3d-realistic' })
  visualStyle: string;

  @Column({ type: 'enum', enum: AspectRatio, default: AspectRatio.PORTRAIT })
  aspectRatio: AspectRatio;

  @Column({ default: '1min' })
  episodeDuration: string;

  @Column({ default: 10 })
  episodeCount: number;

  @Column({ type: 'text', nullable: true })
  originalScript: string;

  @Column({ type: 'jsonb', nullable: true })
  scriptSummary: {
    protagonists: string;
    storyType: string;
    synopsis: string;
    background: string;
    setting: string;
  };

  @Column({ type: 'text', nullable: true })
  userPrompt: string;

  @Column({ default: 'auto' })
  scriptEngine: string;

  // ─── 平台化字段（无形态、用户自定义） ────────────────────────────
  // 用户对要创作内容的自由文本描述。是 contentDef 的原始来源
  // 编剧老赵接手后会基于这段文字反向填充 contentDef
  @Column({ type: 'text', nullable: true })
  rawUserDescription: string | null;

  // 用户对内容形态的结构化定义。所有字段可空、可由 AI 推断、可被用户改
  // 平台所有 Agent / Pipeline 决策最终都看这个对象 + complexityScore
  @Column({ type: 'jsonb', nullable: true })
  contentDef: ContentDefinition | null;

  // 复杂度评分（0~1），由 ComplexityEvaluator 在 contentDef 变化时重算
  // 用于选 Bible 模板、Pipeline 分支、Agent 阵容
  @Column({ type: 'float', default: 0 })
  complexityScore: number;

  // 编剧老赵在用户首次提交素材时的初步分析存档
  // 结构与 IntakeAnalysis 类型一致（含 firstImpression / warnings / missingInfo / nextStepSuggestion）
  // 用于项目页持续展示"老赵第一次怎么看这个项目"
  @Column({ type: 'jsonb', nullable: true })
  intakeAnalysis: Record<string, any> | null;

  @Column({ default: 'separate' })
  charImageMode: string;

  @Column({ type: 'jsonb', nullable: true })
  visualStyleGuide: Record<string, any> | null;

  @Column({ type: 'jsonb', nullable: true })
  visualAnalysisCache: Record<string, any> | null;

  @OneToMany(() => Character, (char) => char.project, { cascade: true })
  characters: Character[];

  @OneToMany(() => Scene, (scene) => scene.project, { cascade: true })
  scenes: Scene[];

  @OneToMany(() => Location, (loc) => loc.project, { cascade: true })
  locations: Location[];

  @OneToMany(() => Prop, (prop) => prop.project, { cascade: true })
  props: Prop[];

  @OneToMany(() => Episode, (ep) => ep.project, { cascade: true })
  episodes: Episode[];

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
