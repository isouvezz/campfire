import { autoUpdater } from 'electron-updater';
import { app } from 'electron';

const SIX_HOURS = 6 * 60 * 60 * 1000;

/** 자동업데이트: 기동 시 + 6시간마다 확인, 백그라운드 다운로드, 종료 시 설치. */
export function initAutoUpdater(): void {
  if (!app.isPackaged) return; // 개발 빌드 제외
  autoUpdater.autoDownload = true;
  autoUpdater.autoInstallOnAppQuit = true;
  autoUpdater.on('error', (err) => console.error('[updater]', err?.message ?? err));

  const check = (): void => {
    autoUpdater.checkForUpdates().catch((e) => console.error('[updater] check 실패', e));
  };
  check();
  setInterval(check, SIX_HOURS);
}
