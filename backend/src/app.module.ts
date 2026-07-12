import { Module } from '@nestjs/common';
import { ConfigModule, ConfigService } from '@nestjs/config';
import { TypeOrmModule } from '@nestjs/typeorm';
import { AppController } from './app.controller';
import { ProjectModule } from './modules/project/project.module';
import { AIPipelineModule } from './modules/ai-pipeline/ai-pipeline.module';
import { AuthModule } from './modules/auth/auth.module';
import { FileModule } from './modules/file/file.module';
import { WsModule } from './modules/ws/ws.module';
import { AiApiModule } from './modules/ai-api/ai-api.module';
import { ScriptIntakeModule } from './modules/script-intake/intake.module';
import { ScreenwriterAgentModule } from './modules/screenwriter-agent/screenwriter-agent.module';
import { VisualDirectorModule } from './modules/visual-director/visual-director.module';
import { VisualStylesModule } from './modules/visual-styles/visual-styles.module';
import { CanvasModule } from './modules/canvas/canvas.module';
import { SettingsModule } from './modules/settings/settings.module';
import { AssetsModule } from './modules/assets/assets.module';
import { validateEnvironment } from './config/validate-env';

@Module({
  imports: [
    ConfigModule.forRoot({ isGlobal: true, validate: validateEnvironment }),
    TypeOrmModule.forRootAsync({
      inject: [ConfigService],
      useFactory: (config: ConfigService) => ({
        type: 'postgres',
        host: config.get<string>('DB_HOST', 'localhost'),
        port: Number(config.get<string>('DB_PORT', '5432')),
        username: config.get<string>('DB_USERNAME', 'postgres'),
        password: config.get<string>('DB_PASSWORD', 'postgres'),
        database: config.get<string>('DB_NAME', 'agv_personal'),
        entities: [__dirname + '/entities/*.entity{.ts,.js}'],
        synchronize: config.get<string>('DB_SYNCHRONIZE', 'false') === 'true',
        logging: ['error', 'warn'],
        ssl:
          config.get<string>('DB_SSL', 'false') === 'true'
            ? { rejectUnauthorized: false }
            : false,
      }),
    }),
    AuthModule,
    ProjectModule,
    AIPipelineModule,
    FileModule,
    WsModule,
    AiApiModule,
    ScriptIntakeModule,
    ScreenwriterAgentModule,
    VisualDirectorModule,
    VisualStylesModule,
    CanvasModule,
    SettingsModule,
    AssetsModule,
  ],
  controllers: [AppController],
})
export class AppModule {}
