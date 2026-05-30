import { Tray, Menu, app, nativeImage } from 'electron';
import path from 'node:path';
import { focusMainWindow } from './window';

let tray: Tray | null = null;

export function createTray(): void {
  const icon = nativeImage.createFromPath(path.join(__dirname, '..', 'build', 'icon.png')).resize({ width: 18, height: 18 });
  tray = new Tray(icon);
  tray.setToolTip('Campfire');
  tray.setContextMenu(
    Menu.buildFromTemplate([
      { label: '열기', click: () => focusMainWindow() },
      { type: 'separator' },
      { label: '종료', click: () => { (app as unknown as { isQuitting?: boolean }).isQuitting = true; app.exit(0); } },
    ]),
  );
  tray.on('click', () => focusMainWindow());
}
