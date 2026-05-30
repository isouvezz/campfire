import { session, desktopCapturer, type Session } from 'electron';

/**
 * getDisplayMedia 처리. macOS 15+/지원 Chromium은 OS 네이티브 피커(useSystemPicker),
 * 미지원 환경은 desktopCapturer로 첫 화면 폴백(커스텀 피커는 P1 후속에서 렌더러 UI로 확장).
 */
export function configureScreenShare(): void {
  const ses: Session = session.fromPartition('persist:campfire');

  ses.setDisplayMediaRequestHandler(
    (_request, callback) => {
      desktopCapturer
        .getSources({ types: ['screen', 'window'] })
        .then((sources) => {
          const screen = sources.find((s) => s.id.startsWith('screen:')) ?? sources[0];
          callback(screen ? { video: screen } : {});
        })
        .catch(() => callback({}));
    },
    // macOS에서 가능하면 OS 네이티브 SCContentSharingPicker 사용(소스 선택 UI).
    { useSystemPicker: true },
  );
}
