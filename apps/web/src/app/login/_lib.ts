// Pure helpers for the web login form.
// Extracted from page.tsx to enable unit testing of the input-validation and
// API error parsing without rendering the React component.

export const EMPTY_INPUT_ERROR = '이메일과 비밀번호를 입력해주세요.';
export const INVALID_CREDENTIAL_ERROR = '이메일 또는 비밀번호가 올바르지 않습니다.';
export const NETWORK_ERROR = '서버에 연결할 수 없습니다. 잠시 후 다시 시도해주세요.';

export const LOGIN_API_ENDPOINT = '/api/login';
export const LOGIN_REDIRECT_PATH = '/';

export function validateLoginInput(email: string, password: string): string | null {
  if (!email.trim() || !password.trim()) return EMPTY_INPUT_ERROR;
  return null;
}

// fetch RequestInit 빌더. method/headers/body가 page.tsx 인라인 대신 단일 source로 일관됨.
export function buildLoginRequestInit(email: string, password: string): RequestInit {
  return {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  };
}

// API 실패 응답에서 에러 메시지 추출. 응답 본문이 없거나 형식이 어긋나면 기본 문구.
export function parseLoginErrorMessage(json: unknown): string {
  if (json && typeof json === 'object') {
    const err = (json as { error?: unknown }).error;
    if (err && typeof err === 'object') {
      const msg = (err as { message?: unknown }).message;
      if (typeof msg === 'string' && msg.length > 0) return msg;
    }
  }
  return INVALID_CREDENTIAL_ERROR;
}
