// Pure helpers for the web login form.
// Extracted from page.tsx to enable unit testing of the input-validation and
// API error parsing without rendering the React component.

export const EMPTY_INPUT_ERROR = '이메일과 비밀번호를 입력해주세요.';
export const INVALID_CREDENTIAL_ERROR = '이메일 또는 비밀번호가 올바르지 않습니다.';
export const NETWORK_ERROR = '서버에 연결할 수 없습니다. 잠시 후 다시 시도해주세요.';

export const LOGIN_API_ENDPOINT = '/api/login';
export const LOGIN_REDIRECT_PATH = '/';

// 로그인 에러 alert 영역의 DOM id. input의 aria-describedby가 이 id를 참조해
// 스크린리더가 invalid input을 안내할 때 에러 메시지를 함께 읽어준다.
export const LOGIN_ERROR_ID = 'login-error';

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

// input element용 a11y 속성. 에러 발생 시 aria-invalid=true로 표시하고
// aria-describedby로 LOGIN_ERROR_ID(에러 영역)와 연결해 SR이 에러 문구를 읽도록 한다.
// 에러 없을 때 aria-describedby를 undefined로 두어 스크린리더가 빈 영역을 참조하지 않게 한다.
export function getInputAriaProps(hasError: boolean): {
  'aria-invalid': boolean;
  'aria-describedby': string | undefined;
} {
  return {
    'aria-invalid': hasError,
    'aria-describedby': hasError ? LOGIN_ERROR_ID : undefined,
  };
}

// 에러 alert 영역 a11y 속성. role=alert가 implicit aria-live=assertive를 가져
// 스크린리더가 즉시 안내한다. id는 input의 aria-describedby 타깃과 일치.
export const ERROR_ALERT_PROPS = {
  role: 'alert',
  id: LOGIN_ERROR_ID,
} as const;

// submit 버튼/form의 로딩 상태 a11y 속성. aria-busy=true는 SR이 진행 중임을 알리고
// aria-disabled는 disabled와 별도로 SR이 인터랙션 불가를 인지하게 한다.
export function getSubmitAriaProps(isLoading: boolean): {
  'aria-busy': boolean;
  'aria-disabled': boolean;
} {
  return {
    'aria-busy': isLoading,
    'aria-disabled': isLoading,
  };
}
