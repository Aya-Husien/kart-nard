// Load .env before any module is evaluated: decorators such as the uploads
// static folder (media.module.ts) read process.env at import time.
import 'dotenv/config';
import { NestFactory, Reflector } from '@nestjs/core';
import { AppModule } from './app.module.js';
import { ClassSerializerInterceptor, ValidationPipe } from '@nestjs/common';
import type { NestExpressApplication } from '@nestjs/platform-express';
import { configureSwagger } from './config/swagger.config.js';
import { configureSession } from './config/session.config.js';
import helmet from 'helmet';
import compression from 'compression';
import { ResponseInterceptor } from './common/interceptors/response.interceptor.js';

async function bootstrap() {
  const app = await NestFactory.create<NestExpressApplication>(AppModule);

  // API-only: no CSP (Swagger UI uses inline scripts). Uploaded images are loaded
  // by the frontend from another origin, so resources must stay cross-origin.
  app.use(
    helmet({
      contentSecurityPolicy: false,
      crossOriginResourcePolicy: { policy: 'cross-origin' },
      hsts: false,
      frameguard: false,
    }),
  );

  app.use(compression());

  // Let BullMQ workers and DB connections close cleanly on SIGTERM (deploys).
  app.enableShutdownHooks();

  app.setGlobalPrefix('api/v1');

  configureSession(app);

  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
    }),
  );

  app.useGlobalInterceptors(
    new ResponseInterceptor(),
    new ClassSerializerInterceptor(app.get(Reflector)),
  );

  configureSwagger(app);

  await app.listen(process.env.PORT ?? 3000);
}

void bootstrap();


