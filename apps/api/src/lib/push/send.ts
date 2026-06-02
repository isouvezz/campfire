import admin from 'firebase-admin';
import * as apn from '@parse/node-apn';
import type { PushPayload } from './payload.js';

let fcmApp: admin.app.App | null = null;
function fcm(): admin.messaging.Messaging | null {
  const b64 = process.env['FCM_SERVICE_ACCOUNT_JSON'];
  if (!b64) return null;
  if (!fcmApp) {
    // FCM_SERVICE_ACCOUNT_JSON = 서비스계정 JSON을 base64로 인코딩한 값(.env 한 줄 저장 +
    // deploy.sh의 `. ./.env`(bash source) 안전 위해 — raw JSON은 {/" 때문에 소스 깨짐). 디코드해 파싱.
    const json = Buffer.from(b64, 'base64').toString('utf8');
    fcmApp = admin.initializeApp({ credential: admin.credential.cert(JSON.parse(json)) }, 'campfire-fcm');
  }
  return fcmApp.messaging();
}

let apnProviders: apn.Provider[] | null = null;
// dev 빌드(Xcode Run)는 sandbox APNs 토큰, TestFlight/App Store는 production 토큰을 받는다.
// 서버는 토큰별 환경을 알 수 없으므로 두 환경 모두로 발송한다(틀린 환경은 BadDeviceToken으로
// 거부되어 무시됨 — Unregistered가 아니라 정리 대상 아님).
function apnsProviders(): apn.Provider[] {
  const key = process.env['APNS_KEY_P8'];
  const keyId = process.env['APNS_KEY_ID'];
  const teamId = process.env['APNS_TEAM_ID'];
  if (!key || !keyId || !teamId) return [];
  if (!apnProviders) {
    // APNS_KEY_P8 = .p8(여러 줄 PEM) base64. 디코드해 전달. 키는 환경 무관(.p8는 sandbox/prod 공용).
    const token = { key: Buffer.from(key, 'base64').toString('utf8'), keyId, teamId };
    apnProviders = [
      new apn.Provider({ token, production: true }),
      new apn.Provider({ token, production: false }),
    ];
  }
  return apnProviders;
}

const BUNDLE_ID = 'net.likelion.campfire';

/** Android(FCM) 발송. 무효 토큰 배열 반환(정리용). */
export async function sendFcm(tokens: string[], p: PushPayload, badge: number): Promise<string[]> {
  const m = fcm();
  if (!m || tokens.length === 0) return [];
  const res = await m.sendEachForMulticast({
    tokens,
    notification: { title: p.title, body: p.body },
    data: { url: p.data.url },
    android: { notification: { notificationCount: badge } },
  });
  const invalid: string[] = [];
  // 미등록(not-registered) + malformed(invalid-registration-token) 둘 다 영구 무효 → 정리.
  const INVALID_CODES = new Set([
    'messaging/registration-token-not-registered',
    'messaging/invalid-registration-token',
  ]);
  res.responses.forEach((r, i) => {
    if (!r.success && r.error?.code && INVALID_CODES.has(r.error.code)) {
      invalid.push(tokens[i] as string);
    }
  });
  return invalid;
}

/** iOS(APNs) 발송. 무효 토큰 배열 반환. */
export async function sendApns(tokens: string[], p: PushPayload, badge: number): Promise<string[]> {
  const providers = apnsProviders();
  if (providers.length === 0 || tokens.length === 0) return [];
  const note = new apn.Notification();
  note.topic = BUNDLE_ID;
  note.alert = { title: p.title, body: p.body };
  note.badge = badge;
  note.sound = 'default';
  note.payload = { url: p.data.url };
  // production + sandbox 양쪽 발송. 무효 토큰은 '진짜 미등록'(Unregistered/410)만 — 환경 불일치
  // (BadDeviceToken)는 제외. 두 환경 결과의 합집합(미등록은 속한 환경에서만 나옴).
  const invalidLists = await Promise.all(
    providers.map(async (provider) => {
      const res = await provider.send(note, tokens);
      return res.failed
        .filter((f) => f.status === 410 || f.response?.reason === 'Unregistered')
        .map((f) => f.device);
    }),
  );
  return [...new Set(invalidLists.flat())];
}
