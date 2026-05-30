import { app } from 'electron';
import { PROTOCOL, APP_URL } from './config';
import { parseDeepLink } from './deeplink-parse';
import { getMainWindow, focusMainWindow, createMainWindow } from './window';
import { IPC } from './ipc';

export function registerProtocol(): void {
  if (process.defaultApp && process.argv.length >= 2) {
    app.setAsDefaultProtocolClient(PROTOCOL, process.execPath, [process.argv[1] as string]);
  } else {
    app.setAsDefaultProtocolClient(PROTOCOL);
  }
}

/** 딥링크 URL을 받아 창을 그 경로로 이동시킨다(없으면 생성). */
export function handleDeepLink(rawUrl: string | undefined): void {
  if (!rawUrl) return;
  const route = parseDeepLink(rawUrl);
  if (!route) return;

  let win = getMainWindow();
  if (!win) {
    createMainWindow();
    win = getMainWindow();
  }
  focusMainWindow();
  // SSO/네비 모두 web 상대경로 → APP_URL에 붙여 로드. (web의 기존 SSO 라우트가 처리)
  void win?.loadURL(APP_URL.replace(/\/$/, '') + route.webPath);
  // 이미 로드된 SPA라면 IPC로 클라이언트 라우팅도 시도(중복 무해).
  win?.webContents.send(IPC.deepLink, route.webPath);
}

/** macOS: open-url 이벤트. Windows/Linux: argv(2차 기동). */
export function wireDeepLinkEvents(): void {
  app.on('open-url', (event, url) => {
    event.preventDefault();
    handleDeepLink(url);
  });
}

/** Windows 2차 기동 argv에서 campfire:// 추출. */
export function extractDeepLinkFromArgv(argv: string[]): string | undefined {
  return argv.find((a) => a.startsWith(`${PROTOCOL}://`));
}
