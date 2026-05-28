/**
 * 클라이언트 → 서버 로그 push helper.
 * - 5초 dedupe(level+source+message) + runtime/promise는 fingerprint 30초 dedupe
 * - PII redact (email/phone) — message·stack·context·diagnostics
 * - 자동 메타 부착(pathname·appVersion·browser/os·device·network·breadcrumbs·console·fingerprint)
 * - fetch 실패 silent(재귀 방지)
 */
import type { ClientLogLevel, ClientLogSource, ClientLogPayload } from './client-log/types';
import { LIMITS } from './client-log/types';
import { redact } from './client-log/redact';
import { buildFingerprint } from './client-log/fingerprint';
import { collectClientMeta } from './client-log/collect';
import { pushBreadcrumb } from './client-log/breadcrumbs';

const DEDUPE_MS = 5_000;
const FP_DEDUPE_MS = 30_000;
const lastSeen = new Map<string, number>();
const fpSeen = new Map<string, number>();

interface LogExtra {
  stack?: string;
  componentStack?: string;
  digest?: string;
}

function dedupePrune(map: Map<string, number>, now: number, windowMs: number): void {
  if (map.size > 200) {
    for (const [k, t] of map) if (now - t > windowMs) map.delete(k);
  }
}

function push(
  level: ClientLogLevel,
  source: ClientLogSource,
  message: string,
  context?: Record<string, unknown>,
  extra: LogExtra = {},
): void {
  if (typeof window === 'undefined') return; // SSR 가드 — Map work 전에 먼저 차단

  // 로깅은 절대 호스트를 깨면 안 됨(전역 에러 핸들러에서 호출됨).
  // redact 재귀·JSON.stringify(circular)·fetch가 throw해도 silent.
  try {
    const now = Date.now();

    const key = `${level}:${source}:${message}`;
    const last = lastSeen.get(key);
    if (last && now - last < DEDUPE_MS) return;
    lastSeen.set(key, now);
    dedupePrune(lastSeen, now, DEDUPE_MS);

    const fingerprint = buildFingerprint(source, message, extra.stack);
    // 자동 포착은 렌더 루프 폭주 대비 fingerprint 30초 dedupe.
    if (source === 'runtime' || source === 'promise') {
      const fpLast = fpSeen.get(fingerprint);
      if (fpLast && now - fpLast < FP_DEDUPE_MS) return;
      fpSeen.set(fingerprint, now);
      dedupePrune(fpSeen, now, FP_DEDUPE_MS);
    }

    const meta = collectClientMeta();
    const diagnostics = {
      ...meta.diagnostics,
      ...(extra.componentStack ? { componentStack: extra.componentStack } : {}),
      ...(extra.digest ? { digest: extra.digest } : {}),
    };

    const payload: ClientLogPayload = {
      level,
      source,
      message: String(redact(message)).slice(0, LIMITS.message),
      pathname: meta.pathname,
      appVersion: meta.appVersion,
      browser: meta.browser,
      os: meta.os,
      fingerprint,
      ...(extra.stack ? { stack: String(redact(extra.stack)).slice(0, LIMITS.stack) } : {}),
      diagnostics: redact(diagnostics) as ClientLogPayload['diagnostics'],
      ...(context ? { context: redact(context) as Record<string, unknown> } : {}),
    };

    // 과대 payload(>20KB)는 keepalive에서 silent drop되므로, 무거운 필드를 떼고 코어만 전송.
    const body = JSON.stringify(payload);
    const finalBody = body.length > LIMITS.diagnosticsJson
      ? JSON.stringify({ ...payload, diagnostics: undefined, context: undefined })
      : body;

    void fetch('/api/v1/client-log', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: finalBody,
      keepalive: true,
    }).catch(() => { /* silent */ });

    // 이 로그 자체를 다음 에러의 breadcrumb 트레일에 남김(자신은 위 스냅샷에 미포함).
    pushBreadcrumb({ type: 'log', label: `${level}:${source}`, data: { message: payload.message } });
  } catch { /* silent — logging must never break the host */ }
}

export const clientLog = {
  error: (source: ClientLogSource, message: string, context?: Record<string, unknown>, extra?: LogExtra) =>
    push('error', source, message, context, extra),
  warn: (source: ClientLogSource, message: string, context?: Record<string, unknown>, extra?: LogExtra) =>
    push('warn', source, message, context, extra),
  info: (source: ClientLogSource, message: string, context?: Record<string, unknown>, extra?: LogExtra) =>
    push('info', source, message, context, extra),
};
