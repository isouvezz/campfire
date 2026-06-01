import { Capacitor } from '@capacitor/core';
import { PushNotifications } from '@capacitor/push-notifications';

type CapacitorGlobal = { isNativePlatform?: () => boolean };

export function isNativeMobile(): boolean {
  try {
    // 네이티브 WebView는 import 시점 이후 window.Capacitor를 주입하므로 호출 시점에 전역을 읽는다.
    const cap = (globalThis as { Capacitor?: CapacitorGlobal }).Capacitor;
    return cap?.isNativePlatform?.() === true;
  } catch {
    return false;
  }
}

/** 푸시 data.url을 안전한 in-app 경로로만 허용(외부 host 주입 방어). */
export function parsePushUrl(data: { url?: unknown }): string | null {
  const url = data?.url;
  if (typeof url === 'string' && url.startsWith('/') && !url.startsWith('//')) return url;
  return null;
}

/**
 * 네이티브 모바일에서 푸시 등록 + 알림 탭 라우팅 연결. 웹/데스크톱에선 no-op.
 * @param onToken  토큰을 백엔드에 등록하는 콜백
 * @param onNavigate  알림 탭 시 이동할 경로 콜백(router.push)
 */
export async function initMobilePush(
  onToken: (token: string, platform: 'IOS' | 'ANDROID') => void,
  onNavigate: (path: string) => void,
): Promise<void> {
  if (!isNativeMobile()) return;
  const platform = Capacitor.getPlatform() === 'ios' ? 'IOS' : 'ANDROID';
  const perm = await PushNotifications.requestPermissions();
  if (perm.receive !== 'granted') return;
  await PushNotifications.register();
  await PushNotifications.addListener('registration', (t) => onToken(t.value, platform));
  await PushNotifications.addListener('pushNotificationActionPerformed', (action) => {
    const path = parsePushUrl(action.notification.data ?? {});
    if (path) onNavigate(path);
  });
}
