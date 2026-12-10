import request from 'supertest';
import type { IncrementResponse, Options as RateLimitOptions, Store } from 'express-rate-limit';
import { afterEach, describe, expect, it } from 'vitest';
import { createApp } from '../src/app';
import {
  closeRateLimitStore,
  getRateLimitStoreMode,
  initializeRateLimitStore,
  registerDistributedRateLimitStore,
  sanitizeRedisLogText,
} from '../src/middleware/rateLimit';

/**
 * In-process shared store harness used ONLY to unit-test multi-instance Express wiring,
 * expiry, concurrency, and store-error fail-closed behavior.
 * Does NOT substitute for live Redis integration verification (covered by describeRealRedis below).
 */
class SharedUnitStore implements Store {
  private windowMs = 60_000;
  public failNext = false;

  constructor(
    private readonly backing: Map<string, { hits: number; resetAt: number }>,
    private readonly prefix: string
  ) {}

  init(options: RateLimitOptions): void {
    this.windowMs = options.windowMs;
  }

  async increment(key: string): Promise<IncrementResponse> {
    if (this.failNext) {
      throw new Error('ECONNREFUSED redis://default:supersecret@127.0.0.1:6379');
    }
    const now = Date.now();
    const fullKey = `${this.prefix}${key}`;
    const existing = this.backing.get(fullKey);
    if (!existing || existing.resetAt <= now) {
      const next = { hits: 1, resetAt: now + this.windowMs };
      this.backing.set(fullKey, next);
      return { totalHits: 1, resetTime: new Date(next.resetAt) };
    }
    existing.hits += 1;
    return { totalHits: existing.hits, resetTime: new Date(existing.resetAt) };
  }

  async decrement(key: string): Promise<void> {
    const fullKey = `${this.prefix}${key}`;
    const existing = this.backing.get(fullKey);
    if (existing && existing.hits > 0) existing.hits -= 1;
  }

  async resetKey(key: string): Promise<void> {
    this.backing.delete(`${this.prefix}${key}`);
  }
}

describe('P0-5F — Redis Rate-Limit Store Wiring, Fail-Fast & Multi-Instance Unit Tests', () => {
  afterEach(async () => {
    registerDistributedRateLimitStore(null);
    await closeRateLimitStore();
  });

  it('Uses explicit memory fallback in dev/test when REDIS_URL is unset and refuses silent fallback when requireRedis=true', async () => {
    const devInit = await initializeRateLimitStore({ redisUrl: '', requireRedis: false });
    expect(devInit).toEqual({ mode: 'memory', redisConnected: false });
    expect(getRateLimitStoreMode().mode).toBe('memory');

    await expect(
      initializeRateLimitStore({ redisUrl: '', requireRedis: true })
    ).rejects.toThrow(/REDIS_URL/i);
  });

  it('Redacts Redis credentials from log messages and error strings', () => {
    const raw = 'Error connecting to rediss://default:MySecretPass123@redis.example.com:6379/0';
    const sanitized = sanitizeRedisLogText(raw);
    expect(sanitized).not.toContain('MySecretPass123');
    expect(sanitized).toContain('rediss://[REDACTED]@redis.example.com:6379/0');
  });

  it('Shares rate limits across two independent Express instances, respects TTL expiry, and fails closed (503) on store outage', async () => {
    const sharedBacking = new Map<string, { hits: number; resetAt: number }>();
    const createdStores: SharedUnitStore[] = [];

    registerDistributedRateLimitStore(
      (prefix) => {
        const s = new SharedUnitStore(sharedBacking, prefix);
        createdStores.push(s);
        return s;
      },
      { authMax: 3, authWindowMs: 250, globalMax: 100, globalWindowMs: 60_000 }
    );

    expect(getRateLimitStoreMode().mode).toBe('external_store');

    const appA = createApp();
    const appB = createApp();

    // Send 3 requests split across two separate Express instances (appA + appB)
    const r1 = await request(appA).post('/api/v1/auth/request-otp').send({ phoneNumber: '123', purpose: 'login' });
    const r2 = await request(appB).post('/api/v1/auth/request-otp').send({ phoneNumber: '123', purpose: 'login' });
    const r3 = await request(appA).post('/api/v1/auth/request-otp').send({ phoneNumber: '123', purpose: 'login' });
    expect(r1.status).toBe(400);
    expect(r2.status).toBe(400);
    expect(r3.status).toBe(400);

    // 4th request on appB MUST be rate-limited (429) because counter is shared
    const r4 = await request(appB).post('/api/v1/auth/request-otp').send({ phoneNumber: '123', purpose: 'login' });
    expect(r4.status).toBe(429);
    expect(r4.body.error.code).toBe('AUTH_RATE_LIMITED');

    // Wait for TTL expiry window (250ms) and verify counter resets
    await new Promise((resolve) => setTimeout(resolve, 300));
    const rAfterExpiry = await request(appA)
      .post('/api/v1/auth/request-otp')
      .send({ phoneNumber: '123', purpose: 'login' });
    expect(rAfterExpiry.status).toBe(400);

    // Simulate store outage -> fails closed with 503 RATE_LIMIT_STORE_UNAVAILABLE (never leaks credentials)
    for (const s of createdStores) s.failNext = true;
    const rOutage = await request(appB)
      .post('/api/v1/auth/request-otp')
      .send({ phoneNumber: '123', purpose: 'login' });
    expect(rOutage.status).toBe(503);
    expect(rOutage.body.error.code).toBe('RATE_LIMIT_STORE_UNAVAILABLE');
    expect(JSON.stringify(rOutage.body)).not.toContain('supersecret');
  });
});

/**
 * Live Redis integration verification.
 * Runs ONLY when REDIS_URL points to a real reachable Redis server; honestly skipped otherwise.
 */
const LIVE_REDIS_URL = process.env.REDIS_URL || '';
const describeRealRedis = LIVE_REDIS_URL ? describe : describe.skip;

describeRealRedis('P0-5F — Live Redis Distributed Rate-Limit Integration Tests', () => {
  afterEach(async () => {
    await closeRateLimitStore();
  });

  it('Shares atomic counters across two backend instances, handles concurrency, and resets on TTL expiry using real Redis', async () => {
    const init = await initializeRateLimitStore({
      redisUrl: LIVE_REDIS_URL,
      requireRedis: true,
      overrides: { authMax: 4, authWindowMs: 1200, globalMax: 1000, globalWindowMs: 60_000 },
    });
    expect(init).toEqual({ mode: 'redis', redisConnected: true });

    const appA = createApp();
    const appB = createApp();

    // Concurrent burst of 6 requests split evenly across Instance A and Instance B
    const results = await Promise.all([
      request(appA).post('/api/v1/auth/request-otp').send({ phoneNumber: '123', purpose: 'login' }),
      request(appB).post('/api/v1/auth/request-otp').send({ phoneNumber: '123', purpose: 'login' }),
      request(appA).post('/api/v1/auth/request-otp').send({ phoneNumber: '123', purpose: 'login' }),
      request(appB).post('/api/v1/auth/request-otp').send({ phoneNumber: '123', purpose: 'login' }),
      request(appA).post('/api/v1/auth/request-otp').send({ phoneNumber: '123', purpose: 'login' }),
      request(appB).post('/api/v1/auth/request-otp').send({ phoneNumber: '123', purpose: 'login' }),
    ]);

    const allowed = results.filter((r) => r.status === 400);
    const limited = results.filter((r) => r.status === 429);
    expect(allowed).toHaveLength(4);
    expect(limited).toHaveLength(2);

    // Wait past Redis PEXPIRE window and confirm counter resets cleanly
    await new Promise((resolve) => setTimeout(resolve, 1400));
    const afterExpiry = await request(appB)
      .post('/api/v1/auth/request-otp')
      .send({ phoneNumber: '123', purpose: 'login' });
    expect(afterExpiry.status).toBe(400);
  }, 20_000);
});
