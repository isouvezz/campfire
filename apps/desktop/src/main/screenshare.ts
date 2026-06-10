import { session, desktopCapturer, type Session } from 'electron';
import { getMainWindow } from './window';
import { openScreenPicker } from './screen-picker';
import { screenShareAudio } from './screen-share-audio';

// 동시 화면공유 요청에 모달이 중첩 생성되는 것을 막는 가드.
let pickerOpen = false;

/**
 * getDisplayMedia 처리.
 * - macOS 15+: useSystemPicker가 OS 네이티브 피커로 처리(이 핸들러는 호출되지 않음).
 * - Windows/Linux(및 구 macOS 폴백): desktopCapturer 소스를 커스텀 모달 피커로 선택.
 *   Windows에서 "시스템 소리 공유" 선택 시 loopback 오디오 동반.
 */
export function configureScreenShare(): void {
  const ses: Session = session.fromPartition('persist:campfire');

  ses.setDisplayMediaRequestHandler(
    (_request, callback) => {
      if (pickerOpen) {
        callback({});
        return;
      }
      pickerOpen = true;
      desktopCapturer
        .getSources({
          types: ['screen', 'window'],
          thumbnailSize: { width: 320, height: 180 },
        })
        .then(async (sources) => {
          const choice = await openScreenPicker(getMainWindow(), sources, {
            allowAudio: process.platform === 'win32',
          });
          if (!choice) {
            callback({});
            return;
          }
          const source = sources.find((s) => s.id === choice.sourceId);
          if (!source) {
            callback({});
            return;
          }
          // audio: undefined를 콜백 객체에 넣으면 스트림 생성이 거부되어 화면공유가 조용히 실패한다.
          // 시스템 소리 미선택(loopback 없음) 시에는 audio 키 자체를 빼서 영상만 공유한다.
          const audio = screenShareAudio(choice.withAudio, process.platform);
          callback(audio ? { video: source, audio } : { video: source });
        })
        .catch((err) => {
          console.error('[screenshare] 소스 수집/피커 실패', err);
          callback({});
        })
        .finally(() => {
          pickerOpen = false;
        });
    },
    // macOS는 가능하면 OS 네이티브 피커 사용. Windows/Linux는 위 커스텀 핸들러로 폴백.
    { useSystemPicker: true },
  );
}
