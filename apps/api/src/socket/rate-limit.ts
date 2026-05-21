// 인메모리 token bucket — 단일 인스턴스 가정. 멀티 인스턴스 시 Redis 백킹 필요.
// socket 별 event 종류별 windowMs/maxEvents 로 제한.
//
// 호출 위치:
// - chat:message:send (DB 쓰기 + fanout → 가장 비싼 이벤트)
// - chat:typing:start (fanout 만이지만 빈도 높음, flood 시 모든 채널 member 에게 push)
// - voice:participant:joined/left (refetch storm 유도)
// - breakout:help:request (강사 inbox spam)

interface Bucket {
  tokens: number;
  lastRefill: number;
}

const buckets = new Map<string, Bucket>();

/**
 * @returns true 면 허용, false 면 throttled.
 */
export function rateLimit(key: string, maxPerWindow: number, windowMs: number): boolean {
  const now = Date.now();
  let b = buckets.get(key);
  if (!b) {
    b = { tokens: maxPerWindow, lastRefill: now };
    buckets.set(key, b);
  }
  // window 전체가 지나면 refill
  const elapsed = now - b.lastRefill;
  if (elapsed >= windowMs) {
    b.tokens = maxPerWindow;
    b.lastRefill = now;
  }
  if (b.tokens <= 0) return false;
  b.tokens -= 1;
  return true;
}

// 메모리 정리 — 1시간 안 쓴 bucket 삭제
setInterval(() => {
  const cutoff = Date.now() - 60 * 60 * 1000;
  for (const [k, b] of buckets) {
    if (b.lastRefill < cutoff) buckets.delete(k);
  }
}, 10 * 60 * 1000).unref();
