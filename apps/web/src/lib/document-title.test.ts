import { describe, it, expect } from 'vitest';
import { buildDocumentTitle } from './document-title';

const baseInput = {
  className: '9기 백엔드',
  channelName: null as string | null,
  channelType: null as string | null,
  activeTab: 'chat',
  unreadCount: 0,
  unreadLoaded: true,
};

describe('buildDocumentTitle (슬랙식 채널-클래스)', () => {
  it('채팅 채널: # 채널 - 클래스', () => {
    expect(buildDocumentTitle({ ...baseInput, channelName: '공지사항', channelType: 'TEXT' }))
      .toBe('# 공지사항 - 9기 백엔드');
  });

  it('DM: @ 상대 - 클래스', () => {
    expect(buildDocumentTitle({ ...baseInput, channelName: '김재헌', channelType: 'DM' }))
      .toBe('@ 김재헌 - 9기 백엔드');
  });

  it('음성 채널: 🔊 채널 - 클래스', () => {
    expect(buildDocumentTitle({ ...baseInput, channelName: '잡담방', channelType: 'VOICE' }))
      .toBe('🔊 잡담방 - 9기 백엔드');
  });

  it('강의 탭(채널 없음): 클래스 - 강의', () => {
    expect(buildDocumentTitle({ ...baseInput, activeTab: 'video' }))
      .toBe('9기 백엔드 - 강의');
  });

  it('채널·강의탭 아님: 클래스명만', () => {
    expect(buildDocumentTitle({ ...baseInput, activeTab: 'chat' })).toBe('9기 백엔드');
  });

  it('클래스명 없음 → Campfire 폴백', () => {
    expect(buildDocumentTitle({ ...baseInput, className: null })).toBe('Campfire');
    expect(buildDocumentTitle({ ...baseInput, className: '  ' })).toBe('Campfire');
  });

  it('안읽음 수 (N) 접두 (로드 완료 + count>0)', () => {
    expect(buildDocumentTitle({ ...baseInput, channelName: '공지', channelType: 'TEXT', unreadCount: 3 }))
      .toBe('(3) # 공지 - 9기 백엔드');
    expect(buildDocumentTitle({ ...baseInput, unreadCount: 150 })).toBe('(99+) 9기 백엔드');
  });

  it('안읽음 미로드 시 (N) 미표시(깜빡임 방지)', () => {
    expect(buildDocumentTitle({ ...baseInput, unreadCount: 5, unreadLoaded: false })).toBe('9기 백엔드');
  });

  it('채널 타입만 있고 이름 없으면 채널 분기 안 탐', () => {
    expect(buildDocumentTitle({ ...baseInput, channelName: null, channelType: 'TEXT' })).toBe('9기 백엔드');
  });
});
