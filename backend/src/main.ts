import { Logger } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { ConfigService } from '@nestjs/config';
import { json, urlencoded } from 'express';
import helmet from 'helmet';

import { AppModule } from './app.module';

async function bootstrap(): Promise<void> {
  const app = await NestFactory.create(AppModule, { bufferLogs: true });
  const configService = app.get(ConfigService);
  const logger = new Logger('Bootstrap');

  const corsOrigins = configService.get<string[]>('app.corsOrigins') ?? ['http://localhost:5173'];

  app.useLogger(['log', 'error', 'warn', 'debug']);
  app.use(helmet());
  app.use(json({ limit: '10mb' }));
  app.use(urlencoded({ extended: true, limit: '10mb' }));
  app.enableCors({ origin: corsOrigins, credentials: true });
  app.setGlobalPrefix('api');

  const port = configService.get<number>('app.port', 4000);
  await app.listen(port);
  logger.log(`API CRM démarrée sur le port ${port}`);
}

void bootstrap();
