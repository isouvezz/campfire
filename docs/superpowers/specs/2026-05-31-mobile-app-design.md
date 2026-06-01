# Campfire 모바일 앱 설계 (Capacitor, self-host push)

> 작성: 2026-05-31 · 상태: 설계 승인됨, 구현 계획 대기
> 방식: Capacitor **원격 셸** — `campfire.likelion.net`을 WebView로 감싸고 네이티브 푸시·카메라 권한·뱃지·딥링크를 더한다. 데스크톱 Electron 앱의 모바일판.

## 1. 목표 / 비목표

### 목표
- iOS · Android용 모바일 앱. **채팅·알림 중심**(화상은 시청/종종 카메라).
- **self-host 푸시**: 멘션/DM 시 FCM(Android)·APNs(iOS) 네이티브 푸시. 디바이스 토큰·알림 내용 전부 자체 인프라 보관(외부 SaaS 미사용).
- **v1 네이티브 스코프**: 푸시(등록·수신·탭 라우팅) + 카메라/마이크 권한(화상 시청·카메라) + 앱 아이콘 미읽음 뱃지 + 알림 탭 → 해당 채널 이동.
- 웹 UI 100% 재사용. 웹 변경은 앱 재심사 없이 즉시 반영(원격 셸).

### 비목표 (v1 제외)
- 모바일 1급 화상(폰으로 강의 안정 입장·백그라운드 통화 유지·화면공유) — WebView 한계상 v2 후보(필요 시 LiveKit RN SDK 별도 검토).
- 오프라인 모드(원격 셸 — 네트워크 필수).
- likelion SSO 딥링크(앱 외부에서 `campfire://` 진입) — v2 후보. v1의 "탭 라우팅"은 푸시 알림 탭 → 채널 이동만.
- OTA 웹 업데이트(원격 셸이라 불필요).

## 2. 아키텍처

```
apps/mobile/                 (신규 Capacitor 프로젝트)
  capacitor.config.ts        server.url=prod, allowNavigation, 플러그인 설정
  ios/  android/             네이티브 프로젝트(권한·아이콘·푸시 자격)
  www/                       최소 webDir(스플래시/네트워크 폴백)
apps/web/src/lib/mobile-bridge.ts   (가산) Capacitor 감지 → 푸시 등록·탭 라우팅·뱃지·중복알림 억제
apps/api/ (또는 web)         푸시 파이프라인 — 토큰 등록 API + FCM/APNs 발송 서비스
prisma/                      device_tokens 테이블 + 마이그레이션 (Review Gate)
```

- **원격 셸**: Capacitor가 `capacitor.config`의 `server.url=https://campfire.likelion.net`로 prod 웹을 WebView 로드. `allowNavigation`에 캠프파이어 도메인만 허용, 외부 링크는 시스템 브라우저(`@capacitor/browser` 또는 기본).
- **웹의 Capacitor 인지**: 원격 웹이 네이티브 플러그인을 쓰려면 웹이 Capacitor-aware여야 한다 → `apps/web`에 `@capacitor/core` + 필요한 플러그인을 가산(트리셰이크). `mobile-bridge.ts`가 `Capacitor.isNativePlatform()`로 분기하며, 일반 브라우저/데스크톱에선 전부 no-op.
- **카메라/마이크**: WebView `getUserMedia`. iOS `Info.plist`(NSCameraUsageDescription·NSMicrophoneUsageDescription), Android `AndroidManifest`(CAMERA·RECORD_AUDIO) 권한 선언. 기존 웹 LiveKit 코드 그대로 동작(시청·카메라).

## 3. 푸시 파이프라인 (self-host — 작업의 핵심)

### 3.1 데이터
- **`device_tokens` 테이블** (마이그레이션 = **Review Gate, 오너 승인 필요**):
  - `id`, `userId`(FK), `token`(고유), `platform`(IOS|ANDROID), `createdAt`, `lastSeenAt`
  - `@@unique([token])`, `@@index([userId])`

### 3.2 API
- `POST /api/v1/devices/register` — 인증 사용자의 디바이스 토큰 upsert(로그인/앱 시작 시).
- `POST /api/v1/devices/unregister` — 로그아웃/토큰 갱신 시 정리.

### 3.3 발송 서비스
- 위치: **apps/api** — 멘션/DM 알림이 권위적으로 생성되는 곳(소켓 notify 발행과 동일 트리거 지점). (apps/web↔api는 별도 프로세스이므로 발송은 이벤트 권위 위치인 api에 둔다.)
- 동작: 대상 userId의 `device_tokens` 조회 → **FCM(`firebase-admin`)** + **APNs(`.p8` JWT, HTTP/2; `@parse/node-apn` 또는 직접 http2)** 로 발송.
- 페이로드: `title`(멘션/DM 문구), `body`(내용 일부), `data: { url: "/c/<class>/chat/<channel>" }`(딥링크), 뱃지 카운트.
- 무효 토큰(FCM `UNREGISTERED`/APNs `410`) 응답 시 해당 토큰 삭제(정리).
- 설정(secret/env): FCM 서비스계정 JSON, APNs `.p8`+keyId+teamId+bundleId.

## 4. 핵심 플로우

1. **로그인**: WebView가 prod `/login` 로드 → NextAuth 쿠키가 WebView 쿠키 저장소에 지속(재시작 유지).
2. **푸시 등록**: 앱 로드 → `mobile-bridge`가 `PushNotifications.requestPermissions()` → `register()` → `registration` 이벤트의 토큰을 `/api/v1/devices/register`로 전송.
3. **멘션/DM 수신**: 서버에서 멘션/DM 알림 생성 → 발송 서비스가 대상 토큰으로 FCM/APNs → OS 알림 표시.
4. **알림 탭**: `pushNotificationActionPerformed` → `data.url` → 웹 라우터로 해당 채널 이동(`mobile-bridge`가 next/navigation push 또는 location).
5. **뱃지**: 미읽음 수 → 앱 아이콘 뱃지(푸시 페이로드 badge 또는 `@capacitor/app`/플러그인).
6. **카메라/화상 시청**: WebView getUserMedia(권한 선언) — 기존 웹 코드.

## 5. 배포 · 서명 (선행 조달, 게이팅)

- **iOS**: Apple Developer Program($99/yr) + APNs Auth Key(`.p8`, 푸시 발송 겸용) + App Store Connect 앱 등록 + provisioning. Bundle ID `net.likelion.campfire`(데스크톱과 일치).
- **Android**: Google Play Console($25 일회) + 업로드 서명 keystore + Firebase 프로젝트(FCM) + `google-services.json`.
- 자격증명은 CI Secrets/서버 secret로만 주입(레포 커밋 금지).
- 데스크톱처럼 계정/키 조달이 P2/P3 게이팅 — P0/P1 엔지니어링과 병렬 선행.

## 6. 에러 · 엣지

- 푸시 권한 거부 → 인앱 알림(소켓)·앱 기능은 계속(푸시만 비활성), 재요청 안내.
- 토큰 갱신(OS rotate) → `registration` 재발화 시 재등록.
- 무효 토큰 → 발송 실패 응답으로 자동 삭제.
- 오프라인(원격 셸 네트워크 끊김) → 네이티브 폴백/재시도 화면.
- 앱 포그라운드 수신 → 웹 인앱 토스트와 중복 방지(`mobile-bridge`가 네이티브 시 인앱 OS-notif 경로 억제, 기존 desktop-bridge 패턴과 동일).

## 7. 테스트

- **단위**: 토큰 등록 핸들러, 푸시 페이로드 빌더(제목/본문/딥링크/뱃지), 대상 토큰 해석, 무효토큰 정리 — 순수 로직 vitest.
- **mobile-bridge 단위**: isNativePlatform 분기·탭 URL 파싱 no-op(데스크톱 bridge 테스트 패턴).
- **실기기 수동 QA 매트릭스(iOS·Android)**: 포그라운드/백그라운드/앱 종료 상태 푸시 수신 · 알림 탭 → 채널 이동 · 카메라/화상 시청 · 앱 뱃지 · 로그인 지속 · 오프라인 폴백.

## 8. 단계 (구현 플랜 골격)

- **P0 — 셸 + 카메라**: `apps/mobile` Capacitor 스캐폴딩, server.url 원격 로드, allowNavigation·외부링크, iOS/Android 카메라·마이크 권한 선언, 기기에서 로그인+화상 시청 확인. *(계정/키 조달 병렬 시작)*
- **P1 — 푸시 파이프라인**: `device_tokens` 마이그레이션, register/unregister API, FCM+APNs 발송 서비스, 멘션/DM 이벤트 연동, 무효토큰 정리, `apps/web` mobile-bridge(등록·탭 라우팅·뱃지·중복억제).
- **P2 — 배포·서명**: iOS provisioning+App Store Connect, Android keystore+Play Console, 푸시 자격(APNs/.p8, FCM/google-services) 주입, 스토어 제출.
- **P3 — 폴리시·QA**: 스토어 에셋(아이콘·스크린샷), 실기기 QA 매트릭스, 오프라인/권한거부 UX.

## 9. 리스크

1. **계정/키 조달**(상한선 요인): Apple Developer·Play Console·APNs·FCM. → P0 병렬 선행.
2. **푸시 파이프라인**이 작업 비중의 대부분(토큰 관리·FCM·APNs·이벤트 연동·정리).
3. **Apple 심사**: 원격-셸 래퍼는 "단순 웹사이트" 지적 가능 → 푸시·카메라 네이티브 가치로 완화. 거부 시 번들+OTA로 선회 가능(설계 변경).
4. **모바일 화상 한계**: WebView는 백그라운드 통화 끊김·화면공유 불가 — v1 비목표로 명시. 1급 화상 필요 시 LiveKit RN SDK 재설계.
5. **유지보수**: 네이티브 프로젝트(iOS/Android) + 스토어 릴리스 주기 + 키 갱신.

## 10. 결정 요약 (확정)

- 플랫폼: **iOS + Android**.
- 콘텐츠: **원격 셸**(server.url → prod). OTA·번들 비목표.
- 푸시: **self-host (FCM + APNs)**, 자체 백엔드 파이프라인. managed(OneSignal) 미사용.
- v1 네이티브: **푸시 + 카메라/마이크 권한 + 뱃지 + 알림 탭 라우팅**.
- 모바일 1급 화상·SSO 딥링크·OTA: **v1 비목표**.
- 마이그레이션(device_tokens)·계정/키 조달: **Review Gate / 선행 트랙**.
