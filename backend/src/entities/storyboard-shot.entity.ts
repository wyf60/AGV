import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  ManyToOne,
  CreateDateColumn,
} from 'typeorm';
import { Episode } from './episode.entity';
import { AssetStatus } from './character-appearance.entity';

@Entity('storyboard_shots')
export class StoryboardShot {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @ManyToOne(() => Episode, (ep) => ep.storyboard, { onDelete: 'CASCADE' })
  episode: Episode;

  @Column()
  episodeId: string;

  @Column()
  order: number;

  @Column({ nullable: true })
  sceneNumber: number;

  @Column({ nullable: true })
  cutNumber: number;

  @Column({ nullable: true })
  subCut: string;

  @Column({ nullable: true })
  shotLabel: string;

  @Column({ type: 'text' })
  description: string;

  @Column({ type: 'jsonb', default: [] })
  characterIds: string[];

  @Column({ nullable: true })
  sceneId: string;

  @Column({ default: '中景' })
  shotType: string;

  @Column({ default: '固定' })
  cameraMovement: string;

  @Column({ default: '明亮' })
  colorMood: string;

  @Column({ type: 'float', default: 3 })
  duration: number;

  @Column({ type: 'text', nullable: true })
  dialogue: string;

  @Column({ type: 'text', nullable: true })
  narration: string;

  @Column({ type: 'jsonb', default: [] })
  soundEffects: string[];

  @Column({ default: '' })
  bgmNote: string;

  @Column({ default: '硬切' })
  transition: string;

  @Column({ type: 'jsonb', nullable: true })
  referenceImages: string[];

  // 全景取景器：相机机位（azimuth 0-360 / elevation -30~60 / distance 0.6-1.4）
  @Column({ type: 'jsonb', nullable: true })
  cameraSetup: {
    panoramaAssetId?: string;
    azimuth: number;
    elevation: number;
    distance: number;
  } | null;

  // 角色叠加：用户在全景画面上摆放的角色位置/比例/翻转
  @Column({ type: 'jsonb', default: [] })
  characterOverlays: Array<{
    characterId: string;
    appearanceId?: string;
    x: number;
    y: number;
    scale: number;
    flipX?: boolean;
  }>;

  // 取景器合成图（背景帧 + 角色叠加），用作分镜 img2img 主参考
  @Column({ nullable: true })
  backgroundCropUrl: string;

  @Column({ nullable: true })
  imageUrl: string;

  @Column({ nullable: true })
  videoUrl: string;

  @Column({ type: 'enum', enum: AssetStatus, default: AssetStatus.PENDING })
  status: AssetStatus;

  @CreateDateColumn()
  createdAt: Date;
}
