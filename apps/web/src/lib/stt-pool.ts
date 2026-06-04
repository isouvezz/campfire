/**
 * STT 도커 풀 슬롯 관리 (docs/stt-pipeline.md § 5.3 참조).
 *
 * 데이터 모델 — Redis:
 *   stt:pool                    JSON 배열 (env STT_DAGLO_POOL 기반 seed)
 *   stt:slots:{dagloId}         SET<classId>
 *   stt:assignment:{classId}    string (sticky dagloId, TTL 24h)
 *   stt:status:{dagloId}        string ('up' | 'down', default up)
 *   stt:segment-seq:{classId}   INCR counter
 *   stt:session-token:{token}   HASH { classId, dagloId, segmentSeq, expiresAt }
 *
 * 풀 인스턴스는 env로 정의되고, 서버 부팅 시 Redis stt:pool 에 seed.
 * runtime 상태(up/down)는 별도 키. 풀 정의 자체는 재배포로만 변경.
 */

import { createHash, randomBytes } from 'node:crypto';
import { createClient, type RedisClientType } from 'redis';
import { env } from './env';
import { computeDesiredCount, applyScaleDownGuard } from './stt-autoscale';

export interface DagloInstance {
  id: string;
  url: string;
  maxSlots: number;
}

export interface DagloInstanceRuntime extends DagloInstance {
  status: 'up' | 'down';
  slotsUsed: number;
  slotsFree: number;
}

export interface SlotAllocation {
  dagloId: string;
  url: string;
  sessionToken: string;
  segmentSeq: number;
  expiresAt: number;
}

export type AllocationError =
  | { code: 'STT_DISABLED'; message: string }
  | { code: 'POOL_EMPTY'; message: string }
  | { code: 'POOL_FULL'; message: string; retryAfterSec: number }
  | { code: 'INTERNAL'; message: string };

const POOL_KEY = 'stt:pool';
const ASSIGNMENT_TTL_SEC = 86_400; // 24h
const SESSION_TOKEN_TTL_SEC = 43_200; // 12h
const ASSIGNMENT_KEY = (classId: string): string => `stt:assignment:${classId}`;
const SLOTS_KEY = (dagloId: string): string => `stt:slots:${dagloId}`;
const STATUS_KEY = (dagloId: string): string => `stt:status:${dagloId}`;
const SEG_SEQ_KEY = (classId: string): string => `stt:segment-seq:${classId}`;
const TOKEN_KEY = (token: string): string => `stt:session-token:${token}`;

/**
 * Lua: 슬롯이 여유 있으면 SADD, 가득 차 있으면 0 반환.
 * 같은 classId가 이미 들어 있으면 1 (멱등).
 */
const LUA_ATOMIC_ADD = `
local count = redis.call('SCARD', KEYS[1])
local maxSlots = tonumber(ARGV[2])
if redis.call('SISMEMBER', KEYS[1], ARGV[1]) == 1 then
  return 1
end
if count < maxSlots then
  redis.call('SADD', KEYS[1], ARGV[1])
  return 1
end
return 0
`;

let cachedClient: Promise<RedisClientType> | null = null;

async function getClient(): Promise<RedisClientType> {
  if (cachedClient) return cachedClient;
  const create = async (): Promise<RedisClientType> => {
    const client: RedisClientType = createClient({ url: env.redis.url });
    client.on('error', (err: Error) => {
      console.error('[stt-pool] redis error:', err.message);
      cachedClient = null;
    });
    client.on('end', () => {
      cachedClient = null;
    });
    await client.connect();
    return client;
  };
  cachedClient = create().catch((err: unknown) => {
    cachedClient = null;
    throw err;
  });
  return cachedClient;
}

/** test-only: cached client 초기화. */
export function _resetForTests(): void {
  cachedClient = null;
}

/** env STT_DAGLO_POOL 파싱. */
export function parsePoolFromEnv(): DagloInstance[] {
  const raw = env.stt.dagloPool.trim();
  if (raw === '' || raw === '[]') return [];
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    const out: DagloInstance[] = [];
    for (const item of parsed) {
      if (typeof item !== 'object' || item === null) continue;
      const obj = item as Record<string, unknown>;
      const id = typeof obj['id'] === 'string' ? obj['id'] : null;
      const url = typeof obj['url'] === 'string' ? obj['url'] : null;
      const maxSlots = typeof obj['maxSlots'] === 'number' ? obj['maxSlots'] : 3;
      if (id && url && maxSlots > 0) out.push({ id, url, maxSlots });
    }
    return out;
  } catch (err) {
    console.error('[stt-pool] STT_DAGLO_POOL parse failed:', err);
    return [];
  }
}

/**
 * 부팅 시 env 풀 정의를 Redis에 seed.
 * 이미 같은 내용이면 no-op.
 */
export async function seedPool(): Promise<DagloInstance[]> {
  const pool = parsePoolFromEnv();
  const client = await getClient();
  await client.set(POOL_KEY, JSON.stringify(pool));
  return pool;
}

/** Redis에서 풀 정의 조회 (없으면 env에서 다시 seed). */
export async function getPool(): Promise<DagloInstance[]> {
  const client = await getClient();
  const raw = await client.get(POOL_KEY);
  if (!raw) return seedPool();
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!Array.isArray(parsed)) return seedPool();
    return parsed as DagloInstance[];
  } catch {
    return seedPool();
  }
}

/** 인스턴스 상태 (default 'up'). */
async function getStatus(client: RedisClientType, dagloId: string): Promise<'up' | 'down'> {
  const v = await client.get(STATUS_KEY(dagloId));
  return v === 'down' ? 'down' : 'up';
}

export async function markDagloDown(dagloId: string): Promise<void> {
  const client = await getClient();
  await client.set(STATUS_KEY(dagloId), 'down');
}

export async function markDagloUp(dagloId: string): Promise<void> {
  const client = await getClient();
  await client.set(STATUS_KEY(dagloId), 'up');
}

/** 풀 전체 runtime 상태 조회 (관리자 API용). */
export async function getPoolStatus(): Promise<DagloInstanceRuntime[]> {
  const client = await getClient();
  const pool = await getPool();
  const out: DagloInstanceRuntime[] = [];
  for (const inst of pool) {
    const [status, slotsUsed] = await Promise.all([
      getStatus(client, inst.id),
      client.sCard(SLOTS_KEY(inst.id)),
    ]);
    out.push({
      ...inst,
      status,
      slotsUsed,
      slotsFree: Math.max(0, inst.maxSlots - slotsUsed),
    });
  }
  return out;
}

/**
 * 슬롯 할당. sticky affinity 우선, 그 다음 free slot 가장 많은 인스턴스.
 * Lua atomic 으로 race 방지.
 */
export async function allocateSlot(args: {
  classId: string;
  isFailover?: boolean;
  excludeDagloId?: string;
}): Promise<{ ok: true; allocation: SlotAllocation } | { ok: false; error: AllocationError }> {
  if (env.stt.enabled !== 'true') {
    return { ok: false, error: { code: 'STT_DISABLED', message: 'STT_ENABLED=false' } };
  }

  const client = await getClient();
  const pool = await getPool();
  if (pool.length === 0) {
    return { ok: false, error: { code: 'POOL_EMPTY', message: 'Daglo pool not configured' } };
  }

  // failover면 기존 매핑 무시하고 새 인스턴스로
  if (args.isFailover) {
    await client.del(ASSIGNMENT_KEY(args.classId));
  }

  // 후보 수집 — exclude된 daglo는 제외. 단 그 결과가 비면(제외 대상이 유일한 up 인스턴스였음)
  // exclude를 무시하고 다시 수집한다. 풀이 1대인 환경에서 failover/재연결이 자기 자신을
  // 제외하다 candidates 0 → POOL_FULL로 막히는 것을 방지하는 안전망.
  const collect = async (excludeId: string | undefined): Promise<DagloInstanceRuntime[]> => {
    const list: DagloInstanceRuntime[] = [];
    for (const inst of pool) {
      if (excludeId && inst.id === excludeId) continue;
      const status = await getStatus(client, inst.id);
      if (status !== 'up') continue;
      const slotsUsed = await client.sCard(SLOTS_KEY(inst.id));
      list.push({
        ...inst,
        status,
        slotsUsed,
        slotsFree: Math.max(0, inst.maxSlots - slotsUsed),
      });
    }
    return list;
  };

  let candidates = await collect(args.excludeDagloId);
  if (candidates.length === 0 && args.excludeDagloId) {
    candidates = await collect(undefined);
  }

  // sticky 우선
  const stickyId = await client.get(ASSIGNMENT_KEY(args.classId));
  candidates.sort((a, b) => {
    if (stickyId) {
      if (a.id === stickyId) return -1;
      if (b.id === stickyId) return 1;
    }
    return b.slotsFree - a.slotsFree;
  });

  for (const inst of candidates) {
    const result = (await client.eval(LUA_ATOMIC_ADD, {
      keys: [SLOTS_KEY(inst.id)],
      arguments: [args.classId, String(inst.maxSlots)],
    })) as number;
    if (result === 1) {
      // sticky 갱신
      await client.set(ASSIGNMENT_KEY(args.classId), inst.id, { EX: ASSIGNMENT_TTL_SEC });
      const segmentSeq = await nextSegmentSeq(client, args.classId, !!args.isFailover);
      const sessionToken = await createSessionToken(client, {
        classId: args.classId,
        dagloId: inst.id,
        segmentSeq,
      });
      return {
        ok: true,
        allocation: {
          dagloId: inst.id,
          url: inst.url,
          sessionToken,
          segmentSeq,
          expiresAt: Date.now() + SESSION_TOKEN_TTL_SEC * 1000,
        },
      };
    }
  }

  return {
    ok: false,
    error: { code: 'POOL_FULL', message: 'All Daglo instances at capacity', retryAfterSec: 5 },
  };
}

/** 슬롯 회수. webhook 또는 명시적 호출. */
export async function releaseSlot(classId: string, dagloId?: string): Promise<void> {
  const client = await getClient();
  const targetId = dagloId ?? (await client.get(ASSIGNMENT_KEY(classId)));
  if (!targetId) return;
  await client.sRem(SLOTS_KEY(targetId), classId);
  // assignment는 stick affinity로 24h 유지. failover/명시 회수는 별도.
}

/** failover 시 segment_seq +1, 그 외엔 기존 값 또는 1. */
async function nextSegmentSeq(
  client: RedisClientType,
  classId: string,
  bump: boolean,
): Promise<number> {
  const key = SEG_SEQ_KEY(classId);
  if (bump) {
    const v = await client.incr(key);
    await client.expire(key, ASSIGNMENT_TTL_SEC);
    return v;
  }
  const current = await client.get(key);
  if (current) return Number(current);
  await client.set(key, '1', { EX: ASSIGNMENT_TTL_SEC });
  return 1;
}

async function createSessionToken(
  client: RedisClientType,
  data: { classId: string; dagloId: string; segmentSeq: number },
): Promise<string> {
  const token = randomBytes(24).toString('hex');
  await client.hSet(TOKEN_KEY(token), {
    classId: data.classId,
    dagloId: data.dagloId,
    segmentSeq: String(data.segmentSeq),
    issuedAt: String(Date.now()),
  });
  await client.expire(TOKEN_KEY(token), SESSION_TOKEN_TTL_SEC);
  return token;
}

export interface VerifiedSessionToken {
  classId: string;
  dagloId: string;
  segmentSeq: number;
  issuedAt: number;
}

/** Daglo가 Campfire callback 호출 시 또는 WS 핸드셰이크 검증. */
export async function verifySessionToken(token: string): Promise<VerifiedSessionToken | null> {
  if (!token || typeof token !== 'string') return null;
  const client = await getClient();
  const data = await client.hGetAll(TOKEN_KEY(token));
  if (!data || !data['classId']) return null;
  return {
    classId: data['classId'],
    dagloId: data['dagloId'] ?? '',
    segmentSeq: Number(data['segmentSeq'] ?? '1'),
    issuedAt: Number(data['issuedAt'] ?? '0'),
  };
}

/**
 * Daglo → Campfire callback HMAC 검증.
 * STT_CALLBACK_SECRET 미설정이면 fail-open (PoC 단계).
 */
export function verifyCallbackSignature(rawBody: string, signature: string | null): boolean {
  const secret = env.stt.callbackSecret;
  if (secret === '') {
    if (env.isProduction) {
      console.warn('[stt-pool] STT_CALLBACK_SECRET unset in production — rejecting');
      return false;
    }
    return true; // dev fail-open
  }
  if (!signature) return false;
  const expected = createHash('sha256').update(`${secret}:${rawBody}`).digest('hex');
  return expected === signature;
}

const AUTOSCALE_DESIRED_KEY = 'stt:autoscale:desired'; // JSON string[] — 마지막 희망 running 집합
const AUTOSCALE_CHANGED_KEY = 'stt:autoscale:changed-at'; // epoch ms (running 집합 마지막 변경)

/** env 숫자 파싱 헬퍼 (NaN/음수 방어). */
function envInt(raw: string, fallback: number): number {
  const n = Number(raw);
  return Number.isFinite(n) && n >= 0 ? Math.floor(n) : fallback;
}

/**
 * autoscale ON일 때 베이스(첫 인스턴스) 외 나머지를 'down'으로 시드 (멱등, NX).
 * 이미 status 키가 있으면 건드리지 않음.
 */
export async function seedAutoscaleStatuses(): Promise<void> {
  if (env.stt.autoscaleEnabled !== 'true') return;
  const client = await getClient();
  const pool = await getPool();
  for (const inst of pool.slice(1)) {
    await client.set(STATUS_KEY(inst.id), 'down', { NX: true });
  }
}

export interface ScaleTarget {
  enabled: boolean;
  /** 가동해야 할 daglo id 집합(순서 보존). enabled=false면 null(리코실러 no-op). */
  running: string[] | null;
  desiredCount: number;
  activeClasses: number;
}

/**
 * 리코실러가 폴링할 희망상태를 live 슬롯 사용량으로 계산.
 * allocateSlot 핫패스를 건드리지 않기 위해 폴링 시점에 산출한다.
 */
export async function computeScaleTarget(): Promise<ScaleTarget> {
  if (env.stt.autoscaleEnabled !== 'true') {
    return { enabled: false, running: null, desiredCount: 0, activeClasses: 0 };
  }
  await seedAutoscaleStatuses();
  const client = await getClient();
  const pool = await getPool();
  const orderedIds = pool.map((p) => p.id);

  let activeClasses = 0;
  let busyContainerCount = 0;
  let currentRunningCount = 0;
  for (const inst of pool) {
    const used = await client.sCard(SLOTS_KEY(inst.id));
    activeClasses += used;
    if (used > 0) busyContainerCount += 1;
    if ((await getStatus(client, inst.id)) === 'up') currentRunningCount += 1;
  }

  const slotsPerContainer = envInt(env.stt.slotsPerContainer, 3);
  const maxContainers = Math.min(envInt(env.stt.maxContainers, 4), orderedIds.length);
  const warmSpareSlots =
    env.stt.warmSpareSlots.trim() === ''
      ? slotsPerContainer
      : envInt(env.stt.warmSpareSlots, slotsPerContainer);
  const cooldownMs = envInt(env.stt.scaledownCooldownSec, 600) * 1000;

  const proposed = computeDesiredCount({
    activeClasses,
    slotsPerContainer,
    maxContainers,
    warmSpareSlots,
  });

  const changedAtRaw = await client.get(AUTOSCALE_CHANGED_KEY);
  const changedAt = changedAtRaw ? Number(changedAtRaw) : 0;
  const now = Date.now();
  const allowed = applyScaleDownGuard({
    proposedCount: proposed,
    currentRunningCount: Math.max(1, currentRunningCount),
    busyContainerCount,
    msSinceLastChange: changedAt === 0 ? Number.MAX_SAFE_INTEGER : now - changedAt,
    cooldownMs,
  });

  const running = orderedIds.slice(0, allowed);

  // running 집합이 바뀌었으면 변경 시각 갱신 (쿨다운 기준점).
  const prev = await client.get(AUTOSCALE_DESIRED_KEY);
  const next = JSON.stringify(running);
  if (prev !== next) {
    await client.set(AUTOSCALE_DESIRED_KEY, next);
    await client.set(AUTOSCALE_CHANGED_KEY, String(now));
  }

  return { enabled: true, running, desiredCount: allowed, activeClasses };
}
