export interface RateLimitCheckResult {
  allowed: boolean;
  scope?: 'ip' | 'event';
  retryAfterSeconds?: number;
}

interface CounterBucket {
  count: number;
  resetAtMs: number;
}

/**
 * Limitador de taxa por janela fixa com controle duplo por IP e por evento.
 */
export class GuestRateLimiter {
  private readonly ipBuckets = new Map<string, CounterBucket>();
  private readonly eventBuckets = new Map<string, CounterBucket>();
  private readonly maxPerIp: number;
  private readonly maxPerEvent: number;
  private readonly windowMs: number;

  constructor(options?: {
    maxPerIp?: number;
    maxPerEvent?: number;
    windowSeconds?: number;
  }) {
    this.maxPerIp =
      options?.maxPerIp ?? (Number(process.env.GUEST_RATE_LIMIT_IP_MAX) || 15);
    this.maxPerEvent =
      options?.maxPerEvent ?? (Number(process.env.GUEST_RATE_LIMIT_EVENT_MAX) || 120);
    const windowSeconds =
      options?.windowSeconds ?? (Number(process.env.GUEST_RATE_LIMIT_WINDOW_SECONDS) || 60);
    this.windowMs = windowSeconds * 1000;
  }

  checkAndConsume(params: { ip: string; eventId: string; nowMs?: number }): RateLimitCheckResult {
    const now = params.nowMs ?? Date.now();
    const ipKey = `ip:${params.ip}`;
    const eventKey = `event:${params.eventId}`;

    const ipCheck = this.peekBucket(this.ipBuckets, ipKey, this.maxPerIp, now);
    if (!ipCheck.allowed) {
      return {
        allowed: false,
        scope: 'ip',
        retryAfterSeconds: ipCheck.retryAfterSeconds,
      };
    }

    const eventCheck = this.peekBucket(this.eventBuckets, eventKey, this.maxPerEvent, now);
    if (!eventCheck.allowed) {
      return {
        allowed: false,
        scope: 'event',
        retryAfterSeconds: eventCheck.retryAfterSeconds,
      };
    }

    this.incrementBucket(this.ipBuckets, ipKey, now);
    this.incrementBucket(this.eventBuckets, eventKey, now);

    return { allowed: true };
  }

  private peekBucket(
    map: Map<string, CounterBucket>,
    key: string,
    max: number,
    now: number,
  ): { allowed: boolean; retryAfterSeconds?: number } {
    const bucket = map.get(key);
    if (!bucket || bucket.resetAtMs <= now) {
      return { allowed: true };
    }
    if (bucket.count >= max) {
      return {
        allowed: false,
        retryAfterSeconds: Math.max(1, Math.ceil((bucket.resetAtMs - now) / 1000)),
      };
    }
    return { allowed: true };
  }

  private incrementBucket(map: Map<string, CounterBucket>, key: string, now: number): void {
    const bucket = map.get(key);
    if (!bucket || bucket.resetAtMs <= now) {
      map.set(key, { count: 1, resetAtMs: now + this.windowMs });
      return;
    }
    bucket.count += 1;
  }
}
