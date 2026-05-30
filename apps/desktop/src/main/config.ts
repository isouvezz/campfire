const DEFAULT_APP_URL = 'https://campfire.likelion.net';

/** 로드할 앱 URL. 빌드/실행 시 CAMPFIRE_APP_URL로 staging/local 전환. */
export const APP_URL = process.env['CAMPFIRE_APP_URL'] ?? DEFAULT_APP_URL;

/** in-app 네비게이션을 허용할 origin 집합(이외는 외부 브라우저). */
export const ALLOWED_ORIGINS: readonly string[] = [new URL(APP_URL).origin];

/** 커스텀 프로토콜 scheme. */
export const PROTOCOL = 'campfire';
