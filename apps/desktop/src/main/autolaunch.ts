import { app } from 'electron';

/** 로그인 시 자동 시작(트레이로 조용히). v1 기본 ON, 메뉴/설정 토글은 후속. */
export function enableAutoLaunch(enabled = true): void {
  if (!app.isPackaged) return; // 개발 빌드는 미적용
  app.setLoginItemSettings({ openAtLogin: enabled, openAsHidden: true, args: ['--hidden'] });
}
