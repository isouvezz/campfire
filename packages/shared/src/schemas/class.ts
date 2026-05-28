/**
 * 클래스 홈페이지 URL 정규화/검증.
 *
 * - undefined/null/빈 문자열/공백 → null (URL 제거)
 * - http(s):// 로 시작하는 유효한 URL → trim된 값
 * - 그 외(잘못된 형식, 비-http 프로토콜, 500자 초과) → 무효
 */
export function normalizeHomepageUrl(
  input: unknown,
): { ok: true; value: string | null } | { ok: false } {
  if (input === undefined || input === null) return { ok: true, value: null };
  if (typeof input !== 'string') return { ok: false };

  const trimmed = input.trim();
  if (trimmed === '') return { ok: true, value: null };
  if (trimmed.length > 500) return { ok: false };

  let url: URL;
  try {
    url = new URL(trimmed);
  } catch {
    return { ok: false };
  }
  if (url.protocol !== 'http:' && url.protocol !== 'https:') return { ok: false };

  return { ok: true, value: trimmed };
}
