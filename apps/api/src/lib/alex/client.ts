import { config } from '../../config/env.js';

export interface AlexChatResult {
  answer: string;
}

/** 동시 호출을 로그에서 구분하기 위한 짧은 상관 ID. 요청↔응답을 묶어 추적한다. */
export function newAlexReqId(): string {
  return `alex-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;
}

/** 로그용 — 본문을 한 줄로 줄이고 길이를 제한(민감정보·로그폭주 방지). */
function preview(text: string, max = 200): string {
  const oneLine = text.replace(/\s+/g, ' ').trim();
  return oneLine.length > max ? `${oneLine.slice(0, max)}…(${oneLine.length})` : oneLine;
}

/**
 * 운영/로컬 ALEX(POST /chat)를 동기 호출해 답변 텍스트를 받는다.
 *
 * room_id를 보내지 않으므로 ALEX는 클래스챗 DM 발송을 건너뛰고 답변만 반환한다.
 * 응답 계약: `{ success, message, data: ai_answer(텍스트) }`.
 *
 * 실패·타임아웃·빈 응답이면 null을 반환한다 — 호출 측(소켓 메시지 흐름)을 절대 throw로 깨지 않는다.
 * 모든 단계에 reqId 기반 로그를 남겨 요청/응답/소요시간/실패사유를 추적할 수 있다.
 */
export async function callAlex(params: {
  query: string;
  userId: string;
  courseId: string;
  username?: string;
  reqId?: string;
}): Promise<AlexChatResult | null> {
  const reqId = params.reqId ?? newAlexReqId();

  if (!config.alex.apiUrl) {
    console.warn('[alex] apiUrl 미설정 → 호출 생략', { reqId });
    return null;
  }

  const startedAt = Date.now();
  console.log('[alex] → 요청 전송', {
    reqId,
    url: config.alex.apiUrl,
    userId: params.userId,
    courseId: params.courseId,
    hasApiKey: Boolean(config.alex.apiKey),
    timeoutMs: config.alex.timeoutMs,
    queryLen: params.query.length,
    query: preview(params.query),
  });

  try {
    const res = await fetch(config.alex.apiUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Accept: 'application/json',
        ...(config.alex.apiKey ? { 'X-API-Key': config.alex.apiKey } : {}),
      },
      body: JSON.stringify({
        query: params.query,
        user_id: params.userId,
        course_id: params.courseId,
        username: params.username,
        // room_id 의도적 생략 — 동기 응답으로 답을 받는다 (ALEX가 ClassChat DM을 발송하지 않음).
      }),
      signal: AbortSignal.timeout(config.alex.timeoutMs),
    });

    const durationMs = Date.now() - startedAt;

    if (!res.ok) {
      const errBody = await res.text().catch(() => '');
      console.error('[alex] ✗ HTTP 오류 응답', { reqId, status: res.status, durationMs, body: preview(errBody) });
      return null;
    }

    const body = (await res.json()) as unknown;
    const answer = extractAnswer(body);
    console.log('[alex] ← 응답 수신', {
      reqId,
      status: res.status,
      durationMs,
      answerLen: answer?.length ?? 0,
      empty: !answer,
      // data 필드 유무·형태 확인용 원본 일부(운영 계약 디버깅).
      bodyPreview: preview(JSON.stringify(body), 300),
    });
    return answer ? { answer } : null;
  } catch (err) {
    const durationMs = Date.now() - startedAt;
    const e = err as { name?: string; message?: string };
    const timedOut = e?.name === 'TimeoutError' || e?.name === 'AbortError';
    console.error('[alex] ✗ 호출 실패', {
      reqId,
      durationMs,
      timedOut,
      name: e?.name,
      message: e?.message,
    });
    return null;
  }
}

/**
 * 응답에서 답변 텍스트를 뽑는다. 운영 계약은 `data`가 문자열이지만, 직렬화 구성에 따라
 * `data.answer` 객체 형태로 올 가능성도 있어 방어적으로 둘 다 허용. 빈 문자열은 null 취급.
 */
function extractAnswer(body: unknown): string | null {
  if (!body || typeof body !== 'object') return null;
  const data = (body as { data?: unknown }).data;
  if (typeof data === 'string') return data.trim() || null;
  if (data && typeof data === 'object' && 'answer' in data) {
    const answer = (data as { answer?: unknown }).answer;
    if (typeof answer === 'string') return answer.trim() || null;
  }
  return null;
}
