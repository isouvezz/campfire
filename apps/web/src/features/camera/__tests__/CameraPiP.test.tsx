// @vitest-environment jsdom
import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { render, cleanup, act } from '@testing-library/react';
import { CameraPiP } from '../components/CameraPiP';
import { useCameraStore } from '../store';

// useSession은 next-auth/react에서 가져옴 — 테스트에선 mock
vi.mock('next-auth/react', () => ({
  useSession: () => ({ data: { user: { name: '홍길동' } }, status: 'authenticated' }),
}));

function resetStore() {
  useCameraStore.setState({
    localStream: null,
    localEnabled: false,
    permissionState: 'unknown',
    isInRoom: false,
    userEnabled: true,
    monitoringEnabled: true,
  });
}

describe('CameraPiP', () => {
  beforeEach(() => {
    resetStore();
    localStorage.clear();
  });
  afterEach(() => {
    cleanup();
  });

  it('isInRoom true → 아무 것도 렌더하지 않음 (룸 PiP가 대신 노출)', () => {
    const fakeStream = {} as MediaStream;
    useCameraStore.setState({ localStream: fakeStream, isInRoom: true });
    const { container } = render(<CameraPiP />);
    expect(container.firstChild).toBeNull();
  });

  it('localStream null → PIP 노출 + placeholder (이름 이니셜)', () => {
    const { container, getByText } = render(<CameraPiP />);
    expect(container.querySelector('video')).toBeNull();
    expect(getByText('홍')).toBeTruthy();
    expect(getByText('카메라 꺼짐')).toBeTruthy();
  });

  it('카메라 OFF (userEnabled=false) → PIP 노출 + placeholder', () => {
    const fakeStream = {} as MediaStream;
    useCameraStore.setState({ localStream: fakeStream, localEnabled: true, userEnabled: false });
    const { container, getByText } = render(<CameraPiP />);
    expect(container.querySelector('video')).toBeNull();
    expect(getByText('카메라 꺼짐')).toBeTruthy();
  });

  it('stream 있고 ON 상태(userEnabled+localEnabled) → <video> 렌더', () => {
    const fakeStream = {} as MediaStream;
    useCameraStore.setState({ localStream: fakeStream, localEnabled: true, userEnabled: true, isInRoom: false });
    const { container } = render(<CameraPiP />);
    expect(container.querySelector('video')).not.toBeNull();
  });

  it('<video>는 autoPlay/muted/playsInline + srcObject', () => {
    const fakeStream = { id: 'fake-stream' } as unknown as MediaStream;
    useCameraStore.setState({ localStream: fakeStream, localEnabled: true, userEnabled: true, isInRoom: false });
    const { container } = render(<CameraPiP />);
    const video = container.querySelector('video') as HTMLVideoElement;
    expect(video).not.toBeNull();
    expect(video.autoplay).toBe(true);
    expect(video.muted).toBe(true);
    expect(video.playsInline).toBe(true);
    expect(video.srcObject).toBe(fakeStream);
  });

  it('하단 컨트롤바에 카메라 토글 버튼 노출 (강의 PIP 패턴)', () => {
    const { getByRole } = render(<CameraPiP />);
    // OFF 상태(기본)
    expect(getByRole('button', { name: '카메라 켜기' })).toBeTruthy();
  });

  it('monitoringEnabled=false + 카메라 OFF → PIP 미렌더 (자동 노출 금지)', () => {
    useCameraStore.setState({ monitoringEnabled: false, localEnabled: false, userEnabled: false, isInRoom: false });
    const { container } = render(<CameraPiP />);
    expect(container.firstChild).toBeNull();
  });

  it('monitoringEnabled=false 이지만 수동으로 켠 경우(userEnabled+localEnabled) → PIP 렌더', () => {
    const fakeStream = {} as MediaStream;
    useCameraStore.setState({ monitoringEnabled: false, localStream: fakeStream, localEnabled: true, userEnabled: true, isInRoom: false });
    const { getByText } = render(<CameraPiP />);
    expect(getByText('내 카메라')).toBeTruthy();
  });

  it('마운트 시 OFF → 뒤늦게 monitoringEnabled true가 돼도 pos 계산됨(opacity 0 클릭차단 회귀 가드)', () => {
    // 클래스 로드 전: 모니터링 OFF → 컨테이너 미렌더
    useCameraStore.setState({ monitoringEnabled: false, userEnabled: true, localEnabled: false, isInRoom: false });
    const { container } = render(<CameraPiP />);
    expect(container.firstChild).toBeNull();

    // 클래스 로드 완료로 뒤늦게 모니터링 ON — pos useLayoutEffect가 재실행돼야 한다.
    const fakeStream = {} as MediaStream;
    act(() => {
      useCameraStore.setState({ monitoringEnabled: true, localStream: fakeStream, localEnabled: true });
    });
    const pip = container.firstChild as HTMLElement;
    expect(pip).not.toBeNull();
    // 수정 전: useLayoutEffect([])가 재실행 안 돼 pos=null → opacity 0 + pointer-events auto로 좌상단 클릭 차단.
    expect(pip.style.opacity).not.toBe('0');
    expect(pip.style.pointerEvents).not.toBe('none');
  });
});
