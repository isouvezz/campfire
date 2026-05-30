import { app } from 'electron';
import { createMainWindow, focusMainWindow } from './window';
import { configureSessionPermissions } from './session';
import { configureScreenShare } from './screenshare';

// 단일 인스턴스 — 2차 기동은 기존 창 포커스(딥링크는 Task 10에서 처리).
const gotLock = app.requestSingleInstanceLock();
if (!gotLock) {
  app.quit();
} else {
  app.on('second-instance', () => focusMainWindow());

  app.whenReady().then(() => {
    configureSessionPermissions();
    configureScreenShare();
    createMainWindow();

    app.on('activate', () => {
      if (!require('electron').BrowserWindow.getAllWindows().length) createMainWindow();
    });
  });

  app.on('window-all-closed', () => {
    if (process.platform !== 'darwin') app.quit();
  });
}
