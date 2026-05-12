import { env } from './env';

// AutoMessage CRUD 직후 api 스케줄러에 in-memory 동기화 요청.
// token 미설정 또는 네트워크 실패는 fire-and-forget — DB는 이미 갱신되었고,
// api 재시작 시 initAutoMessageScheduler가 다시 로드한다.
export async function notifyScheduler(autoMessageId: string): Promise<void> {
  const { url, token } = env.internalScheduler;
  if (!token) return;
  try {
    const res = await fetch(`${url}/internal/scheduler/sync`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-internal-token': token,
      },
      body: JSON.stringify({ autoMessageId }),
      signal: AbortSignal.timeout(3000),
    });
    if (!res.ok) {
      console.error(`[scheduler-sync] ${res.status} for ${autoMessageId}`);
    }
  } catch (err) {
    console.error('[scheduler-sync] failed:', err);
  }
}
