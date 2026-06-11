import { create } from 'zustand';

export type CameraPermissionState = 'granted' | 'denied' | 'prompt' | 'unknown';

interface CameraStore {
  localStream: MediaStream | null;
  localEnabled: boolean;
  permissionState: CameraPermissionState;
  isInRoom: boolean;
  /** 채팅(상시) 카메라 의도. AppShell PiP 토글로 변경. default true (출석용 기본 ON 정책). */
  userEnabled: boolean;
  /**
   * 강의/화상 룸 카메라 의도. **default false** — 입장 시 프라이버시 우선 OFF로 시작(준비 후 직접 ON).
   * userEnabled(채팅·출석)와 분리: 채팅 출석 카메라는 켜둔 채 룸 입장만 OFF로 둘 수 있게 한다.
   * 같은 세션 재입장은 메모리값으로 직전 상태 유지, 새로고침은 rejoin 마커로 복원.
   */
  roomCameraOn: boolean;
  /**
   * 캡쳐 트리거 대상 stream. 채팅에선 localStream과 동일, 강의·라운지에선 LiveKit 본인 카메라 stream.
   * 강의·라운지 진입 시 RoomCameraSync가 set, 떠날 때 clear.
   * spec: docs/superpowers/specs/2026-05-20-camera-captures.md
   */
  captureStream: MediaStream | null;
  /**
   * 캡쳐 귀속 클래스. 룸(강의/화상/라운지) 진입 시 RoomCameraSync가 그 방의 실제 클래스로 set,
   * 떠나면 null. 캡쳐 업로드는 이 값을 우선 사용(없으면 쿠키/라우트 클래스 폴백) — 화상채널을 켠 채
   * 다른 클래스를 보면 captureStream은 화상룸인데 쿠키는 보던 클래스라 오귀속되던 것 방지.
   */
  captureClassId: string | null;
  /** 카메라 OFF로 캡쳐 못 했고 다른 기기도 안 찍었을 때 띄울 모달 대상. */
  pendingCaptureModal: { jobId: string; classId: string } | null;
  /** 현재 클래스에서 수강생(STUDENT)인지. true일 때만 카메라 OFF 알림 모달 표시(나머지 역할·ADMIN은 미표시). */
  viewerIsStudent: boolean;
  /**
   * 현재 클래스의 카메라 자동 캡쳐 모니터링 사용 여부. false면 자동 시작·캡쳐·난입 모달 중단.
   * 기본 false — 클래스의 cameraCaptureEnabled가 로드되어 명시 true일 때만 ON(AppShell effect).
   * 기본 true이면 캡쳐 비활성 클래스에서도 로드 전 잠깐 카메라가 켜졌다 꺼지는 플래시가 생긴다.
   */
  monitoringEnabled: boolean;
  setMonitoringEnabled: (v: boolean) => void;
  /** 본인 카메라 얼굴 검출 상태. true=감지, false=미감지, null=검출 비활성(카메라/토글 OFF). presence 자동 구동 신호. */
  facePresent: boolean | null;
  setFacePresent: (v: boolean | null) => void;

  setLocalStream: (stream: MediaStream | null) => void;
  setPermissionState: (state: CameraPermissionState) => void;
  setIsInRoom: (active: boolean) => void;
  setUserEnabled: (enabled: boolean) => void;
  setRoomCameraOn: (on: boolean) => void;
  setCaptureStream: (stream: MediaStream | null) => void;
  setCaptureClassId: (v: string | null) => void;
  setPendingCaptureModal: (v: { jobId: string; classId: string } | null) => void;
  setViewerIsStudent: (v: boolean) => void;
}

export const useCameraStore = create<CameraStore>((set) => ({
  localStream: null,
  localEnabled: false,
  permissionState: 'unknown',
  isInRoom: false,
  userEnabled: true,
  roomCameraOn: false,
  captureStream: null,
  captureClassId: null,
  pendingCaptureModal: null,
  viewerIsStudent: false,
  monitoringEnabled: false,
  facePresent: null,

  // localStream이 변경되면 채팅 모드에서도 captureStream을 mirror.
  // 강의·라운지(isInRoom=true)일 땐 RoomCameraSync가 captureStream을 override함.
  setLocalStream: (stream) =>
    set((s) => ({
      localStream: stream,
      localEnabled: stream !== null,
      captureStream: s.isInRoom ? s.captureStream : stream,
    })),
  setPermissionState: (permissionState) => set({ permissionState }),
  setIsInRoom: (isInRoom) =>
    set((s) => ({
      isInRoom,
      // room 떠날 때 captureStream 정리 — RoomCameraSync가 다시 마운트하면 set
      captureStream: isInRoom ? s.captureStream : s.localStream,
    })),
  setUserEnabled: (userEnabled) => set({ userEnabled }),
  setRoomCameraOn: (roomCameraOn) => set({ roomCameraOn }),
  setCaptureStream: (captureStream) => set({ captureStream }),
  setCaptureClassId: (captureClassId) => set({ captureClassId }),
  setPendingCaptureModal: (pendingCaptureModal) => set({ pendingCaptureModal }),
  setViewerIsStudent: (viewerIsStudent) => set({ viewerIsStudent }),
  setMonitoringEnabled: (monitoringEnabled) => set({ monitoringEnabled }),
  setFacePresent: (facePresent) => set({ facePresent }),
}));
