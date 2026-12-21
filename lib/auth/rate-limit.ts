import { LIMITS } from '@/lib/limits';

/**
 * 单实例内存令牌桶（PLAN §5.1 / §9.2）。
 *
 * 登录：容量 10，窗口 10 分钟，按（IP + 邮箱）计；连续 10 次后
 * 第 11 次返回 429 与 Retry-After（到下一个 token 的秒数）。
 * 纯时间计算，时钟可注入，便于单测；M4 可替换为 Redis。
 */

export type RateLimitResult = {
  allowed: boolean;
  retryAfterSeconds: number;
  remaining: number;
};

type Bucket = { tokens: number; updatedAt: number };

export type TokenBucketOptions = {
  capacity: number;
  windowMs: number;
  now?: () => number;
};

export class TokenBucket {
  private readonly capacity: number;
  private readonly windowMs: number;
  private readonly now: () => number;
  private readonly buckets = new Map<string, Bucket>();

  constructor(options: TokenBucketOptions) {
    this.capacity = options.capacity;
    this.windowMs = options.windowMs;
    this.now = options.now ?? Date.now;
  }

  private refill(bucket: Bucket, at: number): void {
    const elapsed = Math.max(0, at - bucket.updatedAt);
    const rate = this.capacity / this.windowMs;
    bucket.tokens = Math.min(this.capacity, bucket.tokens + elapsed * rate);
    bucket.updatedAt = at;
  }

  consume(key: string): RateLimitResult {
    const at = this.now();
    let bucket = this.buckets.get(key);
    if (!bucket) {
      bucket = { tokens: this.capacity, updatedAt: at };
      this.buckets.set(key, bucket);
    }
    this.refill(bucket, at);

    this.sweepIfNeeded(at);

    if (bucket.tokens >= 1) {
      bucket.tokens -= 1;
      return { allowed: true, retryAfterSeconds: 0, remaining: Math.floor(bucket.tokens) };
    }
    const rate = this.capacity / this.windowMs;
    const secondsToNextToken = (1 - bucket.tokens) / rate;
    return {
      allowed: false,
      retryAfterSeconds: Math.max(1, Math.ceil(secondsToNextToken / 1000)),
      remaining: 0,
    };
  }

  reset(key: string): void {
    this.buckets.delete(key);
  }

  private sweepIfNeeded(at: number): void {
    if (this.buckets.size <= 10_000) return;
    for (const [key, bucket] of this.buckets) {
      if (bucket.tokens >= this.capacity && at - bucket.updatedAt > this.windowMs) {
        this.buckets.delete(key);
      }
    }
  }
}

type LoginLimiterGlobal = {
  __loginRateLimiter?: TokenBucket;
};

const globalForLimiter = globalThis as typeof globalThis & LoginLimiterGlobal;

export function getLoginRateLimiter(): TokenBucket {
  globalForLimiter.__loginRateLimiter ??= new TokenBucket({
    capacity: LIMITS.loginAttempts,
    windowMs: LIMITS.loginWindowMs,
  });
  return globalForLimiter.__loginRateLimiter;
}

export function resetLoginRateLimiter(): void {
  globalForLimiter.__loginRateLimiter = undefined;
}

export function isRateLimitDisabled(): boolean {
  return process.env.RATE_LIMIT_DISABLED === '1';
}

export function loginRateLimitKey(ip: string, email: string): string {
  return `${ip}|${email.trim().toLowerCase()}`;
}

export function consumeLoginAttempt(ip: string, email: string): RateLimitResult {
  if (isRateLimitDisabled()) {
    return { allowed: true, retryAfterSeconds: 0, remaining: LIMITS.loginAttempts };
  }
  return getLoginRateLimiter().consume(loginRateLimitKey(ip, email));
}

type CopyLimiterGlobal = {
  __copyRateLimiter?: TokenBucket;
};

const globalForCopyLimiter = globalThis as typeof globalThis & CopyLimiterGlobal;

/** 复制建档限流（PLAN §5.1）：20 次 / 分钟 / 用户。 */
export function consumeCopyAttempt(userId: string): RateLimitResult {
  if (isRateLimitDisabled()) {
    return { allowed: true, retryAfterSeconds: 0, remaining: LIMITS.copyAttempts };
  }
  globalForCopyLimiter.__copyRateLimiter ??= new TokenBucket({
    capacity: LIMITS.copyAttempts,
    windowMs: LIMITS.copyWindowMs,
  });
  return globalForCopyLimiter.__copyRateLimiter.consume(userId);
}

export function resetCopyRateLimiter(): void {
  globalForCopyLimiter.__copyRateLimiter = undefined;
}
