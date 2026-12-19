import { webcrypto } from 'crypto';
if (!(global as any).crypto) { (global as any).crypto = webcrypto; }

import { NestFactory } from '@nestjs/core';
import { Logger, ValidationPipe } from '@nestjs/common';
import { IoAdapter } from '@nestjs/platform-socket.io';
import helmet from 'helmet';
import { AppModule } from './app.module';
import { HttpExceptionFilter } from './core/filters/http-exception.filter';
import { QA_THROTTLE_BYPASS_HEADER } from './core/constants/qa-throttle.constants';
import { isCommissionAutoSuspendEnabled } from './modules/payments/commission.constants';
import * as dotenv from 'dotenv';
import * as fs from 'fs';

dotenv.config();

async function bootstrap() {
  const logger = new Logger('Bootstrap');
  let httpsOptions = undefined;
  
  if (process.env.SSL_CERT && process.env.SSL_KEY) {
    try {
      httpsOptions = {
        cert: fs.readFileSync(process.env.SSL_CERT),
        key: fs.readFileSync(process.env.SSL_KEY),
      };
    } catch(e) {
      logger.warn('SSL files not found, running HTTP');
    }
  }

  const app = await NestFactory.create(AppModule, { httpsOptions, rawBody: true });
  logger.log(`Commission auto-suspend: ${isCommissionAutoSuspendEnabled() ? 'ENABLED' : 'DISABLED'}`);
  
  app.use(helmet({
    contentSecurityPolicy: false, // API-only; CSP set by frontend
    crossOriginResourcePolicy: { policy: 'cross-origin' },
  }));
  app.useWebSocketAdapter(new IoAdapter(app));
  
  app.setGlobalPrefix('api/v1');
  
  const isProduction = process.env.NODE_ENV === 'production';
  app.enableCors({
    origin: isProduction
      ? ['https://localkart.store', 'https://www.localkart.store']
      : ['https://localkart.store', 'https://www.localkart.store', 'http://localhost:3000'],
    credentials: true,
    allowedHeaders: ['Content-Type', 'Authorization', QA_THROTTLE_BYPASS_HEADER],
  });

  app.useGlobalFilters(new HttpExceptionFilter());
  app.useGlobalPipes(
    new ValidationPipe({
      whitelist: true,
      forbidNonWhitelisted: true,
      transform: true,
      transformOptions: {
        enableImplicitConversion: true,
      },
    }),
  );

  const port = process.env.PORT || 443;
  await app.listen(port);
  logger.log(`LocalKart API running on port ${port}/api/v1`);
}

bootstrap();
