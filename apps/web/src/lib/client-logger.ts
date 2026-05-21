/**
 * 클라이언트 → 서버 로그 push helper.
 * - 5초 dedupe: 같은 (level, source, message) 5초 내 중복 drop
 * - context PII redact (email, phone)
 * - fetch 실패 silent (재귀 방지)
 *
 * 사용처: VideoRoom (ICE/GUM 실패), useSocket (disconnect), ParticipantsPanel (quality).
 */

type Level = 'error' | 'warn' | 'info';
type Source = 'video' | 'voice' | 'socket' | 'media';

const DEDUPE_MS = 5_000;
const lastSeen = new Map<string, number>();

const EMAIL_RE = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
const PHONE_RE = /\+?\d[\d\s\-()]{8,}\d/g;

function redact(value: unknown): unknown {
  if (typeof value === 'string') {
    return value.replace(EMAIL_RE, '[REDACTED_EMAIL]').replace(PHONE_RE, '[REDACTED_PHONE]');
  }
  if (Array.isArray(value)) return value.map(redact);
  if (value && typeof value === 'object') {
    const out: Record<string, unknown> = {};
    for (const [k, v] of Object.entries(value)) out[k] = redact(v);
    return out;
  }
  return value;
}

function push(level: Level, source: Source, message: string, context?: Record<string, unknown>): void {
  const key = `${level}:${source}:${message}`;
  const now = Date.now();
  const last = lastSeen.get(key);
  if (last && now - last < DEDUPE_MS) return;
  lastSeen.set(key, now);
  // unbounded 누적 회귀 방지 — DEDUPE_MS(5s) 초과 entry는 더 이상 dedupe 쓰이지 않으니 prune.
  // 매 push마다 cleanup 비용 작음(Map.entries iter).
  if (lastSeen.size > 200) {
    for (const [k, t] of lastSeen) {
      if (now - t > DEDUPE_MS) lastSeen.delete(k);
    }
  }

  const sanitizedMessage = String(redact(message));
  const sanitizedContext = context ? (redact(context) as Record<string, unknown>) : undefined;

  // SSR 가드 — server-side에서 import되어도 fetch 호출 회피
  if (typeof window === 'undefined') return;

  void fetch('/api/v1/client-log', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ level, source, message: sanitizedMessage.slice(0, 500), context: sanitizedContext }),
    keepalive: true,
  }).catch(() => { /* silent */ });
}

export const clientLog = {
  error: (source: Source, message: string, context?: Record<string, unknown>) => push('error', source, message, context),
  warn: (source: Source, message: string, context?: Record<string, unknown>) => push('warn', source, message, context),
  info: (source: Source, message: string, context?: Record<string, unknown>) => push('info', source, message, context),
};
