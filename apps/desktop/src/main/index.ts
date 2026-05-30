import { app } from 'electron';
import { createMainWindow, focusMainWindow } from './window';
import { configureSessionPermissions } from './session';
import { configureScreenShare } from './screenshare';
import { buildAppMenu } from './menu';
import { createTray } from './tray';
import {
  registerProtocol,
  wireDeepLinkEvents,
  handleDeepLink,
  extractDeepLinkFromArgv,
} from './deeplink';
import { registerBadge } from './badge';
import { registerNotifications } from './notifications';
import { enableAutoLaunch } from './autolaunch';
import { initAutoUpdater } from './updater';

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
    createMainWindow();
    buildAppMenu();
    createTray();
    registerBadge();
    registerNotifications();
    enableAutoLaunch(true);
    initAutoUpdater();
    // Windows 콜드스타트(프로토콜 기동) argv 처리.
    handleDeepLink(extractDeepLinkFromArgv(process.argv));

    app.on('activate', () => {
      if (!require('electron').BrowserWindow.getAllWindows().length) createMainWindow();
    });
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });
}
