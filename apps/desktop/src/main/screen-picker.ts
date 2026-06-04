import { BrowserWindow, ipcMain, type IpcMainEvent, type DesktopCapturerSource } from 'electron';
import path from 'node:path';
import { IPC } from './ipc';

export interface PickerChoice {
  sourceId: string;
  withAudio: boolean;
}

/**
 * 화면공유 소스 선택 모달을 띄우고 사용자의 선택을 기다린다.
 * 선택 시 { sourceId, withAudio }, 취소/창닫힘 시 null. 콜백 무한대기 방지를 위해 항상 resolve된다.
 */
export function openScreenPicker(
  parent: BrowserWindow | null,
  sources: DesktopCapturerSource[],
  opts: { allowAudio: boolean },
): Promise<PickerChoice | null> {
  return new Promise((resolve) => {
    const win = new BrowserWindow({
      parent: parent ?? undefined,
      modal: parent != null,
      width: 760,
      height: 560,
      resizable: false,
      minimizable: false,
      maximizable: false,
      frame: false,
      backgroundColor: '#1e1f22',
      show: false,
      title: '화면 공유',
      webPreferences: {
        preload: path.join(__dirname, 'picker-preload.js'),
        contextIsolation: true,
        sandbox: true,
        nodeIntegration: false,
      },
    });

    let settled = false;
    function finish(value: PickerChoice | null): void {
      if (settled) return;
      settled = true;
      ipcMain.removeListener(IPC.pickerChoose, onChoose);
      if (!win.isDestroyed()) win.close();
      resolve(value);
    }
    function onChoose(event: IpcMainEvent, payload: PickerChoice | null): void {
      if (event.sender !== win.webContents) return; // 이 모달의 메시지만 수락
      finish(payload);
    }

    ipcMain.on(IPC.pickerChoose, onChoose);
    win.on('closed', () => finish(null));
    win.once('ready-to-show', () => win.show());

    void win
      .loadFile(path.join(__dirname, 'renderer', 'picker.html'))
      .then(() => {
        win.webContents.send(IPC.pickerSources, {
          allowAudio: opts.allowAudio,
          sources: sources.map((s) => ({
            id: s.id,
            name: s.name,
            type: s.id.startsWith('screen:') ? 'screen' : 'window',
            thumbnail: s.thumbnail.toDataURL(),
          })),
        });
      })
      .catch(() => finish(null));
  });
}
