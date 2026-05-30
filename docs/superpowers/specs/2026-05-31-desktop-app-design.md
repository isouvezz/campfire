# Campfire 데스크톱 앱 설계 (Electron, production)

> 작성: 2026-05-31 · 상태: 설계 승인됨, 구현 계획 대기
> 방식: Discord/Slack형 **원격 셸** — `campfire.likelion.net`을 네이티브 창으로 감싸고 네이티브 통합을 더한다.

## 1. 목표 / 비목표

### 목표
- macOS · Windows용 프로덕션 데스크톱 앱. 코드서명 + 공증 + 자동업데이트.
- **화상(LiveKit) 1급**: 카메라·마이크·화면공유가 앱 안에서 동작.
- **풀 네이티브 통합**: 시스템 트레이·최소화, 미읽음 뱃지, 네이티브 알림(클릭→포커스+네비), `campfire://` 딥링크, 로그인 시 자동시작.
- **인증 2종**: 이메일/비번 로그인 + likelion SSO 핸드오프(딥링크).
- 웹앱은 지금처럼 독립 배포되고, 데스크톱 앱은 셸/통합 변경 때만 재배포.

### 비목표 (v1 제외)
- 오프라인 모드 / 로컬 앱 번들 (원격 셸만).
- Linux 지원 (webkitgtk 화상 불안정 — v2 후보).
- 멀티 워크스페이스 (Campfire는 단일 테넌트 `campfire.likelion.net`).
- 앱 내 자체 화면녹화·가상배경 등 LiveKit 외 신규 미디어 기능.

## 2. 아키텍처

```
apps/desktop/                  (신규 pnpm workspace, Electron + TS)
  src/main/                    메인 프로세스 (Node)
  src/preload/                 contextBridge 브리지
  build/                       electron-builder 설정·아이콘·entitlements
apps/web/src/lib/desktop-bridge.ts   (가산) 웹↔데스크톱 연동 (isDesktop·뱃지·알림·딥링크 라우팅)
```

- 단일 `BrowserWindow`가 `https://campfire.likelion.net`(env로 staging/local 전환) 로드.
- **영속 세션 파티션** `persist:campfire` → NextAuth JWT 쿠키가 재시작 후 유지(로그인 지속).
- **preload**(`contextIsolation: true`, `sandbox: true`)가 `window.campfireDesktop` 최소 API만 노출:
  `isDesktop: true`, `appVersion`, `setBadge(count: number)`, `onDeepLink(cb)`, `onNotificationActivated(cb)`, `focusAndNavigate(path)`.
- **보안 하드닝**: `nodeIntegration: false`, `sandbox: true`, `contextIsolation: true`.
  `will-navigate`·`setWindowOpenHandler`에서 Campfire 도메인만 in-app 허용, 그 외 모든 네비/창은 `shell.openExternal`로 기본 브라우저. `webSecurity` 유지. remote module 미사용.

## 3. 모듈 (단일 책임)

| 파일 | 책임 |
|---|---|
| `main/index.ts` | 앱 부트스트랩, 단일 인스턴스 락, 라이프사이클 |
| `main/window.ts` | BrowserWindow 생성, 창 상태 지속(electron-window-state), show/hide |
| `main/session.ts` | `persist:campfire` 파티션, `setPermissionRequestHandler`(camera/mic/display 신뢰 origin 허용) |
| `main/screenshare.ts` | `setDisplayMediaRequestHandler` — macOS 시스템 피커(`useSystemPicker`) 우선, 미지원 시 `desktopCapturer` 커스텀 피커 폴백 |
| `main/tray.ts` | 트레이 아이콘·컨텍스트 메뉴, 닫기→트레이 최소화 |
| `main/badge.ts` | IPC `setBadge` → mac `app.setBadgeCount` / win 오버레이 아이콘 |
| `main/notifications.ts` | 네이티브 알림 클릭 → 창 포커스 + 채널 네비(웹으로 이벤트 전달) |
| `main/deeplink.ts` | `campfire://` 프로토콜 등록·파싱, SSO 핸드오프 라우팅 |
| `main/menu.ts` | 앱 메뉴(mac 메뉴바 + win), 표준 단축키 |
| `main/updater.ts` | electron-updater 연동, 업데이트 UX |
| `main/autolaunch.ts` | `app.setLoginItemSettings` 자동시작 토글 |
| `preload/bridge.ts` | contextBridge로 `window.campfireDesktop` 노출 |
| `apps/web/src/lib/desktop-bridge.ts` | (가산) isDesktop 감지 → 미읽음수 뱃지 전달, 네이티브 알림 시 인-브라우저 토스트 억제, 딥링크/알림클릭 라우팅. 기존 `browser-notification.ts` 재사용 |

## 4. 핵심 플로우

### 4.1 이메일/비번 로그인
창이 `/login` 로드 → 기존 폼으로 로그인 → NextAuth 쿠키가 `persist:campfire`에 저장 → 재시작 유지. 로그아웃은 기존 웹 동작 + 파티션 쿠키 정리.

### 4.2 likelion SSO 딥링크
1. bootcamp에 "캠프파이어 앱으로 열기" → `campfire://sso/likelion?t=<signed-token>` 실행.
2. OS가 앱 기동/포커스(단일 인스턴스 락 → 2차 기동은 `second-instance` 이벤트로 딥링크 전달).
3. `main/deeplink.ts`가 토큰 파싱 → 창이 `https://campfire.likelion.net/sso/likelion?t=<token>` 로드.
4. **기존 SSO 핸드오프 라우트**가 검증·jti 소비·세션 발급(데스크톱 측 신규 인증 로직 없음).
- macOS: `Info.plist` `CFBundleURLTypes`에 scheme 등록. Windows: 레지스트리(electron-builder `protocols`).

### 4.3 화상 (카메라·마이크·화면공유)
- 카메라/마이크: `setPermissionRequestHandler`가 신뢰 origin에 `media` 허용. macOS는 `NSCameraUsageDescription`·`NSMicrophoneUsageDescription` + hardened runtime entitlements.
- 화면공유: `setDisplayMediaRequestHandler`.
  - macOS 15+/지원 Chromium: `{ useSystemPicker: true }`로 OS 네이티브 `SCContentSharingPicker`.
  - 폴백: `desktopCapturer.getSources()`로 소스 목록 → 경량 렌더러 피커 → 선택 소스 반환.
  - macOS 화면녹화 TCC 권한: 최초 사용 시 시스템 프롬프트, 권한 부여 후 재기동 필요할 수 있음 → 안내 UX.
- Windows: WebView2/Chromium 경로로 카메라·화면공유 자연 동작.

### 4.4 알림 + 뱃지
- 웹앱의 기존 `Notification` API → Electron이 네이티브 알림으로 자동 표시(추가 작업 최소).
- 알림 클릭 → `main/notifications.ts`가 창 포커스 + preload 이벤트로 해당 채널 경로 전달 → 웹 라우터 네비.
- 미읽음수 → 웹이 `window.campfireDesktop.setBadge(n)` 호출 → mac dock 뱃지 / win 작업표시줄 오버레이 아이콘.

### 4.5 자동업데이트
- electron-updater: 기동 시 + 주기적(예: 6h) OCI 피드 확인 → 백그라운드 다운로드 → 사용자 알림 → 종료 시 설치(`autoInstallOnAppQuit`).
- 서명/공증된 빌드만 업데이트 무결성 보장(mac 공증, win 서명).

## 5. 배포 · 코드서명

- **electron-builder 타깃**: mac `dmg`+`zip`(자동업데이트는 zip 필요), win `nsis`.
- macOS: Developer ID 서명 + `notarytool` 공증 + hardened runtime + entitlements.plist(camera/mic/screen + JIT 등).
- Windows: 코드서명 인증서(OV 권장; EV는 SmartScreen 평판 즉시 우위지만 비용·HSM↑).
- **업데이트 호스트**: OCI Object Storage 버킷(S3 호환) + electron-updater **generic provider**(기존 인프라 재사용·비공개 제어). 대안 GitHub Releases.
- **CI**: GitHub Actions 매트릭스 — macOS 러너(mac 빌드·공증), windows 러너(win 빌드·서명) → 태그 시 OCI 퍼블리시(`latest-mac.yml`/`latest.yml` 피드 포함).

### 5.1 선행 조달 트랙 (게이팅, 비-엔지니어링)
인증서 미보유 → **P0와 병렬로 즉시 시작**:
- Apple Developer Program 등록($99/yr) → Developer ID Application 인증서 + 공증용 App Store Connect API 키(또는 app-specific password).
- Windows 코드서명 인증서(OV) 발급(신원확인 리드타임 수일).
- 서명 자격증명은 CI Secrets로만 주입(레포 커밋 금지).

## 6. 에러 · 엣지

- 서버 불가/오프라인 → 원시 Chromium 오류 대신 커스텀 재시도 페이지.
- 미디어 권한 거부 → OS 설정(개인정보 보호) 안내 모달.
- 업데이트 실패 → 무중단 조용한 재시도(앱 차단 금지).
- 2차 기동 → 새 창 대신 기존 창 포커스(단일 인스턴스).
- 외부(비-Campfire) 링크 → 기본 브라우저, 다른 origin 인-앱 네비 차단.

## 7. 테스트

- **단위**: 딥링크 URL 파싱, 뱃지/알림 매핑, 브리지 직렬화 등 순수 함수(main에서 분리해 vitest).
- **Electron 스모크**: Playwright-Electron — 창 로드, preload 브리지 노출, 외부링크 핸들러.
- **수동 QA 매트릭스(mac+win)**: 로그인 지속 · SSO 딥링크 · 카메라 · 화면공유(시스템 피커·폴백) · 네이티브 알림+클릭 포커스 · 뱃지 · 트레이 · 자동시작 · 자동업데이트(스테이징 릴리스) · 오프라인 페이지.

## 8. 단계 (구현 플랜의 골격)

- **P0 — 셸 + 화상**: `apps/desktop` 스캐폴딩, 원격 URL 로드, 세션 지속, 보안 하드닝, 미디어 권한, 화면공유(시스템 피커+폴백), LiveKit E2E 검증. *(인증서 조달 트랙 병렬 시작)*
- **P1 — 풀 네이티브 통합**: 트레이·뱃지·네이티브 알림(클릭 포커스)·`campfire://` 딥링크(+SSO)·자동시작·앱 메뉴. `apps/web` 가산 브리지.
- **P2 — 서명 + 공증 + 자동업데이트**: electron-builder 타깃, mac 공증, win 서명, electron-updater + OCI 피드.
- **P3 — CI/릴리스**: GH Actions 매트릭스, 태그 퍼블리시, 스테이징 채널로 업데이트 E2E.

## 9. 리스크

1. **코드서명·공증 조달**(상한선 요인): 계정/인증서 리드타임. → P0 병렬 선행.
2. **macOS 화면공유**: WKWebView가 아닌 **Electron(번들 Chromium)**이라 위험 낮음. 단 시스템 피커 가용성·TCC 권한 플로우 검증 필요.
3. **알림 딥링크/뱃지**: `apps/web` 소량 가산 변경 필요(브리지). 회귀 위험 낮음(가산·isDesktop 가드).
4. **크로스플랫폼 QA 2배**: mac+win 수동 매트릭스.
5. **유지보수**: Electron 보안 업데이트·인증서 갱신(연간) 상시.

## 10. 결정 요약 (확정)

- 타깃: **macOS + Windows** (Linux 비목표).
- 인증: **이메일/비번 + likelion SSO 딥링크** 둘 다.
- 네이티브: **풀**(트레이·뱃지·알림·딥링크·자동시작).
- 콘텐츠: **원격 셸**. 화면공유: **시스템 피커 우선 + desktopCapturer 폴백**. 업데이트: **OCI generic provider**.
- 인증서: **미보유 → 조달 선행 트랙**.
