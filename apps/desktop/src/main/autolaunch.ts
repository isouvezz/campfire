import { app } from 'electron';
import { existsSync, writeFileSync } from 'node:fs';
import path from 'node:path';

/** 최초 1회만 로그인 자동시작 설정(이후 사용자가 OS에서 끄면 존중). */
export function enableAutoLaunchOnce(): void {
  if (!app.isPackaged) return;
  const marker = path.join(app.getPath('userData'), '.autolaunch-initialized');
  if (existsSync(marker)) return;
  app.setLoginItemSettings({ openAtLogin: true, openAsHidden: true, args: ['--hidden'] });
  try {
    writeFileSync(marker, '1');
  } catch {
    /* 마커 실패해도 치명적 아님 */
  }
}
