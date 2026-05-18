import { create } from 'zustand';

export type CameraPermissionState = 'granted' | 'denied' | 'prompt' | 'unknown';

interface CameraStore {
  localStream: MediaStream | null;
  localEnabled: boolean;
  permissionState: CameraPermissionState;
  isInRoom: boolean;
  /** 사용자가 명시적으로 카메라를 끈 상태. AppShell 토글 버튼으로 변경. default true (캠프파이어 기본 ON 정책). */
  userEnabled: boolean;

  setLocalStream: (stream: MediaStream | null) => void;
  setPermissionState: (state: CameraPermissionState) => void;
  setIsInRoom: (active: boolean) => void;
  setUserEnabled: (enabled: boolean) => void;
}

export const useCameraStore = create<CameraStore>((set) => ({
  localStream: null,
  localEnabled: false,
  permissionState: 'unknown',
  isInRoom: false,
  userEnabled: true,

  setLocalStream: (stream) =>
    set({ localStream: stream, localEnabled: stream !== null }),
  setPermissionState: (permissionState) => set({ permissionState }),
  setIsInRoom: (isInRoom) => set({ isInRoom }),
  setUserEnabled: (userEnabled) => set({ userEnabled }),
}));
