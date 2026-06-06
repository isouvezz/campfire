/**
 * 단일 LiveKit 컨텍스트 정책 — 강의와 화상 채널(추후 라운지 포함)은 동시에 참여할 수 없다.
 *
 * 두 LiveKit 방을 동시에 띄우면 카메라/마이크 단일 장치 경합, 출석 캡쳐 오귀속(공유 captureStream),
 * 양쪽 오디오 중첩·에코가 발생한다(슬랙/디스코드도 통화는 한 번에 하나). 입장 시 다른 컨텍스트가
 * 활성이면 사용자 확인 후 기존을 떠나고 전환한다.
 */
export type RoomContext = 'lecture' | 'voice';

export interface ActiveRooms {
  lecture: boolean;
  voice: boolean;
}

/**
 * target 컨텍스트에 입장하려 할 때, 먼저 떠나야 하는 충돌 컨텍스트와 확인 메시지를 반환.
 * 충돌이 없으면(다른 컨텍스트 비활성, 또는 같은 컨텍스트 재입장) null → 바로 입장.
 */
export function resolveRoomSwitch(
  target: RoomContext,
  active: ActiveRooms,
): { conflict: RoomContext; message: string } | null {
  if (target === 'voice' && active.lecture) {
    return { conflict: 'lecture', message: '강의에 참여 중입니다. 강의에서 나가고 화상 채널에 참여할까요?' };
  }
  if (target === 'lecture' && active.voice) {
    return { conflict: 'voice', message: '화상 채널에 참여 중입니다. 화상 채널에서 나가고 강의에 참여할까요?' };
  }
  return null;
}
