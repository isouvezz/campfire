import { Menu, app, shell } from 'electron';
import { focusMainWindow } from './window';

export function buildAppMenu(): void {
  const isMac = process.platform === 'darwin';
  const template: Electron.MenuItemConstructorOptions[] = [
    ...(isMac ? [{ role: 'appMenu' as const }] : []),
    { role: 'editMenu' },
    {
      label: 'View',
      submenu: [
        { role: 'reload' },
        ...(!app.isPackaged ? [{ role: 'toggleDevTools' as const }] : []),
        { type: 'separator' },
        { role: 'resetZoom' },
        { role: 'zoomIn' },
        { role: 'zoomOut' },
        { type: 'separator' },
        { role: 'togglefullscreen' },
      ],
    },
    { role: 'windowMenu' },
    {
      role: 'help',
      submenu: [
        { label: 'Campfire 웹에서 열기', click: () => void shell.openExternal('https://campfire.likelion.net') },
        { label: `버전 ${app.getVersion()}`, enabled: false },
      ],
    },
  ];
  void focusMainWindow; // 메뉴 단축키 확장 지점
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}
