/**
 * glob-auth OAuth 흐름 공유 상수.
 * route 파일(route.ts)은 HTTP 메서드 외 export가 허용되지 않으므로 별도 모듈로 분리.
 */

/** state 쿠키 이름 — /oauth/callback에서 CSRF(요청 위조) 검증용. */
export const OAUTH_STATE_COOKIE = 'globauth_oauth_state';
