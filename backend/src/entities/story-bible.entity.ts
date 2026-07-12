import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
  OneToOne,
  JoinColumn,
  Index,
} from 'typeorm';
import { Project } from './project.entity';

/**
 * 世界观/时空设定
 * 老赵起草，包含"故事在哪里发生、在什么时代、有什么规则"
 */
export interface Worldview {
  /** 故事时空：现代都市 / 民国 / 仙侠世界 / 末日废土等 */
  timeAndSpace: string;
  /** 这个世界的规则：物理、社会、超自然规则 */
  worldRules: string[];
  /** 关键场所：贯穿全剧的核心地点（带氛围描述） */
  keyLocations: Array<{ name: string; description: string }>;
  /** 社会/权力结构：影响人物命运的外部环境 */
  socialContext?: string;
}

/**
 * 人物小传——比 Character 表里"50字描述"深得多
 * 这是写剧本时人物不漂移的根基
 */
export interface CharacterBio {
  /** 人物名 */
  name: string;
  /** 在剧中的位置：protagonist / antagonist / supporting / 等 */
  role: 'protagonist' | 'antagonist' | 'supporting' | 'mentor' | 'love_interest' | 'foil' | 'extra';
  /** 一句话定位（影视行业的 logline） */
  logline: string;
  /** 外在：年龄、外貌、阶层、职业 */
  exterior: string;
  /** 内在：性格、价值观、最深的恐惧、最强的欲望 */
  interior: string;
  /** 背景故事：影响他现在选择的过去（不一定全写进剧本，但老赵心里要清楚） */
  backstory: string;
  /** 人物弧光：从开场到结尾的内在变化轨迹 */
  arc: string;
  /** 标志性细节：口头禅、习惯、物件——让人物可识别 */
  signatureTraits: string[];
}

/**
 * 人物关系——剧本的真正引擎
 */
export interface Relationship {
  charA: string;
  charB: string;
  /** 关系性质：恋人 / 兄弟 / 师徒 / 仇敌 / 暧昧 / 父女 等 */
  nature: string;
  /** 关系的核心张力：什么把他们绑在一起？什么会撕开他们？ */
  dynamic: string;
  /** 关系在剧中的走向 */
  evolution?: string;
}

/**
 * 单集大纲——老赵在写剧本前先排好整剧节奏
 */
export interface EpisodeOutline {
  number: number;
  /** 本集标题（4-12 字，要有钩子感） */
  title: string;
  /** 本集核心冲突 */
  coreConflict: string;
  /** 本集核心情绪：紧张/温暖/悬念/释放/痛苦 等 */
  coreEmotion: string;
  /** 主线推进（这集对整剧的贡献） */
  mainProgress: string;
  /** 出场角色 */
  charactersInvolved: string[];
  /** 主要场景 */
  scenes: string[];
  /** 本集开场 hook（前 10 秒抓人的事件/画面） */
  openingHook: string;
  /** 本集结尾 cliffhanger（让观众想看下一集的钩子） */
  endingHook: string;
  /** 关键 beats（3-7 个剧情节点，按顺序） */
  keyBeats: string[];
  /** 本集对应在整剧的"幕"位置：act_1_setup / act_2_confrontation / act_3_resolution 等 */
  actPosition?: string;
}

/**
 * 幕结构——3 幕 / 5 幕 / 自定义
 */
export interface ActStructure {
  /** 幕的数量与命名 */
  acts: Array<{
    name: string;
    /** 本幕覆盖的集数范围，如 "1-3" */
    episodeRange: string;
    /** 本幕的功能：建立世界/制造冲突/逼到绝境/解决 */
    purpose: string;
  }>;
}

/**
 * 完整的 Story Bible
 */
@Entity('story_bibles')
@Index(['projectId'], { unique: true })
export class StoryBible {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ type: 'uuid' })
  projectId: string;

  @OneToOne(() => Project, { onDelete: 'CASCADE' })
  @JoinColumn({ name: 'projectId' })
  project: Project;

  /** 世界观：时空、规则、关键场所、社会结构 */
  @Column({ type: 'jsonb', nullable: true })
  worldview: Worldview | null;

  /** 总调性：一段话，定义全剧情绪基调与镜头气质 */
  @Column({ type: 'text', nullable: true })
  tone: string | null;

  /** 核心主题：剧本真正在讲的东西（爱与放手、阶级僭越、复仇代价...） */
  @Column({ type: 'text', array: true, default: '{}' })
  themes: string[];

  /**
   * 创作铁律——老赵给后续剧本/分镜/角色 Agent 的硬规则
   * 例如："女主不可以哭着求男主"、"任何打斗不超过15秒"、"反派必须有合理动机"
   */
  @Column({ type: 'text', array: true, default: '{}' })
  forbidden: string[];

  /** 人物小传（深度版） */
  @Column({ type: 'jsonb', default: '[]' })
  characters: CharacterBio[];

  /** 人物关系网 */
  @Column({ type: 'jsonb', default: '[]' })
  relationships: Relationship[];

  /** 幕结构 */
  @Column({ type: 'jsonb', nullable: true })
  actStructure: ActStructure | null;

  /** 整剧分集大纲——剧本生成的直接依据 */
  @Column({ type: 'jsonb', default: '[]' })
  storyOutline: EpisodeOutline[];

  /** 叙事手法：双线 / 倒叙 / 多视角 / 意识流 等 */
  @Column({ type: 'text', array: true, default: '{}' })
  narrativeDevices: string[];

  /** 一句话剧情概要（logline） */
  @Column({ type: 'text', nullable: true })
  logline: string | null;

  /** 当前 Bible 的版本号（每次老赵重新起草 +1） */
  @Column({ type: 'int', default: 1 })
  version: number;

  /** 本次修订说明：老赵为什么改了什么（用于追溯） */
  @Column({ type: 'text', nullable: true })
  revisionNotes: string | null;

  /** Bible 生成时使用的源数据快照（intakeAnalysis + contentDef + rawInput 摘要） */
  @Column({ type: 'jsonb', nullable: true })
  generationContext: Record<string, any> | null;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
