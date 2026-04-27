const STATE_CHANGING_METHODS = new Set(['POST', 'PUT', 'PATCH', 'DELETE']);

export interface CsrfRequestLike {
  method: string;
  getHeader(name: string): string | null;
}

/**
 * 같은 출처에서 발행된 상태 변경 요청인지 확인.
 * 헤더가 둘 다 없으면 비브라우저 호출(서버, CLI, 테스트)로 간주하고 통과.
 * 브라우저는 cross-origin POST/PUT/PATCH/DELETE 시 Origin을 항상 전송한다.
 */
export function isSameOriginRequest(req: CsrfRequestLike): boolean {
  if (!STATE_CHANGING_METHODS.has(req.method)) return true;

  const origin = req.getHeader('origin');
  const referer = req.getHeader('referer');
  if (!origin && !referer) return true;

  const host = req.getHeader('host');
  if (!host) return false;

  const expectedOrigins = [`https://${host}`, `http://${host}`];

  if (origin) return expectedOrigins.includes(origin);
  if (referer) return expectedOrigins.some((o) => referer.startsWith(o + '/') || referer === o);
  return false;
}
