import { autoUpdater } from 'electron-updater';
import { app, ipcMain } from 'electron';
import { getMainWindow } from './window';
import { IPC } from './ipc';

const SIX_HOURS = 6 * 60 * 60 * 1000;

/**
 * 자동업데이트: 기동 시 + 6시간마다 확인, 백그라운드 다운로드.
 * 다운로드 완료 시 웹에 알려 "지금 재시작하여 설치" 배너를 띄운다.
 * 사용자가 무시해도 autoInstallOnAppQuit으로 다음 완전 종료 시 설치(폴백).
 */
export function initAutoUpdater(): void {
  // 웹→메인: 즉시 재시작 설치(개발 빌드에서도 핸들러는 등록하되 no-op 방지 위해 isPackaged 가드).
  ipcMain.on(IPC.restartToUpdate, () => {
    if (!app.isPackaged) return;
    // before-quit이 app.isQuitting=true로 설정 → window close 핸들러가 hide 대신 종료 허용.
    autoUpdater.quitAndInstall();
  });

  if (!app.isPackaged) return; // 개발 빌드는 실제 업데이트 체크 제외
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.on('error', (err) => console.error('[updater]', err?.message ?? err));
  autoUpdater.on('update-downloaded', (info) => {
    // eslint-disable-next-line no-console
    console.log('[updater] update downloaded:', info.version);
    getMainWindow()?.webContents.send(IPC.updateDownloaded, info.version);
  });

  const check = (): void => {
    autoUpdater.checkForUpdates().catch((e) => console.error('[updater] check 실패', e));
  };
  check();
  setInterval(check, SIX_HOURS);
}
