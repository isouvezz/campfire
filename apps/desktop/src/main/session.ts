import { session } from 'electron';
import { ALLOWED_ORIGINS } from './config';

/**
 * persist:campfire 파티션의 권한 핸들러 설정.
 * 카메라/마이크/디스플레이 캡처는 신뢰 origin(Campfire)에만 허용(LiveKit 화상).
 */
export function configureSessionPermissions(): void {
  const ses = session.fromPartition('persist:campfire');

  // 맞춤법 검사 언어(일부 플랫폼에선 미지원으로 throw 가능).
  try {
    ses.setSpellCheckerLanguages(['en-US']);
  } catch {
    // noop
  }

  ses.setPermissionRequestHandler((webContents, permission, callback) => {
    const url = webContents?.getURL() ?? '';
    let origin = '';
    try {
      origin = new URL(url).origin;
    } catch {
      origin = '';
    }
    const trusted = ALLOWED_ORIGINS.includes(origin);
    const mediaPerms = ['media', 'display-capture', 'notifications'];
    callback(trusted && mediaPerms.includes(permission));
  });

  // 동기 체크 경로(getUserMedia 사전 점검 등)도 동일 정책.
  ses.setPermissionCheckHandler((_wc, permission, requestingOrigin) => {
    const trusted = ALLOWED_ORIGINS.includes(requestingOrigin);
    return trusted && ['media', 'display-capture', 'notifications'].includes(permission);
  });
}
