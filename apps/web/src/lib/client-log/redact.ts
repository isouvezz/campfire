// PII 레닥션 + 경로 쿼리 제거. 기존 client-logger의 redact 로직을 이전·재사용.
const EMAIL_RE = /[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi;
const PHONE_RE = /\+?\d[\d\s\-()]{8,}\d/g;

export function redact(value: unknown): unknown {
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

export function stripQuery(pathname: string): string {
  return pathname.split('?')[0]!.split('#')[0]!;
}
