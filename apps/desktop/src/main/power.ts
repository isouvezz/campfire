import { ipcMain, powerSaveBlocker } from 'electron';
import { IPC } from './ipc';

let blockerId: number | null = null;

/** 통화 활성 시 디스플레이 잠금 방지(렌더러가 LiveKit 연결/해제 시 알림). */
export function registerPowerBlocker(): void {
  ipcMain.on(IPC.setCallActive, (_event, active: boolean) => {
    if (active && blockerId === null) {
      blockerId = powerSaveBlocker.start('prevent-display-sleep');
    } else if (!active && blockerId !== null) {
      if (powerSaveBlocker.isStarted(blockerId)) powerSaveBlocker.stop(blockerId);
      blockerId = null;
    }
  });
}
