import {
  Entity,
  PrimaryGeneratedColumn,
  Column,
  CreateDateColumn,
  UpdateDateColumn,
} from 'typeorm';

export enum MembershipLevel {
  FREE = 'free',
  LITE = 'lite',
  PRO = 'pro',
  STUDIO = 'studio',
}

@Entity('users')
export class User {
  @PrimaryGeneratedColumn('uuid')
  id: string;

  @Column({ unique: true, nullable: true })
  email: string;

  @Column({ unique: true, nullable: true })
  phone: string;

  @Column()
  password: string;

  @Column({ default: '用户' })
  nickname: string;

  @Column({ nullable: true })
  avatar: string;

  @Column({ type: 'enum', enum: MembershipLevel, default: MembershipLevel.FREE })
  membership: MembershipLevel;

  @Column({ type: 'timestamp', nullable: true })
  membershipExpiry: Date;

  @Column({ default: 1000 })
  credits: number;

  @Column({ default: 0 })
  totalCreditsUsed: number;

  @Column({ default: false })
  isAdmin: boolean;

  @CreateDateColumn()
  createdAt: Date;

  @UpdateDateColumn()
  updatedAt: Date;
}
