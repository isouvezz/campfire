import { ipcMain } from 'electron';
import { IPC } from './ipc';
import { focusMainWindow, getMainWindow } from './window';

/**
 * 웹의 Notification API는 Electron이 네이티브로 자동 표시한다.
 * 클릭 시 web이 preload 브리지로 알린 경로(IPC.focusAndNavigate)를 받아 창을 포커스하고
 * 클라이언트 라우팅 이벤트를 되쏜다.
 */
export function registerNotifications(): void {
  ipcMain.on(IPC.focusAndNavigate, (_event, path: string) => {
    focusMainWindow();
    if (typeof path === 'string' && path.startsWith('/')) {
      getMainWindow()?.webContents.send(IPC.notificationActivated, path);
    }
  });
}
