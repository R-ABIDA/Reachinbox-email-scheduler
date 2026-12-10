import { getRedisClient } from '../config/redis';
import { prisma } from '../config/prisma';
import { logger } from '../config/logger';

/**
 * Atomic Lua script enforcing:
 * 1. Idempotent per-attempt reservation (prevents duplicate reservation across concurrent workers)
 * 2. Hourly sending quota (fixed UTC hour bucket)
 * 3. Minimum delay between SMTP attempts
 *
 * KEYS[1]: hourly counter key (e.g. reachinbox:rl:hour:<userId>:<YYYYMMDDHH>)
 * KEYS[2]: last attempt timestamp key (e.g. reachinbox:rl:last:<userId>)
 * KEYS[3]: attempt reservation key (e.g. reachinbox:rl:res:<emailId>:<attemptNumber>)
 *
 * ARGV[1]: hourlyLimit (integer)
 * ARGV[2]: minDelayMs (integer)
 * ARGV[3]: nowMs (integer)
 * ARGV[4]: nextHourDelayMs (integer)
 * ARGV[5]: reservationTtlSeconds (integer)
 *
 * Returns: [allowed (1|0), reason, currentCount, retryDelayMs]
 */
const RESERVE_SLOT_LUA = `
local hourKey = KEYS[1]
local lastKey = KEYS[2]
local resKey = KEYS[3]

local hourlyLimit = tonumber(ARGV[1])
local minDelayMs = tonumber(ARGV[2])
local nowMs = tonumber(ARGV[3])
local nextHourDelayMs = tonumber(ARGV[4])
local resTtl = tonumber(ARGV[5])

-- 1. Prevent duplicate reservation for the same email attempt
local reserved = redis.call('SET', resKey, tostring(nowMs), 'NX', 'EX', resTtl)
if not reserved then
  local cnt = tonumber(redis.call('GET', hourKey) or '0')
  return {0, 'DUPLICATE_RESERVATION', cnt, 5000}
end

-- 2. Enforce hourly quota
local currentCount = tonumber(redis.call('GET', hourKey) or '0')
if currentCount >= hourlyLimit then
  redis.call('DEL', resKey)
  return {0, 'HOURLY_LIMIT', currentCount, nextHourDelayMs}
end

-- 3. Enforce minimum delay between consecutive SMTP attempts
local lastMs = tonumber(redis.call('GET', lastKey) or '0')
if lastMs > 0 and (nowMs - lastMs) < minDelayMs then
  redis.call('DEL', resKey)
  local remainingMs = minDelayMs - (nowMs - lastMs)
  return {0, 'MIN_DELAY', currentCount, remainingMs}
end

-- 4. Atomically reserve sending capacity
local newCount = redis.call('INCR', hourKey)
if newCount == 1 then
  redis.call('EXPIRE', hourKey, 7200)
end
local lastTtlMs = math.max(minDelayMs * 2, 60000)
redis.call('SET', lastKey, tostring(nowMs), 'PX', lastTtlMs)

return {1, 'ALLOWED', newCount, 0}
`;

export interface RateLimitReservationResult {
  allowed: boolean;
  reason: 'ALLOWED' | 'HOURLY_LIMIT' | 'MIN_DELAY' | 'DUPLICATE_RESERVATION';
  currentCount: number;
  retryDelayMs: number;
  windowKey: string;
}

export function getUtcHourWindowKey(date = new Date()): string {
  const y = date.getUTCFullYear();
  const m = String(date.getUTCMonth() + 1).padStart(2, '0');
  const d = String(date.getUTCDate()).padStart(2, '0');
  const h = String(date.getUTCHours()).padStart(2, '0');
  return `${y}${m}${d}${h}`;
}

export function msUntilNextUtcHour(date = new Date()): number {
  const nextHour = Date.UTC(
    date.getUTCFullYear(),
    date.getUTCMonth(),
    date.getUTCDate(),
    date.getUTCHours() + 1,
    0,
    1,
    0
  );
  return Math.max(1000, nextHour - date.getTime());
}

export class RateLimiterService {
  async reserveSendingSlot(params: {
    userId: string;
    scopeKey?: string;
    emailId: string;
    attemptNumber: number;
    hourlyLimit: number;
    delaySeconds: number;
    now?: Date;
  }): Promise<RateLimitReservationResult> {
    const now = params.now ?? new Date();
    const nowMs = now.getTime();
    const windowKey = getUtcHourWindowKey(now);
    const nextHourDelayMs = msUntilNextUtcHour(now);
    const minDelayMs = Math.max(0, params.delaySeconds) * 1000;
    const scope = params.scopeKey || params.userId;

    const hourKey = `reachinbox:rl:hour:${scope}:${windowKey}`;
    const lastKey = `reachinbox:rl:last:${scope}`;
    const resKey = `reachinbox:rl:res:${params.emailId}:${params.attemptNumber}`;

    const redis = getRedisClient();
    const result = (await redis.eval(
      RESERVE_SLOT_LUA,
      3,
      hourKey,
      lastKey,
      resKey,
      String(params.hourlyLimit),
      String(minDelayMs),
      String(nowMs),
      String(nextHourDelayMs),
      '180'
    )) as [number, string, number, number];

    const allowed = Number(result[0]) === 1;
    const reason = result[1] as RateLimitReservationResult['reason'];
    const currentCount = Number(result[2]);
    const retryDelayMs = Number(result[3]);

    return {
      allowed,
      reason,
      currentCount,
      retryDelayMs,
      windowKey,
    };
  }

  async releaseAttemptReservation(emailId: string, attemptNumber: number): Promise<void> {
    const redis = getRedisClient();
    await redis.del(`reachinbox:rl:res:${emailId}:${attemptNumber}`);
  }

  async recordRateLimitEvent(params: {
    userId: string;
    campaignId?: string;
    emailId?: string;
    eventType: 'HOURLY_LIMIT_REACHED' | 'MIN_DELAY_DEFERRED' | 'SLACK_ALERT_SENT' | 'SLACK_ALERT_FAILED';
    windowKey: string;
    limitValue: number;
    currentCount: number;
    deferredUntil?: Date;
    details?: string;
  }): Promise<void> {
    try {
      await prisma.rateLimitEvent.create({
        data: {
          userId: params.userId,
          campaignId: params.campaignId ?? null,
          emailId: params.emailId ?? null,
          eventType: params.eventType,
          windowKey: params.windowKey,
          limitValue: params.limitValue,
          currentCount: params.currentCount,
          deferredUntil: params.deferredUntil ?? null,
          details: params.details ?? null,
        },
      });
    } catch (err) {
      logger.warn('Failed to persist RateLimitEvent', {
        error: err instanceof Error ? err.message : String(err),
      });
    }
  }
}

export const rateLimiterService = new RateLimiterService();

