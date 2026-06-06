/**
 * glob-auth OAuth 흐름 공유 상수/유틸.
 * route 파일(route.ts)은 HTTP 메서드 외 export가 허용되지 않으므로 별도 모듈로 분리.
 */

/** state 쿠키 이름 — /oauth/callback에서 CSRF(요청 위조) 검증용. */
export const OAUTH_STATE_COOKIE = 'globauth_oauth_state';

/** 진입 course_id 쿠키 이름 — /oauth/start에서 받은 course_id를 콜백까지 전달(자동가입용). */
export const OAUTH_COURSE_COOKIE = 'globauth_oauth_course';

/**
 * course_id 형식 검증. URL 경로(/c/{id})·Class.id 조회·외부 비교에 쓰이므로
 * 영숫자·하이픈·언더스코어로 제한해 주입/이상 입력을 차단한다.
 */
export function isValidCourseId(value: string | null | undefined): value is string {
  return typeof value === 'string' && /^[a-zA-Z0-9_-]{1,64}$/.test(value);
}
