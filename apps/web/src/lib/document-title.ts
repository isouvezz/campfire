/**
 * 브라우저 탭 타이틀 — 슬랙식 "채널 먼저, 클래스 뒤(대시)". 안읽음 수 (N)은 앞에 유지.
 *
 *  채팅:   (3) # 공지사항 - 9기 백엔드
 *  DM:     (1) @ 김재헌 - 9기 백엔드
 *  음성:   🔊 잡담방 - 9기 백엔드
 *  강의탭: 9기 백엔드 - 강의
 *  선택없음: Campfire
 *
 * className은 브랜딩 텍스트가 아니라 실제 클래스명을 우선 넣는다(브랜딩은 플랫폼명으로 폴백돼
 * "CAMPFIRE" 고정으로 보였던 원인). 빈 값이면 'Campfire'로 폴백.
 */
export interface DocumentTitleInput {
  className: string | null;
  channelName: string | null;
  /** selectedChannel.type — 'DM' | 'VOICE' | 그 외(채팅 채널). null이면 채널 미선택. */
  channelType: string | null;
  activeTab: string;
  unreadCount: number;
  /** 안읽음 fetch 완료 전엔 (N)을 붙이지 않아 0→N 깜빡임 방지. */
  unreadLoaded: boolean;
}

export function buildDocumentTitle(input: DocumentTitleInput): string {
  const cls = input.className && input.className.trim() ? input.className.trim() : 'Campfire';

  let base: string;
  if (input.channelName && input.channelType) {
    const prefix = input.channelType === 'DM' ? '@ ' : input.channelType === 'VOICE' ? '🔊 ' : '# ';
    base = `${prefix}${input.channelName} - ${cls}`;
  } else if (input.activeTab === 'video') {
    base = `${cls} - 강의`;
  } else {
    base = cls;
  }

  if (!input.unreadLoaded || input.unreadCount <= 0) return base;
  const n = input.unreadCount > 99 ? '99+' : String(input.unreadCount);
  return `(${n}) ${base}`;
}
