import { NestFactory } from '@nestjs/core';
import { ValidationPipe } from '@nestjs/common';
import { DocumentBuilder, SwaggerModule } from '@nestjs/swagger';
import { AppModule } from './app.module';
import { ConfigService } from '@nestjs/config';

async function bootstrap() {
  const app = await NestFactory.create(AppModule);
  const config = app.get(ConfigService);
  const configuredOrigins = config
    .get<string>('CORS_ORIGINS', '')
    .split(',')
    .map((origin) => origin.trim())
    .filter(Boolean);

  app.enableCors({
    origin:
      configuredOrigins.length > 0
        ? configuredOrigins
        : config.get('NODE_ENV') === 'production'
          ? false
          : true,
    methods: ['GET', 'POST', 'PUT', 'DELETE', 'PATCH'],
    credentials: true,
  });

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      transform: true,
    }),
  );

  const apiDocsEnabled =
    config.get('NODE_ENV') !== 'production' ||
    config.get('ENABLE_API_DOCS') === 'true';
  if (apiDocsEnabled) {
    const swaggerConfig = new DocumentBuilder()
      .setTitle('AGV · Auto Generate Video API')
      .setDescription('AGV (Auto Generate Video) 后端接口文档')
      .setVersion('1.0')
      .addBearerAuth()
      .build();
    const document = SwaggerModule.createDocument(app, swaggerConfig);
    SwaggerModule.setup('api/docs', app, document);
  }

  const port = config.get<number>('PORT', 4000);
  await app.listen(port, '0.0.0.0');
  console.log(`Backend running on http://localhost:${port}`);
  if (apiDocsEnabled) {
    console.log(`API docs: http://localhost:${port}/api/docs`);
  }
}
void bootstrap();
