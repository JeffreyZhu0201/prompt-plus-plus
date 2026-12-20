import { describe, expect, it } from 'vitest';

import { TokenBucket, consumeLoginAttempt, resetLoginRateLimiter } from '@/lib/auth/rate-limit';

describe('TokenBucket（PLAN §5.1 登录限流）', () => {
  it('容量 10：前 10 次放行，第 11 次拒绝并给出 Retry-After', () => {
    const now = 0;
    const bucket = new TokenBucket({ capacity: 10, windowMs: 600_000, now: () => now });

    for (let attempt = 1; attempt <= 10; attempt += 1) {
      expect(bucket.consume('ip|a@b.c').allowed).toBe(true);
    }
    const denied = bucket.consume('ip|a@b.c');
    expect(denied.allowed).toBe(false);
    expect(denied.retryAfterSeconds).toBe(60);
  });

  it('连续补充：每 60 秒恢复 1 个令牌', () => {
    let now = 0;
    const bucket = new TokenBucket({ capacity: 10, windowMs: 600_000, now: () => now });
    for (let attempt = 0; attempt < 10; attempt += 1) bucket.consume('k');
    expect(bucket.consume('k').allowed).toBe(false);

    now = 60_000;
    expect(bucket.consume('k').allowed).toBe(true);
    expect(bucket.consume('k').allowed).toBe(false);
  });

  it('不同 key 互不影响', () => {
    const bucket = new TokenBucket({ capacity: 1, windowMs: 600_000, now: () => 0 });
    expect(bucket.consume('a').allowed).toBe(true);
    expect(bucket.consume('a').allowed).toBe(false);
    expect(bucket.consume('b').allowed).toBe(true);
  });

  it('reset 清空单个桶', () => {
    const bucket = new TokenBucket({ capacity: 1, windowMs: 600_000, now: () => 0 });
    bucket.consume('a');
    expect(bucket.consume('a').allowed).toBe(false);
    bucket.reset('a');
    expect(bucket.consume('a').allowed).toBe(true);
  });

  it('登录限流全局单例可重置，key 归一化邮箱', () => {
    resetLoginRateLimiter();
    for (let attempt = 0; attempt < 10; attempt += 1) {
      expect(consumeLoginAttempt('1.2.3.4', 'User@Example.COM').allowed).toBe(true);
    }
    expect(consumeLoginAttempt('1.2.3.4', ' user@example.com ').allowed).toBe(false);
    resetLoginRateLimiter();
    expect(consumeLoginAttempt('1.2.3.4', 'user@example.com').allowed).toBe(true);
  });

  it('RATE_LIMIT_DISABLED=1 时直接放行', () => {
    resetLoginRateLimiter();
    process.env.RATE_LIMIT_DISABLED = '1';
    try {
      expect(consumeLoginAttempt('ip', 'a@b.c').allowed).toBe(true);
    } finally {
      process.env.RATE_LIMIT_DISABLED = '0';
      resetLoginRateLimiter();
    }
  });
});
