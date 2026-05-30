import { app, ipcMain, nativeImage } from 'electron';
import { IPC } from './ipc';
import { getMainWindow } from './window';

export function registerBadge(): void {
  ipcMain.on(IPC.setBadge, (_event, count: number) => {
    const n = typeof count === 'number' && count > 0 ? Math.floor(count) : 0;
    // macOS dock 뱃지 + Linux Unity.
    app.setBadgeCount(n);
    // Windows: 작업표시줄 오버레이 아이콘(숫자 점). count 0이면 제거.
    if (process.platform === 'win32') {
      const win = getMainWindow();
      if (!win) return;
      win.setOverlayIcon(n > 0 ? nativeImage.createEmpty() : null, n > 0 ? `${n} unread` : '');
    }
  });
}
