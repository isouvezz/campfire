// Pure helpers for the admin login form.
// Mirror of apps/web/src/app/login/_lib.ts so admin and web share the same
// validation/error-parsing contract while remaining unit-testable without rendering.

export const EMPTY_INPUT_ERROR = '이메일과 비밀번호를 입력해주세요.';
export const INVALID_CREDENTIAL_ERROR = '이메일 또는 비밀번호가 올바르지 않습니다.';
export const ADMIN_ONLY_ERROR = '관리자 계정만 접근 가능합니다.';
export const NETWORK_ERROR = '네트워크 오류가 발생했습니다.';

export const LOGIN_API_ENDPOINT = '/admin/api/login';
export const LOGIN_REDIRECT_PATH = '/admin';

const ADMIN_ONLY_SERVER_ERROR = 'Admin access only';

export function validateLoginInput(email: string, password: string): string | null {
  if (!email.trim() || !password.trim()) return EMPTY_INPUT_ERROR;
  return null;
}

// fetch RequestInit 빌더. method/headers/body가 page.tsx 인라인 대신 단일 source로 일관됨.
// web 쪽 buildLoginRequestInit과 동일 시그니처로 web/admin 간 contract 일관성 유지.
export function buildLoginRequestInit(email: string, password: string): RequestInit {
  return {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ email, password }),
  };
}

// 서버 응답에서 admin-only 거부와 일반 자격증명 실패를 구분한다.
// 응답 본문이 없거나 형식이 어긋나면 일반 자격증명 실패로 처리.
export function parseAdminLoginErrorMessage(json: unknown): string {
  if (json && typeof json === 'object') {
    const err = (json as { error?: unknown }).error;
    if (typeof err === 'string' && err === ADMIN_ONLY_SERVER_ERROR) {
      return ADMIN_ONLY_ERROR;
    }
  }
  return INVALID_CREDENTIAL_ERROR;
}
