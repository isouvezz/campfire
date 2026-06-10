/**
 * STT 슬롯 분산 관찰 스크립트 (handoff 검증 도구).
 *
 * 목적: "서로 다른 코스를 막 붙이면 daglo-1 → 2 → … → 9 로 차례대로 분산되는가?"를
 *       실제 allocateSlot() 코드를 그대로 호출해 redis stt:slots:* 분포로 관찰한다.
 *       (scripts/stt-loadtest/load.mjs 는 daglo 컨테이너에 직접 붙어 컨테이너당 처리한계 S를
 *        재는 도구라 슬롯 분산 로직 allocateSlot 을 건너뛴다 — 이 스크립트가 그 빈칸을 채운다.)
 *
 * 검증 포인트:
 *   1) 분산   — 서로 다른 classId N개 → 빈 슬롯 최다 우선 정렬로 컨테이너에 고르게 퍼짐.
 *   2) sticky — 같은 classId를 여러 번(여러 화자) 할당해도 항상 같은 daglo 로(슬롯 1개 공유).
 *
 * ⚠️ 이 스크립트는 가리키는 redis 를 실제로 변경한다(테스트 슬롯 점유 → 끝에 회수).
 *    운영 redis 를 라이브 강의 중에 돌리면 테스트 슬롯이 실사용 슬롯을 잠깐 잡아
 *    실제 화자에게 POOL_FULL 을 줄 수 있다. **dev redis 또는 강의 0 시간대**에 돌릴 것.
 *
 * 실행 (레포 루트에서):
 *   STT_ENABLED=true \
 *   STT_DAGLO_POOL='[{"id":"daglo-1","url":"wss://.../daglo-1","maxSlots":3}, ... 9개]' \
 *   REDIS_URL='redis://:<pw>@127.0.0.1:6379/0' \
 *   node_modules/.bin/tsx apps/web/scripts/stt-distribution-check.ts --courses 9
 *
 *   운영/ dev 호스트에서는 web 컨테이너의 env 를 그대로 쓰면 됨(셋 다 이미 설정돼 있음):
 *     set -a; . /opt/campfire/.env; set +a
 *     node_modules/.bin/tsx apps/web/scripts/stt-distribution-check.ts --courses 27
 *
 * 옵션:
 *   --courses N        붙일 서로 다른 코스 수 (기본 9 = 컨테이너당 1개로 라운드로빈 증명)
 *   --speakers K       코스당 화자(=재할당) 수 (기본 2 = sticky 증명). 1이면 sticky 검증 생략.
 *   --prefix P         테스트 classId 접두사 (기본 'disttest')
 *   --no-cleanup       끝나고 테스트 슬롯을 회수하지 않음(분포를 직접 redis 로 보고 싶을 때)
 *   --cleanup-only     할당 없이 이전 실행이 남긴 <prefix>-* 잔여물만 정리하고 종료
 */
import { createClient, type RedisClientType } from 'redis';
import { env } from '../src/lib/env';
import {
  allocateSlot,
  releaseSlot,
  getPool,
  getPoolStatus,
  type DagloInstanceRuntime,
} from '../src/lib/stt-pool';

interface Args {
  courses: number;
  speakers: number;
  prefix: string;
  cleanup: boolean;
  cleanupOnly: boolean;
}

function parseArgs(argv: string[]): Args {
  const get = (flag: string): string | undefined => {
    const i = argv.indexOf(flag);
    return i >= 0 ? argv[i + 1] : undefined;
  };
  const num = (flag: string, fallback: number): number => {
    const v = get(flag);
    const n = v === undefined ? NaN : Number(v);
    return Number.isFinite(n) && n > 0 ? Math.floor(n) : fallback;
  };
  return {
    courses: num('--courses', 9),
    speakers: num('--speakers', 2),
    prefix: get('--prefix') ?? 'disttest',
    cleanup: !argv.includes('--no-cleanup'),
    cleanupOnly: argv.includes('--cleanup-only'),
  };
}

/** 분포를 텍스트 막대로. */
function renderDistribution(rows: DagloInstanceRuntime[], deltaFrom?: Map<string, number>): string {
  const lines: string[] = [];
  for (const r of rows) {
    const base = deltaFrom?.get(r.id) ?? 0;
    const testUsed = r.slotsUsed - base;
    const bar = '█'.repeat(Math.max(0, testUsed)) + '·'.repeat(Math.max(0, r.maxSlots - r.slotsUsed));
    const baseNote = base > 0 ? ` (실사용 ${base} + 테스트 ${testUsed})` : '';
    lines.push(
      `  ${r.id.padEnd(9)} ${String(r.slotsUsed)}/${r.maxSlots} [${bar}]${baseNote}` +
        (r.status === 'down' ? '  ⚠ DOWN' : ''),
    );
  }
  return lines.join('\n');
}

async function rawClient(): Promise<RedisClientType> {
  const c: RedisClientType = createClient({ url: env.redis.url });
  c.on('error', (e: Error) => console.error('[raw redis]', e.message));
  await c.connect();
  return c;
}

/**
 * <prefix>-* 테스트 잔여물 완전 정리: assignment / segment-seq 키 삭제,
 * 모든 슬롯셋에서 제거, 그리고 classId 가 prefix 인 session-token 도 삭제(누적 방지).
 */
async function cleanupByPrefix(prefix: string): Promise<number> {
  const c = await rawClient();
  const pool = await getPool();
  let removed = 0;
  try {
    const classIds = new Set<string>();
    for (const pat of [`stt:assignment:${prefix}-*`, `stt:segment-seq:${prefix}-*`]) {
      for await (const key of c.scanIterator({ MATCH: pat, COUNT: 200 })) {
        const keys = Array.isArray(key) ? key : [key];
        for (const k of keys) {
          classIds.add(k.split(':').slice(2).join(':'));
          await c.del(k);
          removed += 1;
        }
      }
    }
    // 모든 daglo 슬롯셋에서 테스트 classId 제거
    for (const inst of pool) {
      for (const classId of classIds) {
        await c.sRem(`stt:slots:${inst.id}`, classId);
      }
    }
    // session-token 은 키 이름이 랜덤이라 classId(해시 필드)로 매칭해 삭제.
    for await (const key of c.scanIterator({ MATCH: 'stt:session-token:*', COUNT: 200 })) {
      const keys = Array.isArray(key) ? key : [key];
      for (const k of keys) {
        const classId = await c.hGet(k, 'classId');
        if (classId && classId.startsWith(`${prefix}-`)) {
          await c.del(k);
          removed += 1;
        }
      }
    }
  } finally {
    await c.quit();
  }
  return removed;
}

async function main(): Promise<void> {
  const args = parseArgs(process.argv.slice(2));

  if (env.stt.enabled !== 'true') {
    console.error('✗ STT_ENABLED=true 가 아니면 allocateSlot 이 STT_DISABLED 를 반환한다. env 확인.');
    process.exit(1);
  }

  if (args.cleanupOnly) {
    console.log(`정리 모드: '${args.prefix}-*' 잔여 키 제거…`);
    const n = await cleanupByPrefix(args.prefix);
    console.log(`완료 — assignment/segment-seq 키 ${n}개 삭제 + 슬롯셋에서 제거.`);
    process.exit(0);
  }

  const pool = await getPool();
  if (pool.length === 0) {
    console.error('✗ 풀이 비었다(STT_DAGLO_POOL 미설정/빈 배열). 9대 풀 JSON 을 넣고 다시.');
    process.exit(1);
  }
  const capacity = pool.reduce((a, p) => a + p.maxSlots, 0);

  console.log('═══ STT 슬롯 분산 관찰 ═══');
  console.log(`redis      : ${env.redis.url.replace(/:[^:@/]*@/, ':***@')}`);
  console.log(`풀         : ${pool.length}대, 총 용량 ${capacity} 슬롯`);
  console.log(`테스트     : 코스 ${args.courses}개 × 화자 ${args.speakers}명, 접두사 '${args.prefix}'`);

  // 0) 베이스라인 — 실사용 슬롯이 있으면 delta 로 구분.
  const before = await getPoolStatus();
  const baseUsed = new Map(before.map((r) => [r.id, r.slotsUsed]));
  const baseTotal = before.reduce((a, r) => a + r.slotsUsed, 0);
  if (baseTotal > 0) {
    console.log(`\n⚠ 시작 시점 실사용 슬롯 ${baseTotal}개 — 라이브 강의일 수 있다. delta 로 표시한다.`);
  }
  if (args.courses > capacity - baseTotal) {
    console.log(
      `⚠ 코스 ${args.courses} > 남은 용량 ${capacity - baseTotal} — 일부는 POOL_FULL 로 막힐 것(분산 자체는 관찰 가능).`,
    );
  }

  // 1) 할당 — 서로 다른 classId, 각 코스당 speakers 번(첫 번째 외엔 sticky 여야 함).
  const runId = String(Date.now()).slice(-7);
  const placement = new Map<string, string>(); // classId -> dagloId(첫 할당)
  const stickyViolations: string[] = [];
  let placed = 0;
  let poolFull = 0;

  for (let i = 1; i <= args.courses; i++) {
    const classId = `${args.prefix}-${runId}-${i}`;
    for (let s = 1; s <= args.speakers; s++) {
      const res = await allocateSlot({ classId });
      if (!res.ok) {
        if (res.error.code === 'POOL_FULL') {
          poolFull += 1;
        } else {
          console.error(`✗ ${classId} 할당 실패: ${res.error.code} ${res.error.message}`);
        }
        break; // 이 코스는 더 시도 안 함
      }
      if (s === 1) {
        placement.set(classId, res.allocation.dagloId);
        placed += 1;
      } else if (res.allocation.dagloId !== placement.get(classId)) {
        stickyViolations.push(
          `${classId}: 1번째=${placement.get(classId)} ≠ ${s}번째=${res.allocation.dagloId}`,
        );
      }
    }
  }

  // 2) 분포 출력.
  const after = await getPoolStatus();
  console.log(`\n── 분포 (테스트 코스 ${placed}개 배치${poolFull ? `, POOL_FULL ${poolFull}` : ''}) ──`);
  console.log(renderDistribution(after, baseUsed));

  // 3) 판정.
  const testUsedById = after.map((r) => ({ id: r.id, n: r.slotsUsed - (baseUsed.get(r.id) ?? 0) }));
  const nonEmpty = testUsedById.filter((x) => x.n > 0);
  const counts = testUsedById.map((x) => x.n);
  const max = Math.max(...counts, 0);
  const min = Math.min(...testUsedById.filter((_, i) => i < pool.length).map((x) => x.n));
  const spread = max - min;

  console.log('\n── 판정 ──');
  console.log(`  배치된 컨테이너 수 : ${nonEmpty.length}/${pool.length}`);
  console.log(`  컨테이너별 편차    : max ${max} - min ${min} = ${spread} (0 또는 1 이면 균등 분산)`);
  const evenOk = spread <= 1;
  console.log(`  ${evenOk ? '✓' : '✗'} 분산 ${evenOk ? '균등(빈 슬롯 최다 우선이 라운드로빈처럼 동작)' : '치우침 — 확인 필요'}`);
  if (args.speakers > 1) {
    const stickyOk = stickyViolations.length === 0;
    console.log(`  ${stickyOk ? '✓' : '✗'} sticky ${stickyOk ? '동작(같은 코스 화자들 같은 daglo 공유)' : '위반:'}`);
    for (const v of stickyViolations) console.log(`      ${v}`);
  }

  // 4) 정리.
  if (args.cleanup) {
    const n = await cleanupByPrefix(args.prefix);
    const restored = await getPoolStatus();
    const restoredTotal = restored.reduce((a, r) => a + r.slotsUsed, 0);
    console.log(`\n정리 완료 — 테스트 키 ${n}개 제거. 현재 총 사용 슬롯 ${restoredTotal} (시작 ${baseTotal}).`);
    if (restoredTotal !== baseTotal) {
      console.log('  ⚠ 시작값과 다름 — 동시 실사용 변동이거나 잔여물. --cleanup-only 로 재정리 가능.');
    }
  } else {
    console.log(`\n--no-cleanup: 테스트 슬롯 유지. redis 로 직접 확인 후 정리:`);
    console.log(`  node_modules/.bin/tsx apps/web/scripts/stt-distribution-check.ts --cleanup-only --prefix ${args.prefix}`);
  }

  process.exit(evenOk && stickyViolations.length === 0 ? 0 : 1);
}

main().catch((e: unknown) => {
  console.error('스크립트 오류:', e instanceof Error ? e.message : String(e));
  process.exit(1);
});
