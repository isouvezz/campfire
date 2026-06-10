import { env } from './env';

/**
 * api에 대상 사용자의 실시간 소켓 접속 여부를 질의한다.
 * - true/false: api가 확정 응답.
 * - null: 토큰 미설정·api 미응답 등 불확정 → 호출측은 막지 말고 진행(best-effort).
 */
export async function isUserOnline(userId: string): Promise<boolean | null> {
  const { url, token } = env.internalScheduler;
  if (!token) return null;
  try {
    const r = await fetch(`${url}/internal/presence/${encodeURIComponent(userId)}`, {
      headers: { 'x-internal-token': token },
      signal: AbortSignal.timeout(2000),
    });
    if (!r.ok) return null;
    const j = (await r.json()) as { online?: boolean };
    return typeof j.online === 'boolean' ? j.online : null;
  } catch {
    return null;
  }
}
