/**
 * 웹 ↔ 데스크톱 셸 연동(가산). 데스크톱(Electron preload)에서만 window.campfireDesktop 존재.
 * 웹 브라우저에선 전부 no-op이라 단일 코드베이스 유지.
 */
interface DesktopApi {
  isDesktop: boolean;
  appVersion?: string;
  setBadge?: (count: number) => void;
  onDeepLink?: (cb: (path: string) => void) => void;
  onNotificationActivated?: (cb: (path: string) => void) => void;
  focusAndNavigate?: (path: string) => void;
  setCallActive?: (active: boolean) => void;
}

function api(): DesktopApi | null {
  if (typeof window === 'undefined') return null;
  const w = window as unknown as { campfireDesktop?: DesktopApi };
  return w.campfireDesktop ?? null;
}

export function isDesktop(): boolean {
  return api()?.isDesktop === true;
}

/** 미읽음 수를 네이티브 뱃지로 전달(웹에선 no-op). */
export function pushBadge(count: number): void {
  api()?.setBadge?.(count);
}

/** 알림 클릭 시 데스크톱에 포커스+네비 요청(웹에선 no-op). */
export function requestFocusNavigate(path: string): void {
  api()?.focusAndNavigate?.(path);
}

/** 통화 시작/종료를 데스크톱에 알려 디스플레이 잠금 방지(웹에선 no-op). */
export function setCallActive(active: boolean): void {
  api()?.setCallActive?.(active);
}

/** 딥링크/알림 활성화 → 라우팅 콜백 등록(웹에선 no-op). */
export function onDesktopNavigate(cb: (path: string) => void): void {
  api()?.onDeepLink?.(cb);
  api()?.onNotificationActivated?.(cb);
}
