# 데스크톱·모바일 앱 — 재개 가이드 (Next Steps)

> 작성: 2026-05-31. 데스크톱(Electron)·모바일(Capacitor) 앱의 **코드는 완료**됐고, 남은 건 대부분 **계정·인증서·네이티브 툴체인·실기기**(코드로 끝낼 수 없는 부분)입니다. 며칠 뒤 이어서 진행할 때 이 문서부터 보세요.
> AI 세션 재개용 상태는 메모리 `project_desktop_app_electron`, `project_mobile_app_capacitor`에도 있음.

---

## ⏱️ 가장 먼저 — 계정/인증서 조달 (리드타임 있음, 지금 시작)

두 앱 모두 배포가 여기서 막힙니다. 엔지니어링과 **병렬로 먼저** 신청하세요.

- [ ] **Apple Developer Program** ($99/yr) — 데스크톱(macOS 공증) + 모바일(iOS 서명·APNs) 공용
  - Developer ID Application 인증서 (데스크톱 .app 서명·공증)
  - APNs Auth Key (`.p8`) + Key ID + Team ID (모바일 푸시 발송)
  - App Store Connect 앱 등록 (모바일 배포)
- [ ] **Windows 코드서명 인증서** (OV 권장) — 데스크톱 .exe 서명
- [ ] **Google Play Console** ($25 일회) + **Firebase 프로젝트(FCM)** — 모바일 안드로이드
  - `google-services.json` (앱), 서비스계정 JSON (서버 발송)
  - 업로드 keystore (`keytool`)
- [ ] **OCI 버킷** — 데스크톱 자동업데이트 피드용 (electron-builder publish URL의 `<namespace>` 확정)

---

## 🖥️ 데스크톱 앱 (Electron) — PR #56 **머지+prod 배포 완료**

**상태**: 코드 완성·main 머지·prod 배포 완료. 미서명 로컬 빌드는 동작(알림은 macOS 설정만 맞추면 OK). 남은 건 **배포용 서명/공증**.

**브랜치**: `feature/desktop-app` (머지됨) · **로컬 빌드**: `apps/desktop/release/mac-arm64/Campfire.app`
**재실행**: `cd apps/desktop && pnpm exec electron dist/main.js` 또는 `open apps/desktop/release/mac-arm64/Campfire.app`

### 남은 작업 (순서)
1. [ ] **아이콘 에셋** 제작 → `apps/desktop/build/icon.icns`(mac)·`icon.ico`(win)·`icon.png` (현재 기본 Electron 아이콘)
2. [ ] **인증서 주입 후 서명 빌드** — env: `CSC_LINK`/`CSC_KEY_PASSWORD`(win), `APPLE_API_KEY`/`APPLE_API_KEY_ID`/`APPLE_API_ISSUER`(mac 공증). `pnpm --filter @campfire/desktop dist`
3. [ ] **OCI 업로드 스텝** — electron-builder `generic` provider는 업로드 불가 → `.github/workflows/desktop-release.yml`에 `oci os object put` 스텝 추가 + `<namespace>` 확정 (L4)
4. [ ] **CI 릴리스** — `desktop-v*` 태그 push → 매트릭스 빌드·서명·공증·퍼블리시
5. [ ] 백로그: L3(admin… 해당없음, 데스크톱은 L3=없음), L5(appVersion IPC), 자동업데이트 E2E(스테이징 채널)

> 참고: 플랜 `docs/superpowers/plans/2026-05-31-desktop-app.md` P2/P3. 알림은 서명 빌드에서도 동일(사용자가 macOS 알림 스타일=배너, 집중모드 off, 화면공유 중 아님이면 동작).

---

## 📱 모바일 앱 (Capacitor) — PR #59 **미머지** (코드만)

**상태**: 코드 완성(셸 + self-host 푸시 + 웹 브리지 + DM 푸시). 네이티브 빌드·발송·스토어는 미착수(계정/Xcode/기기 필요).

**브랜치**: `feature/mobile-app` (PR #59, open)
**스펙/플랜**: `docs/superpowers/specs/2026-05-31-mobile-app-design.md` · `docs/superpowers/plans/2026-05-31-mobile-app.md`

### 남은 작업 (순서)
1. [ ] **PR #59 머지** — ⚠️ `device_tokens` 마이그레이션 포함(**Review Gate, 오너 승인**). 머지+prod 배포 시 `migrate deploy` 자동 적용. (web/api 코드는 추가형이라 토큰 없으면 no-op이라 안전)
2. [ ] **P0-T2/3: 네이티브 프로젝트 생성** (Xcode/Android Studio 필요):
   ```bash
   cd apps/mobile
   pnpm exec cap add ios && pnpm exec cap add android && pnpm exec cap sync
   ```
   → 카메라/마이크 권한 선언(플랜 Task 3): iOS `Info.plist`(NSCamera/NSMicrophone), Android `AndroidManifest`(CAMERA/RECORD_AUDIO/POST_NOTIFICATIONS)
   → 시뮬레이터에서 로그인+화상 시청 확인
3. [ ] **P2: 푸시 자격 + 서명** (플랜 Task 11–13):
   - iOS: Push capability + 서명(Apple 계정), APNs `.p8`
   - Android: `google-services.json` + Google Services Gradle 플러그인 + keystore
   - 백엔드 시크릿 env 주입(apps/api): `FCM_SERVICE_ACCOUNT_JSON`·`APNS_KEY_P8`·`APNS_KEY_ID`·`APNS_TEAM_ID` (docker-compose.prod.yml api 서비스)
4. [ ] **실기기 QA** (플랜 Task 14): 포그라운드/백그라운드/종료 상태 푸시 수신·탭 라우팅·카메라·뱃지·DM 푸시·오프라인
5. [ ] **스토어 제출**: App Store Connect / Play Console

### 백로그 (적대적 리뷰 발견, 코드)
- [ ] **H2**: `@all` 멘션 시 수신자별 `sendPushToUser`가 각자 `deviceToken.findMany` → 50~100명 클래스에서 동시 쿼리 스파이크. 토큰 일괄 조회(`where userId in [...]`)로 배치화. (`apps/api/src/socket/chat-handler.ts` 푸시 루프 + `apps/api/src/lib/push/index.ts`)
- [ ] **M1**: 푸시 뱃지가 `1` 고정 → 수신자별 실제 미읽음 수 전달
- [ ] **M2**: FCM `messaging/invalid-registration-token`(malformed)도 무효토큰 정리에 포함 (`apps/api/src/lib/push/send.ts`)

> ⚠️ apps/api는 런타임에 `@/` 별칭 미해석 → 푸시 lib는 **상대 `.js` import**(`../prisma.js`) 필수. (앞서 한 번 깨졌던 부분)

---

## 공통 메모

- **배포 절차**: 워크트리에서 prod 배포 시 **exact origin/main 정렬**(`git diff origin/main` 비어야) + 시크릿 복원 후 `bash infra/deploy.sh 152.70.246.166`(sandbox 해제). 메모리 `reference_deploy_align_exact_origin_main`·`reference_deploy_execution` 참조.
- **모바일은 "실행되는 앱"을 AI가 못 띄움** — Xcode/실기기/계정 필요. 코드까지가 AI 범위, 빌드·검증은 오너 환경.
- 안드로이드 디버그 APK는 머신에 Android SDK 있으면 `cd apps/mobile/android && ./gradlew assembleDebug`로 사이드로드용 추출 가능(iOS는 불가).
