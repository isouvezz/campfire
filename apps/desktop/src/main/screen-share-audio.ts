/**
 * 화면공유 시스템 오디오(loopback) 캡처 제약 결정.
 * Electron setDisplayMediaRequestHandler 콜백의 audio 필드 'loopback'은 Windows에서만 지원된다.
 * macOS/Linux는 이 방식의 시스템 오디오 캡처를 지원하지 않으므로 undefined(오디오 없음).
 */
export function screenShareAudio(
  withAudio: boolean,
  platform: NodeJS.Platform,
): 'loopback' | undefined {
  return withAudio && platform === 'win32' ? 'loopback' : undefined;
}
