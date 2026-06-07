import { BrowserWindow, shell, app } from 'electron';
import path from 'node:path';
import windowStateKeeper from 'electron-window-state';
import { APP_URL, ALLOWED_ORIGINS } from './config';
import { isInAppUrl } from './url-allow';

let mainWindow: BrowserWindow | null = null;

export function getMainWindow(): BrowserWindow | null {
  return mainWindow;
}

export function createMainWindow(startPath?: string): BrowserWindow {
  const state = windowStateKeeper({ defaultWidth: 1280, defaultHeight: 800 });

  mainWindow = new BrowserWindow({
    x: state.x,
    y: state.y,
    width: state.width,
    height: state.height,
    minWidth: 940,
    minHeight: 600,
    backgroundColor: '#1e1f22',
    show: false,
    // 디스코드형 커스텀 헤더: 네이티브 타이틀바·메뉴바를 숨기고, 웹앱이 상단에
    // 드래그 스트립(-webkit-app-region: drag)을 그린다. 창버튼은 OS 오버레이로 유지.
    titleBarStyle: 'hidden',
    titleBarOverlay: {
      color: '#1e1f22',
      symbolColor: '#b5bac1',
      height: 40,
    },
    autoHideMenuBar: true, // 메뉴(편집/보기 등) 단축키는 유지하되 바는 숨김(Alt로 노출)
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      partition: 'persist:campfire',
      backgroundThrottling: false,
      spellcheck: true,
    },
  });

  state.manage(mainWindow);
  mainWindow.once('ready-to-show', () => {
    if (!process.argv.includes('--hidden')) mainWindow?.show();
  });

  // 외부(비-Campfire) 링크는 기본 브라우저로, 같은 origin은 in-app 유지.
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (!isInAppUrl(url, ALLOWED_ORIGINS)) {
      void shell.openExternal(url);
      return { action: 'deny' };
    }
    return { action: 'allow' };
  });
  mainWindow.webContents.on('will-navigate', (event, url) => {
    if (!isInAppUrl(url, ALLOWED_ORIGINS)) {
      event.preventDefault();
      void shell.openExternal(url);
    }
  });

  mainWindow.webContents.on('did-fail-load', (_e, code, _desc, validatedURL) => {
    if (code === -3) return; // aborted (정상 네비)
    let failedOrigin = '';
    try {
      failedOrigin = new URL(validatedURL).origin;
    } catch {
      failedOrigin = '';
    }
    if (failedOrigin === new URL(APP_URL).origin) {
      const errorPage = path.join(__dirname, 'renderer', 'error.html');
      void mainWindow?.loadFile(errorPage, { query: { retry: APP_URL.replace(/\/$/, '') + '/c' } });
    }
  });

  mainWindow.webContents.on('render-process-gone', (_e, details) => {
    console.error('[desktop] renderer gone:', details.reason);
    // 크래시 시 에러 페이지로(사용자가 재시도 가능). reason 'clean-exit'면 무시.
    if (details.reason !== 'clean-exit' && mainWindow) {
      const errorPage = path.join(__dirname, 'renderer', 'error.html');
      void mainWindow.loadFile(errorPage, { query: { retry: APP_URL.replace(/\/$/, '') + '/c' } });
    }
  });
  mainWindow.webContents.on('unresponsive', () => console.warn('[desktop] renderer unresponsive'));

  mainWindow.on('close', (event) => {
    // 명시적 종료(app.isQuitting)가 아니면 트레이로 최소화.
    if (!(app as unknown as { isQuitting?: boolean }).isQuitting) {
      event.preventDefault();
      mainWindow?.hide();
    }
  });

  // 기본 진입은 앱(/c) — 루트 /는 공개 랜딩이 됨. 딥링크(startPath)가 있으면 그 경로로.
  void mainWindow.loadURL(APP_URL.replace(/\/$/, '') + (startPath || '/c'));
  mainWindow.on('closed', () => {
    mainWindow = null;
  });
  return mainWindow;
}

/** 창을 복원·포커스(딥링크/2차 기동/알림 클릭 공용). */
export function focusMainWindow(): void {
  if (!mainWindow) return;
  if (mainWindow.isMinimized()) mainWindow.restore();
  if (!mainWindow.isVisible()) mainWindow.show();
  mainWindow.focus();
}
