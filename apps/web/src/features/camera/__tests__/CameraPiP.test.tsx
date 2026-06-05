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
    vi.unstubAllGlobals();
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

  it('모바일 + 최소화 → 컨트롤 없는 얼굴 버블, 클릭 시 펼침', () => {
    vi.stubGlobal('matchMedia', vi.fn().mockImplementation((q: string) => ({
      matches: q.includes('max-width: 767px'),
      media: q, onchange: null,
      addEventListener: vi.fn(), removeEventListener: vi.fn(),
      addListener: vi.fn(), removeListener: vi.fn(), dispatchEvent: vi.fn(),
    })));
    localStorage.setItem('campfire:camera-pip-minimized:v1', '1');
    const fakeStream = {} as MediaStream;
    useCameraStore.setState({ localStream: fakeStream, localEnabled: true, userEnabled: true });

    const { getByLabelText, queryByLabelText, container } = render(<CameraPiP />);
    // 접힘 버블 = '카메라 펼치기' 버튼, 얼굴 비디오만(컨트롤 없음)
    expect(getByLabelText('카메라 펼치기')).toBeTruthy();
    expect(queryByLabelText('카메라 끄기')).toBeNull();
    expect(queryByLabelText('카메라 영역 복원')).toBeNull();
    expect(container.querySelector('video')).toBeTruthy();

    // 클릭 → 최소화 해제(펼침)
    act(() => { getByLabelText('카메라 펼치기').click(); });
    expect(localStorage.getItem('campfire:camera-pip-minimized:v1')).toBe('0');
    expect(queryByLabelText('카메라 펼치기')).toBeNull();
  });

  it('회귀: 접힌 채로 처음 표시된 뒤 펼치면 pos가 재계산돼 보이고 클릭 가능해야 한다', () => {
    // 운영 재현: monitoring OFF로 처음엔 미렌더 → 접힘(dockTop) 상태로 뒤늦게 표시되며
    // 그 시점 containerRef가 없어 pos가 null로 남는다. 펼침 전환 시 layout effect가
    // 재실행되지 않으면 펼친 PiP가 opacity:0 / pointer-events:none 으로 안 보인다(#214 회귀).
    vi.stubGlobal('matchMedia', vi.fn().mockImplementation((q: string) => ({
      matches: q.includes('max-width: 767px'),
      media: q, onchange: null,
      addEventListener: vi.fn(), removeEventListener: vi.fn(),
      addListener: vi.fn(), removeListener: vi.fn(), dispatchEvent: vi.fn(),
    })));
    localStorage.setItem('campfire:camera-pip-minimized:v1', '1');

    // 클래스 로드 전: monitoring OFF + 카메라 OFF → 컨테이너 미렌더(펼친 div가 한 번도 마운트 안 됨)
    useCameraStore.setState({ monitoringEnabled: false, localStream: null, localEnabled: false, userEnabled: true, isInRoom: false });
    const { container, queryByLabelText } = render(<CameraPiP />);
    expect(container.firstChild).toBeNull();

    // 클래스 로드 완료 → monitoring ON + stream → 접힘 버블로 뒤늦게 표시
    const fakeStream = {} as MediaStream;
    act(() => {
      useCameraStore.setState({ monitoringEnabled: true, localStream: fakeStream, localEnabled: true });
    });
    expect(queryByLabelText('카메라 펼치기')).toBeTruthy();

    // 접힘 버블 탭 → 펼침. 펼친 PiP는 보여야(opacity≠0) 하고 클릭 가능(pointer-events≠none)해야 한다.
    act(() => { (queryByLabelText('카메라 펼치기') as HTMLElement).click(); });
    const pip = container.firstChild as HTMLElement;
    expect(pip).not.toBeNull();
    expect(pip.style.opacity).not.toBe('0');
    expect(pip.style.pointerEvents).not.toBe('none');
  });
});
