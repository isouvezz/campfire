import { VALID_LEVELS, VALID_SOURCES, LIMITS, type ClientLogPayload } from '@/lib/client-log/types';

// Next.js App Router route 파일(route.ts)은 HTTP 메서드/설정만 export 허용 →
// 검증 헬퍼는 별도 모듈로 분리(빌드 시 "does not match required Route types" 회피).

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return !!v && typeof v === 'object' && !Array.isArray(v);
}
function optStr(v: unknown, max: number): string | undefined {
  return typeof v === 'string' && v.length > 0 ? v.slice(0, max) : undefined;
}

export function validate(body: unknown): ClientLogPayload | null {
  if (!isPlainObject(body)) return null;
  const b = body;
  if (typeof b['level'] !== 'string' || !VALID_LEVELS.has(b['level'])) return null;
  if (typeof b['source'] !== 'string' || !VALID_SOURCES.has(b['source'])) return null;
  if (typeof b['message'] !== 'string' || b['message'].length === 0 || b['message'].length > LIMITS.message) return null;
  if (b['context'] !== undefined && !isPlainObject(b['context'])) return null;
  if (b['diagnostics'] !== undefined && !isPlainObject(b['diagnostics'])) return null;
  // diagnostics 크기 상한 — 과대 payload 차단.
  if (b['diagnostics'] !== undefined && JSON.stringify(b['diagnostics']).length > LIMITS.diagnosticsJson) return null;

  return {
    level: b['level'] as ClientLogPayload['level'],
    source: b['source'] as ClientLogPayload['source'],
    message: b['message'],
    pathname: optStr(b['pathname'], 500),
    stack: optStr(b['stack'], LIMITS.stack),
    fingerprint: optStr(b['fingerprint'], 64),
    appVersion: optStr(b['appVersion'], 100),
    browser: optStr(b['browser'], 100),
    os: optStr(b['os'], 100),
    diagnostics: b['diagnostics'] as ClientLogPayload['diagnostics'],
    context: b['context'] as Record<string, unknown> | undefined,
  };
}
