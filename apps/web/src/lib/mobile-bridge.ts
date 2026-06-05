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

/** @capacitor/splash-screen의 최소 인터페이스 — 패키지 미설치 시 타입 안전 접근용 */
interface SplashScreenPlugin {
  hide(opts: { fadeOutDuration: number }): Promise<void>;
}

/** @capacitor/haptics의 최소 인터페이스 — 패키지 미설치 시 타입 안전 접근용 */
interface HapticsPlugin {
  impact(options: { style: 'LIGHT' | 'MEDIUM' | 'HEAVY' }): Promise<void>;
}

/**
 * 경량 햅틱 피드백(LIGHT impact)을 트리거한다. 웹/데스크톱에선 no-op.
 * 동기 호출 가능(fire-and-forget) — 이벤트 핸들러에서 직접 호출.
 */
export function hapticLight(): void {
  if (!isNativeMobile()) return;
  void (async () => {
    try {
      const { registerPlugin } = await import('@capacitor/core');
      const Haptics = registerPlugin<HapticsPlugin>('Haptics');
      await Haptics.impact({ style: 'LIGHT' });
    } catch {
      /* 플러그인 미존재/실패해도 앱 동작엔 영향 없음 */
    }
  })();
}

// ── Android 하드웨어 백버튼 ────────────────────────────────────────────────
// 백버튼은 기본적으로 앱을 즉시 종료한다(웹뷰). 리스너를 달면 기본 동작을 전부 가로채므로,
// 열린 오버레이(모달/드로어/패널/시트)를 위에서부터 닫고, 닫을 게 없을 때만 앱을 최소화한다.

// 핸들러 스택 — 오버레이가 열릴 때 등록. 가장 최근(=최상위)부터 호출, 첫 true 반환이 이벤트 소비.
const backHandlers: Array<() => boolean> = [];

/**
 * 백버튼 핸들러를 스택에 등록한다. 오버레이가 열릴 때 호출하고, 반환된 함수로 닫힐 때 해제한다.
 * 핸들러는 백 이벤트를 소비(오버레이를 닫음)하면 true를 반환해야 한다.
 */
export function pushBackHandler(handler: () => boolean): () => void {
  backHandlers.push(handler);
  return () => {
    const i = backHandlers.lastIndexOf(handler);
    if (i >= 0) backHandlers.splice(i, 1);
  };
}

/**
 * 백 이벤트를 스택 위에서부터 평가한다(네이티브 리스너가 호출). 소비되면 true.
 * 테스트에서 직접 호출 가능 — 네이티브 없이 스택 로직 검증용.
 */
export function dispatchBack(): boolean {
  for (let i = backHandlers.length - 1; i >= 0; i--) {
    try {
      if (backHandlers[i]!()) return true;
    } catch {
      /* 개별 핸들러 오류는 무시하고 다음으로 */
    }
  }
  return false;
}

/** Capacitor addListener가 돌려주는 핸들(최소) */
interface PluginListenerHandleLite {
  remove: () => Promise<void>;
}

/** @capacitor/app의 최소 인터페이스 — registerPlugin 프록시 접근용 */
interface AppPlugin {
  addListener(event: 'backButton', cb: (data: { canGoBack: boolean }) => void): Promise<PluginListenerHandleLite>;
  addListener(event: 'appStateChange', cb: (data: { isActive: boolean }) => void): Promise<PluginListenerHandleLite>;
  minimizeApp(): Promise<void>;
  exitApp(): Promise<void>;
}

/**
 * 앱이 백그라운드/슬립에서 다시 포그라운드로 돌아올 때(resume) 콜백 호출. 웹/데스크톱은 no-op.
 * 반환된 함수로 해제. 용도: 슬립→재개 시 소켓 즉시 재연결 + 재연결 중 끊김 배너 대신 로딩 표시.
 */
export function onAppResume(cb: () => void): () => void {
  if (!isNativeMobile()) return () => {};
  let handle: PluginListenerHandleLite | undefined;
  let removed = false;
  void (async () => {
    try {
      const { registerPlugin } = await import('@capacitor/core');
      const App = registerPlugin<AppPlugin>('App');
      const h = await App.addListener('appStateChange', ({ isActive }) => { if (isActive) cb(); });
      if (removed) { void h.remove(); } else { handle = h; }
    } catch {
      /* 플러그인 미존재/실패해도 앱 동작엔 영향 없음 */
    }
  })();
  return () => { removed = true; void handle?.remove(); };
}

/**
 * Android 하드웨어 백버튼을 핸들러 스택에 연결한다. 웹/데스크톱/iOS에선 no-op
 * (iOS는 하드웨어 백버튼이 없어 backButton 이벤트가 발생하지 않음).
 * 닫을 오버레이가 없으면 앱을 최소화(홈으로) — 즉시 종료보다 덜 파괴적이고 재진입이 빠름.
 */
export async function initBackButton(): Promise<void> {
  if (!isNativeMobile()) return;
  try {
    const { registerPlugin } = await import('@capacitor/core');
    const App = registerPlugin<AppPlugin>('App');
    await App.addListener('backButton', () => {
      if (dispatchBack()) return;
      void App.minimizeApp().catch(() => App.exitApp());
    });
  } catch {
    /* 플러그인 미존재/실패해도 앱 동작엔 영향 없음 */
  }
}

/** @capacitor/status-bar의 최소 인터페이스 — 패키지 미설치 시 타입 안전 접근용 */
interface StatusBarPlugin {
  setStyle(options: { style: 'DARK' | 'LIGHT' | 'DEFAULT' }): Promise<void>;
  setBackgroundColor(options: { color: string }): Promise<void>;
}

/**
 * 네이티브 상태 표시줄 스타일을 다크 앱에 맞게 설정한다. 웹/데스크톱에선 no-op.
 * Capacitor Style.Dark = "다크 배경용 → 밝은(흰) 아이콘/텍스트" → 어두운 배경(#1e1f22)에 적합.
 * (Style.Light는 반대로 어두운 텍스트라 다크 앱에선 가독성 깨짐.)
 * setBackgroundColor는 Android 전용, iOS는 harmless no-op.
 */
export async function initStatusBar(): Promise<void> {
  if (!isNativeMobile()) return;
  try {
    const { registerPlugin } = await import('@capacitor/core');
    const StatusBar = registerPlugin<StatusBarPlugin>('StatusBar');
    await StatusBar.setStyle({ style: 'DARK' });
    await StatusBar.setBackgroundColor({ color: '#1e1f22' });
  } catch {
    /* 플러그인 미존재/실패해도 앱 동작엔 영향 없음 */
  }
}

/**
 * 네이티브 스플래시 스크린을 숨긴다. 웹/데스크톱에선 no-op.
 * launchAutoHide: false 설정 시 앱이 준비 신호를 직접 보내야 한다.
 */
export async function hideSplash(): Promise<void> {
  if (!isNativeMobile()) return;
  try {
    const { registerPlugin } = await import('@capacitor/core');
    const SplashScreen = registerPlugin<SplashScreenPlugin>('SplashScreen');
    await SplashScreen.hide({ fadeOutDuration: 200 });
  } catch {
    /* 플러그인 미존재/실패해도 앱 동작엔 영향 없음 */
  }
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
  // 리스너를 register() "이전"에 등록 — iOS는 APNs 토큰 이벤트가 빨리 와서 register 후 등록 시
  // 유실될 수 있음(iOS 0 토큰 원인 추정). registrationError도 로깅해 Xcode 콘솔로 진단.
  await PushNotifications.addListener('registration', (t) => {
    console.log('[push] 토큰 등록 성공', platform);
    onToken(t.value, platform);
  });
  await PushNotifications.addListener('registrationError', (err) => {
    console.error('[push] registration error', JSON.stringify(err));
  });
  await PushNotifications.addListener('pushNotificationActionPerformed', (action) => {
    const path = parsePushUrl(action.notification.data ?? {});
    if (path) onNavigate(path);
  });
  await PushNotifications.register();
}
