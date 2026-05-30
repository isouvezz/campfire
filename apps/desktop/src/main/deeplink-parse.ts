import { PROTOCOL } from './config';

export interface DeepLinkRoute {
  kind: 'sso' | 'navigate';
  /** 항상 '/'로 시작하는 상대 경로 — APP_URL에 안전하게 append. */
  webPath: string;
}

/** campfire://... URL을 web 상대경로로 변환. scheme 불일치/파싱 실패면 null. */
export function parseDeepLink(raw: string): DeepLinkRoute | null {
  if (!raw.startsWith(`${PROTOCOL}://`)) return null;
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return null;
  }
  // campfire://sso/likelion?t=… → host='sso', pathname='/likelion'
  const segments = [u.hostname, u.pathname.replace(/^\/+/, '')].filter(Boolean).join('/');
  const webPath = '/' + segments + (u.search ?? '');
  if (u.hostname === 'sso') return { kind: 'sso', webPath };
  return { kind: 'navigate', webPath };
}
