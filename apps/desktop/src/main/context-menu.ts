import { Menu, MenuItem, type BrowserWindow } from 'electron';

/** 채팅 입력창 등에서 우클릭 복사/붙여넣기/맞춤법 제안을 제공(Electron 기본 메뉴 없음). */
export function registerContextMenu(win: BrowserWindow): void {
  win.webContents.on('context-menu', (_event, params) => {
    const menu = new Menu();
    // 맞춤법 제안(있을 때 최상단).
    for (const suggestion of params.dictionarySuggestions) {
      menu.append(new MenuItem({ label: suggestion, click: () => win.webContents.replaceMisspelling(suggestion) }));
    }
    if (params.dictionarySuggestions.length > 0) menu.append(new MenuItem({ type: 'separator' }));
    if (params.isEditable) {
      menu.append(new MenuItem({ role: 'cut', enabled: params.editFlags.canCut }));
    }
    menu.append(new MenuItem({ role: 'copy', enabled: params.editFlags.canCopy }));
    if (params.isEditable) {
      menu.append(new MenuItem({ role: 'paste', enabled: params.editFlags.canPaste }));
      menu.append(new MenuItem({ type: 'separator' }));
      menu.append(new MenuItem({ role: 'selectAll' }));
    }
    if (menu.items.length > 0) menu.popup({ window: win });
  });
}
