// @vitest-environment jsdom
import { describe, it, expect, vi, beforeEach, afterEach } from 'vitest';
import { render, screen, fireEvent, cleanup } from '@testing-library/react';

const setMicrophoneEnabled = vi.fn();
const setCameraEnabled = vi.fn();
const local = { isMicrophoneEnabled: true, isCameraEnabled: false, isLocal: true, joinedAt: new Date(), setMicrophoneEnabled, setCameraEnabled };

vi.mock('@livekit/components-react', () => ({
  useLocalParticipant: () => ({ localParticipant: local }),
  useTracks: () => [],
  VideoTrack: () => null,
}));

import { MobileCallBar } from './MobileCallBar';

beforeEach(() => {
  const slot = document.createElement('div');
  slot.id = 'mobile-callbar-slot';
  document.body.appendChild(slot);
});
afterEach(() => { cleanup(); document.getElementById('mobile-callbar-slot')?.remove(); vi.clearAllMocks(); });

describe('MobileCallBar', () => {
  it('채널명과 컨트롤을 슬롯에 렌더', () => {
    render(<MobileCallBar channelName="스터디룸" variant="voice" onLeave={() => {}} onExpand={() => {}} />);
    expect(screen.getByText('스터디룸')).toBeTruthy();
    expect(screen.getByLabelText('마이크 끄기')).toBeTruthy();
    expect(screen.getByLabelText('통화 나가기')).toBeTruthy();
  });
  it('마이크 버튼 클릭 시 setMicrophoneEnabled(false)', () => {
    render(<MobileCallBar channelName="스터디룸" variant="voice" onLeave={() => {}} onExpand={() => {}} />);
    fireEvent.click(screen.getByLabelText('마이크 끄기'));
    expect(setMicrophoneEnabled).toHaveBeenCalledWith(false);
  });
  it('나가기 클릭 시 onLeave', () => {
    const onLeave = vi.fn();
    render(<MobileCallBar channelName="스터디룸" variant="voice" onLeave={onLeave} onExpand={() => {}} />);
    fireEvent.click(screen.getByLabelText('통화 나가기'));
    expect(onLeave).toHaveBeenCalledOnce();
  });
  it('확장 클릭 시 onExpand', () => {
    const onExpand = vi.fn();
    render(<MobileCallBar channelName="스터디룸" variant="video" onLeave={() => {}} onExpand={onExpand} />);
    const [expandBtn] = screen.getAllByLabelText('통화 확장');
    fireEvent.click(expandBtn!);
    expect(onExpand).toHaveBeenCalled();
  });
});
