import { contextBridge, ipcRenderer } from 'electron';
import { IPC } from '../main/ipc';

const api = {
  isDesktop: true as const,
  // 이 빌드가 네이티브 타이틀바/메뉴바를 숨기고 커스텀 헤더(드래그 스트립)를 기대함을 표시.
  // 웹은 이 플래그가 true일 때만 드래그 스트립을 렌더 → 구버전 셸(플래그 없음)과 역호환.
  customTitleBar: true as const,
  appVersion: process.env['CAMPFIRE_APP_VERSION'] ?? '',
  /** 웹 → 메인: 미읽음 수 네이티브 뱃지. */
  setBadge(count: number): void {
    ipcRenderer.send(IPC.setBadge, Math.max(0, Math.floor(count)));
  },
  /** 메인 → 웹: campfire:// 딥링크 도착(라우팅 경로 전달). */
  onDeepLink(cb: (path: string) => void): void {
    ipcRenderer.on(IPC.deepLink, (_e, p: string) => cb(p));
  },
  /** 메인 → 웹: 네이티브 알림 클릭(해당 경로로 네비). */
  onNotificationActivated(cb: (path: string) => void): void {
    ipcRenderer.on(IPC.notificationActivated, (_e, p: string) => cb(p));
  },
  /** 웹 → 메인: 알림 클릭 시 창 포커스 + 해당 경로 라우팅 요청. */
  focusAndNavigate(path: string): void {
    ipcRenderer.send(IPC.focusAndNavigate, path);
  },
  /** 웹 → 메인: 통화 활성/비활성 알림(디스플레이 잠금 방지). */
  setCallActive(active: boolean): void {
    ipcRenderer.send(IPC.setCallActive, active);
  },
  /** 메인 → 웹: 업데이트 다운로드 완료(새 버전 문자열). 배너 표시용. */
  onUpdateDownloaded(cb: (version: string) => void): void {
    ipcRenderer.on(IPC.updateDownloaded, (_e, v: string) => cb(v));
  },
  /** 웹 → 메인: 지금 재시작하여 업데이트 설치. */
  restartToUpdate(): void {
    ipcRenderer.send(IPC.restartToUpdate);
  },
};

export type CampfireDesktopApi = typeof api;
contextBridge.exposeInMainWorld('campfireDesktop', api);
