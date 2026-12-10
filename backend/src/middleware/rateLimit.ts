import rateLimit, { Store } from 'express-rate-limit';
import { env } from '../config/env';
import { logger } from '../utils/logger';

const isTest = env.NODE_ENV === 'test';

export type RateLimitStoreMode = 'memory' | 'external_store';

let customDistributedStoreFactory: ((prefix: string) => Store) | null = null;

/**
 * Allows injecting a Redis-backed express-rate-limit Store (e.g., rate-limit-redis)
 * in multi-instance production deployments. When no distributed store is registered,
 * rate limiting honestly runs in single-process memory mode.
 */
export function registerDistributedRateLimitStore(factory: ((prefix: string) => Store) | null): void {
  customDistributedStoreFactory = factory;
}

export function getRateLimitStoreMode(): { mode: RateLimitStoreMode; redisConfigured: boolean } {
  return {
    mode: customDistributedStoreFactory ? 'external_store' : 'memory',
    redisConfigured: Boolean(env.REDIS_URL),
  };
}

function resolveStore(prefix: string): Store | undefined {
  if (customDistributedStoreFactory) {
    return customDistributedStoreFactory(prefix);
  }
  if (!isTest && (env.NODE_ENV === 'production' || env.NODE_ENV === 'staging') && !env.REDIS_URL) {
    logger.warn('Rate limiter running in single-process MemoryStore mode; configure REDIS_URL + distributed store for multi-instance deployments', {
      prefix,
    });
  }
  return undefined;
}

export const globalRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: isTest ? 10000 : 300,
  standardHeaders: true,
  legacyHeaders: false,
  store: resolveStore('rl:global:'),
  skip: (req) => req.path === '/api/v1/webhooks/razorpay' || req.path === '/health',
  message: {
    success: false,
    error: {
      code: 'RATE_LIMITED',
      message: 'Too many requests. Please try again shortly.',
    },
  },
});

export const authRateLimiter = rateLimit({
  windowMs: 10 * 60 * 1000,
  max: isTest ? 1000 : 20,
  standardHeaders: true,
  legacyHeaders: false,
  store: resolveStore('rl:auth:'),
  message: {
    success: false,
    error: {
      code: 'AUTH_RATE_LIMITED',
      message: 'Too many authentication attempts. Please wait before trying again.',
    },
  },
});

export const paymentRateLimiter = rateLimit({
  windowMs: 15 * 60 * 1000,
  max: isTest ? 1000 : 30,
  standardHeaders: true,
  legacyHeaders: false,
  store: resolveStore('rl:payment:'),
  message: {
    success: false,
    error: {
      code: 'PAYMENT_RATE_LIMITED',
      message: 'Too many payment requests. Please wait before trying again.',
    },
  },
});
