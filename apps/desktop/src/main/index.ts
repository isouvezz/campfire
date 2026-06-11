import { app } from 'electron';
import { createMainWindow, focusMainWindow } from './window';
import { registerContextMenu } from './context-menu';
import { registerPowerBlocker } from './power';
import { configureSessionPermissions } from './session';
import { configureScreenShare } from './screenshare';
import { buildAppMenu } from './menu';
import { createTray } from './tray';
import {
  registerProtocol,
  wireDeepLinkEvents,
  handleDeepLink,
  extractDeepLinkFromArgv,
  takePendingDeepLink,
} from './deeplink';
import { parseDeepLink } from './deeplink-parse';
import { registerBadge } from './badge';
import { registerNotifications } from './notifications';
import { enableAutoLaunchOnce } from './autolaunch';
import { initAutoUpdater } from './updater';

// 앱 정체성 — macOS 알림 표시 주체("Campfire") + Windows 알림/작업표시줄 그룹핑은
// AppUserModelId가 NSIS appId와 일치해야 동작한다(미설정 시 Windows 네이티브 알림 누락).
app.setName('Campfire');
app.setAppUserModelId('net.likelion.campfire');

// 데스크톱 셸 버전을 preload(process.env)로 전달 → web UI 표시 + client-log 진단용.
// 창/preload 생성 전에 설정해야 렌더러 프로세스가 spawn 시 상속한다.
process.env['CAMPFIRE_APP_VERSION'] = app.getVersion();

// 단일 인스턴스 — 2차 기동은 기존 창 포커스 + 딥링크 디스패치.
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  registerProtocol();
  wireDeepLinkEvents();

  app.on('second-instance', (_e, argv) => {
    focusMainWindow();
    handleDeepLink(extractDeepLinkFromArgv(argv));
  });

  app.on('before-quit', () => {
    (app as unknown as { isQuitting?: boolean }).isQuitting = true;
  });

  app.whenReady().then(() => {
    configureSessionPermissions();
    configureScreenShare();
    // 콜드스타트 딥링크는 창 생성 전에 계산해 startPath로 전달(이중 로드 방지).
    // Windows=argv(프로토콜 기동), macOS=open-url(ready 전 보류분).
    const initialDeepLink = extractDeepLinkFromArgv(process.argv) ?? takePendingDeepLink();
    const initialRoute = initialDeepLink ? parseDeepLink(initialDeepLink) : null;
    const win = createMainWindow(initialRoute?.webPath);
    registerContextMenu(win);
    registerPowerBlocker();
    buildAppMenu();
    createTray();
    registerBadge();
    registerNotifications();
    enableAutoLaunchOnce();
    initAutoUpdater();

    app.on('activate', () => {
      // macOS: X로 닫으면 창은 hide될 뿐 존재하므로(getAllWindows().length>0),
      // Dock 재클릭 시 새 창을 만들지 말고 숨겨진 창을 복원·포커스해야 한다.
      if (!require('electron').BrowserWindow.getAllWindows().length) createMainWindow();
      else focusMainWindow();
    });
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });
}
