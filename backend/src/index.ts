import { createApp } from './app';
import { ensureDatabaseReady } from './config/database';
import { env } from './config/env';
import { logger } from './utils/logger';

async function start(): Promise<void> {
  await ensureDatabaseReady();
  const app = createApp();

  app.listen(env.PORT, '0.0.0.0', () => {
    logger.info('RideAssist Backend API started', {
      port: env.PORT,
      env: env.NODE_ENV,
      otpMode: env.OTP_MODE,
    });
  });
}

start().catch((err) => {
  logger.error('Failed to start RideAssist Backend API', {
    error: err instanceof Error ? err.message : String(err),
  });
  process.exit(1);
});
